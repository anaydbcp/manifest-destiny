import { bus } from '../core/EventBus';
import { NET_CONFIG, roomServerUrl, toWsUrl } from './config';
import { EntityRegistry, type RegistryHost } from './entities';
import {
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  PING_FRAME,
  type CreateRoomResponse,
  type InputSample,
  type Json,
  type NetGameMessage,
  type PeerInfo,
  type ServerMessage,
  type SnapshotMsg,
} from './protocol';

declare module '../core/EventBus' {
  interface GameEvents {
    /** You are in a room (host or client). */
    'net:connected': { code: string; selfId: string; isHost: boolean; peers: PeerInfo[] };
    'net:peerJoined': { peer: PeerInfo };
    'net:peerLeft': { id: string; name: string; reason: 'left' | 'kicked' };
    /** The peer list changed (join, leave, connect). */
    'net:peers': { peers: PeerInfo[] };
    /** The host pressed Start. Everyone (late joiners too) gets this once. */
    'net:start': { scene: string };
    /** The session ended. `reason` is 'left' when you left yourself. */
    'net:disconnected': { reason: DisconnectReason; message: string };
  }
}

export type NetState = 'offline' | 'connecting' | 'connected';
export type DisconnectReason = 'left' | 'host_left' | 'kicked' | 'connection_lost' | 'refused';

type RpcHandler = (args: Json, from: string) => Json | void | Promise<Json | void>;
type EventHandler = (payload: Json, from: string) => void;

interface SavedHostRoom {
  code: string;
  hostKey: string;
  savedAt: number;
}

const HOST_ROOM_KEY = 'md.net.hostRoom';
const NAME_KEY = 'md.net.name';

const REFUSAL_TEXT: Record<string, string> = {
  room_not_found: "There's no game with that code.",
  room_full: `That game is full (${MAX_PLAYERS} players).`,
  host_offline: "That game's host isn't connected right now.",
  host_already_connected: 'This game is already open as host in another tab.',
  bad_host_key: 'The saved host key for this game is wrong.',
};

/** Error thrown by `host()` / `join()` when the room refuses the connection. */
export class NetError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * The client side of a game room. One instance: `net` (see index.ts).
 *
 * The host's browser runs the simulation. Clients send inputs (`entities.submitInput`) and draw
 * what the host's snapshots say. Call `net.update(dt)` from your scene's fixed update and
 * `net.frame()` from its per-frame update, or use `NetScene` helpers in the demo scene as a model.
 */
export class Net implements RegistryHost {
  state: NetState = 'offline';
  code: string | null = null;
  selfId: string | null = null;
  hostId: string | null = null;
  readonly peers = new Map<string, PeerInfo>();
  /** Set by the host's Start button; late joiners learn it on join. */
  started = false;
  startedScene: string | null = null;
  readonly entities: EntityRegistry;

  private ws: WebSocket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private inputAcc = 0;
  private snapAcc = 0;
  private outbox = new Map<string, InputSample[]>();
  private rpcHandlers = new Map<string, RpcHandler>();
  private eventHandlers = new Map<string, Set<EventHandler>>();
  private pendingRpc = new Map<number, { resolve: (v: Json) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private rpcSeq = 0;
  private clockOffset: number | null = null;
  private ending = false;

  constructor() {
    this.entities = new EntityRegistry(this);
  }

  // ---- state -----------------------------------------------------------------------------

  get isOnline(): boolean {
    return this.state === 'connected';
  }
  get isHost(): boolean {
    return this.isOnline && this.selfId !== null && this.selfId === this.hostId;
  }
  /** True when this machine runs the simulation: the host, or anyone playing offline. */
  get isAuthority(): boolean {
    return !this.isOnline || this.isHost;
  }
  get peerList(): PeerInfo[] {
    return [...this.peers.values()];
  }
  get self(): PeerInfo | undefined {
    return this.selfId ? this.peers.get(this.selfId) : undefined;
  }

  /** The room this browser last hosted, if its key is saved. */
  savedHostRoom(): SavedHostRoom | null {
    try {
      const raw = localStorage.getItem(HOST_ROOM_KEY);
      if (!raw) return null;
      const v = JSON.parse(raw) as SavedHostRoom;
      return typeof v.code === 'string' && typeof v.hostKey === 'string' ? v : null;
    } catch {
      return null;
    }
  }

  forgetHostRoom(): void {
    try {
      localStorage.removeItem(HOST_ROOM_KEY);
    } catch {
      /* ignore */
    }
  }

  /** Host key of the room you host (for save calls: `Authorization: Bearer <key>`). */
  hostKey(): string | null {
    const saved = this.savedHostRoom();
    return this.isHost && saved && saved.code === this.code ? saved.hostKey : null;
  }

  static savedName(): string {
    try {
      return localStorage.getItem(NAME_KEY) ?? '';
    } catch {
      return '';
    }
  }

  // ---- joining ---------------------------------------------------------------------------

  /**
   * Host a game. With `reopen`, reconnects to the room saved in this browser (same code,
   * same saves) and only creates a new room if that one is gone.
   */
  async host(name: string, opts: { reopen?: boolean } = {}): Promise<void> {
    this.assertOffline();
    const saved = opts.reopen ? this.savedHostRoom() : null;
    if (saved) {
      try {
        await this.connect(saved.code, name, saved.hostKey);
        return;
      } catch (err) {
        if (!(err instanceof NetError) || (err.code !== 'room_not_found' && err.code !== 'bad_host_key')) throw err;
        this.forgetHostRoom();
      }
    }
    const room = await this.createRoom();
    try {
      localStorage.setItem(HOST_ROOM_KEY, JSON.stringify({ code: room.code, hostKey: room.hostKey, savedAt: Date.now() }));
    } catch {
      /* storage blocked: hosting still works, reopening later won't */
    }
    await this.connect(room.code, name, room.hostKey);
  }

  /** Join someone's game by its 6-letter code. */
  async join(code: string, name: string): Promise<void> {
    this.assertOffline();
    const clean = code.trim().toUpperCase();
    if (!/^[A-Z]{6}$/.test(clean)) throw new NetError('room_not_found', 'Join codes are 6 letters.');
    await this.connect(clean, name);
  }

  /** Leave the room. Everyone else sees you leave; if you're the host, the room closes. */
  leave(): void {
    if (this.state === 'offline') return;
    this.end('left', 'You left the game.');
  }

  /** Host only: disconnect a player. */
  kick(peerId: string): void {
    this.assertHost('kick');
    this.rawSend({ type: 'kick', id: peerId });
  }

  private async createRoom(): Promise<CreateRoomResponse> {
    let res: Response;
    try {
      res = await fetch(`${roomServerUrl()}/room`, { method: 'POST' });
    } catch {
      throw new NetError('unreachable', "Couldn't reach the game server.");
    }
    if (!res.ok) throw new NetError('create_failed', `The game server couldn't create a room (${res.status}).`);
    return (await res.json()) as CreateRoomResponse;
  }

  private connect(code: string, name: string, hostKey?: string): Promise<void> {
    const cleanName = (name.trim() || 'Player').slice(0, MAX_NAME_LENGTH);
    try {
      localStorage.setItem(NAME_KEY, cleanName);
    } catch {
      /* ignore */
    }
    const q = new URLSearchParams({ name: cleanName });
    if (hostKey) q.set('key', hostKey);
    const url = `${toWsUrl(roomServerUrl())}/room/${code}/ws?${q}`;

    this.state = 'connecting';
    this.ending = false;
    return new Promise<void>((resolve, reject) => {
      let welcomed = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        this.state = 'offline';
        reject(new NetError('unreachable', "Couldn't reach the game server."));
        return;
      }
      this.ws = ws;

      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        let msg: ServerMessage | (NetGameMessage & { from?: string });
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (!welcomed) {
          if (msg.type === 'welcome') {
            welcomed = true;
            this.onWelcome(msg);
            resolve();
          } else if (msg.type === 'error') {
            this.teardown();
            this.state = 'offline';
            reject(new NetError(msg.code, REFUSAL_TEXT[msg.code] ?? msg.message));
          }
          return;
        }
        this.onMessage(msg);
      };
      ws.onclose = () => {
        if (this.ws !== ws) return;
        if (!welcomed) {
          this.teardown();
          this.state = 'offline';
          reject(new NetError('unreachable', "Couldn't connect to the game server."));
          return;
        }
        this.end('connection_lost', 'Lost the connection to the game.');
      };
      ws.onerror = () => {
        /* onclose follows */
      };
    });
  }

  private onWelcome(msg: Extract<ServerMessage, { type: 'welcome' }>): void {
    this.state = 'connected';
    this.code = msg.code;
    this.selfId = msg.you.id;
    this.hostId = msg.hostId;
    this.peers.clear();
    for (const p of msg.peers) this.peers.set(p.id, p);
    this.started = false;
    this.startedScene = null;
    this.clockOffset = null;
    this.inputAcc = this.snapAcc = 0;
    this.pingTimer = setInterval(() => this.ws?.readyState === WebSocket.OPEN && this.ws.send(PING_FRAME), NET_CONFIG.pingIntervalMs);
    bus.emit('net:connected', { code: msg.code, selfId: msg.you.id, isHost: this.isHost, peers: this.peerList });
    bus.emit('net:peers', { peers: this.peerList });
  }

  // ---- messages --------------------------------------------------------------------------

  private onMessage(msg: ServerMessage | (NetGameMessage & { from?: string })): void {
    switch (msg.type) {
      case 'join': {
        this.peers.set(msg.peer.id, msg.peer);
        bus.emit('net:peerJoined', { peer: msg.peer });
        bus.emit('net:peers', { peers: this.peerList });
        if (this.isHost) this.greet(msg.peer.id);
        return;
      }
      case 'leave': {
        if (msg.id === this.selfId) {
          this.end('kicked', 'The host removed you from the game.');
          return;
        }
        const name = this.peers.get(msg.id)?.name ?? 'A player';
        this.peers.delete(msg.id);
        if (this.isHost) this.entities.releaseOwner(msg.id);
        bus.emit('net:peerLeft', { id: msg.id, name, reason: msg.reason });
        bus.emit('net:peers', { peers: this.peerList });
        return;
      }
      case 'room_closed':
        this.end('host_left', 'The host left, so the game ended.');
        return;
      case 'error':
        console.warn(`[net] room error ${msg.code}: ${msg.message}`);
        return;
      case 'pong':
      case 'welcome':
        return;
    }
    const from = (msg as { from?: string }).from ?? '';
    switch (msg.type) {
      case 'net:inputs':
        if (this.isHost && msg.e && typeof msg.e === 'object') this.entities.receiveInputs(from, msg.e);
        return;
      case 'net:snap':
        if (!this.isHost && from === this.hostId && typeof msg.t === 'number' && Array.isArray(msg.e)) {
          const sample = msg.t - performance.now();
          if (this.clockOffset === null || sample > this.clockOffset) this.clockOffset = sample;
          else this.clockOffset += (sample - this.clockOffset) * 0.02;
          this.entities.receiveSnapshot(msg.t, msg.e, msg.gone, 1000 / NET_CONFIG.snapshotRate);
        }
        return;
      case 'net:rpc':
        if (this.isHost) void this.runRpc(msg.id, msg.name, msg.args, from);
        return;
      case 'net:rpcResult': {
        if (from !== this.hostId) return;
        const p = this.pendingRpc.get(msg.id);
        if (!p) return;
        this.pendingRpc.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.ok) p.resolve((msg.result ?? null) as Json);
        else p.reject(new Error(msg.error ?? 'RPC failed'));
        return;
      }
      case 'net:event':
        if (from === this.hostId) this.fireEvent(msg.name, msg.payload, from);
        return;
      case 'net:session':
        if (from === this.hostId && msg.started && msg.scene && !this.started) this.markStarted(msg.scene);
        return;
    }
  }

  /** Host: bring a new peer up to date. */
  private greet(peerId: string): void {
    this.hostSend({ type: 'net:session', started: this.started, scene: this.startedScene }, peerId);
    const snap = this.entities.buildSnapshot(true);
    this.hostSend({ type: 'net:snap', t: performance.now(), full: true, e: snap.e }, peerId);
  }

  private rawSend(msg: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  /** Host: send to everyone, or to some peers. */
  private hostSend(msg: NetGameMessage, to?: string | string[]): void {
    this.rawSend(to ? { ...msg, to } : msg);
  }

  // ---- simulation hooks ------------------------------------------------------------------

  /** Call once per fixed step (60 Hz) after your own simulation. Applies client inputs on the
   *  host and sends inputs or snapshots at their rates. Safe to call offline. */
  update(dt: number): void {
    if (!this.isOnline) return;
    if (this.isHost) {
      this.entities.hostStep();
      this.snapAcc += dt;
      if (this.snapAcc >= 1 / NET_CONFIG.snapshotRate) {
        this.snapAcc %= 1 / NET_CONFIG.snapshotRate;
        if (this.peers.size > 1) {
          const snap = this.entities.buildSnapshot(false);
          if (snap.e.length || snap.gone.length) {
            const msg: SnapshotMsg = { type: 'net:snap', t: performance.now(), e: snap.e };
            if (snap.gone.length) msg.gone = snap.gone;
            this.hostSend(msg);
          }
        } else {
          this.entities.buildSnapshot(false); // keep change tracking current while alone
        }
      }
    } else {
      this.inputAcc += dt;
      if (this.inputAcc >= 1 / NET_CONFIG.inputRate) {
        this.inputAcc %= 1 / NET_CONFIG.inputRate;
        this.flushInputs();
      }
    }
  }

  /** Call once per rendered frame. Clients blend remote entities between snapshots. */
  frame(): void {
    if (!this.isOnline || this.isHost || this.clockOffset === null) return;
    this.entities.interpolate(performance.now() + this.clockOffset - NET_CONFIG.interpDelayMs);
  }

  /** @internal used by the registry */
  sendInput(entityId: string, sample: InputSample): void {
    let list = this.outbox.get(entityId);
    if (!list) this.outbox.set(entityId, (list = []));
    list.push(sample);
  }

  private flushInputs(): void {
    if (!this.outbox.size) return;
    const e: Record<string, InputSample[]> = {};
    for (const [id, list] of this.outbox) e[id] = list;
    this.outbox.clear();
    this.rawSend({ type: 'net:inputs', e });
  }

  // ---- RPC and events --------------------------------------------------------------------

  /** Host: answer `hostCall(name, …)`. The handler gets the caller's peer id (your own id when the
   *  host calls itself, or '' offline). Return a JSON value or throw to reject. */
  handle(name: string, handler: RpcHandler): () => void {
    this.rpcHandlers.set(name, handler);
    return () => {
      if (this.rpcHandlers.get(name) === handler) this.rpcHandlers.delete(name);
    };
  }

  /** Ask the host to do something. On the host (or offline) the handler runs right away. */
  hostCall<R extends Json = Json>(name: string, args: Json = null): Promise<R> {
    if (this.isAuthority) {
      const handler = this.rpcHandlers.get(name);
      if (!handler) return Promise.reject(new Error(`[net] no handler for "${name}"`));
      try {
        return Promise.resolve(handler(args, this.selfId ?? '')).then((r) => (r ?? null) as R);
      } catch (err) {
        return Promise.reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
    const id = ++this.rpcSeq;
    return new Promise<R>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRpc.delete(id);
        reject(new Error(`[net] "${name}" timed out`));
      }, NET_CONFIG.rpcTimeoutMs);
      this.pendingRpc.set(id, { resolve: resolve as (v: Json) => void, reject, timer });
      this.rawSend({ type: 'net:rpc', id, name, args });
    });
  }

  private async runRpc(id: number, name: string, args: Json, from: string): Promise<void> {
    const handler = this.rpcHandlers.get(name);
    if (!handler) {
      this.hostSend({ type: 'net:rpcResult', id, ok: false, error: `no handler for "${name}"` }, from);
      return;
    }
    try {
      const result = await handler(args, from);
      this.hostSend({ type: 'net:rpcResult', id, ok: true, result: (result ?? null) as Json }, from);
    } catch (err) {
      this.hostSend({ type: 'net:rpcResult', id, ok: false, error: err instanceof Error ? err.message : String(err) }, from);
    }
  }

  /** Host (or offline): send an event to every client and run local listeners too.
   *  `to` limits it to some peers (local listeners don't run then). */
  broadcast(name: string, payload: Json = null, opts: { to?: string | string[] } = {}): void {
    if (!this.isAuthority) throw new Error('[net] only the host can broadcast; use hostCall from clients');
    if (this.isOnline) this.hostSend({ type: 'net:event', name, payload }, opts.to);
    if (!opts.to) this.fireEvent(name, payload, this.selfId ?? '');
  }

  /** Listen for `broadcast(name, …)` events. Returns an unsubscribe function. */
  onEvent(name: string, handler: EventHandler): () => void {
    let set = this.eventHandlers.get(name);
    if (!set) this.eventHandlers.set(name, (set = new Set()));
    set.add(handler);
    return () => set!.delete(handler);
  }

  private fireEvent(name: string, payload: Json, from: string): void {
    for (const h of [...(this.eventHandlers.get(name) ?? [])]) {
      try {
        h(payload, from);
      } catch (err) {
        console.error(`[net] event handler for "${name}" threw`, err);
      }
    }
  }

  /** Host: start the game for everyone in `scene`. Late joiners are sent there when they join. */
  startGame(scene: string): void {
    this.assertHost('startGame');
    if (this.started) return;
    this.hostSend({ type: 'net:session', started: true, scene });
    this.markStarted(scene);
  }

  private markStarted(scene: string): void {
    this.started = true;
    this.startedScene = scene;
    bus.emit('net:start', { scene });
  }

  // ---- teardown --------------------------------------------------------------------------

  private end(reason: DisconnectReason, message: string): void {
    if (this.ending) return;
    this.ending = true;
    this.teardown();
    this.state = 'offline';
    this.code = this.selfId = this.hostId = null;
    this.peers.clear();
    this.started = false;
    this.startedScene = null;
    this.entities.clear();
    for (const p of this.pendingRpc.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('[net] disconnected'));
    }
    this.pendingRpc.clear();
    bus.emit('net:disconnected', { reason, message });
  }

  private teardown(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    const ws = this.ws;
    this.ws = null;
    this.outbox.clear();
    if (ws && ws.readyState <= WebSocket.OPEN) {
      try {
        ws.close(1000);
      } catch {
        /* ignore */
      }
    }
  }

  private assertOffline(): void {
    if (this.state !== 'offline') throw new Error('[net] already in a room; call leave() first');
  }

  private assertHost(what: string): void {
    if (!this.isHost) throw new Error(`[net] only the host can call ${what}()`);
  }
}
