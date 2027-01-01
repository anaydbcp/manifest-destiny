import { bus } from '../core/EventBus';
import { net, roomServerUrl, type Json } from '../net';

export interface Saveable {
  id: string;
  getState(): unknown;
  setState(state: unknown): void;
}

export interface WorldSave {
  format: 1;
  /** Bumped by the room server on each remote write; local copies keep the last known one. */
  version: number;
  savedAt: number;
  slot: string;
  name: string;
  systems: Record<string, unknown>;
}

export interface SlotInfo { slot: string; version: number; bytes: number; updatedAt: number; where: 'room' | 'local' }

declare module '../core/EventBus' {
  interface GameEvents {
    /** Anyone can ask for an autosave (landing, takeoff, stage complete). Host only acts. */
    'save:request': { reason: string };
    'save:saved': { slot: string; version: number; reason: string; where: 'room' | 'local' };
    'save:loaded': { slot: string; version: number };
    'save:error': { message: string };
  }
}

const LOCAL_PREFIX = 'md.save.';
const AUTOSAVE_MS = 2 * 60 * 1000;

/** A stable id for this player across reconnects (peer ids change every connection). Key per-player save data by it. */
export function stablePlayerId(): string {
  try {
    let id = localStorage.getItem('md.playerId');
    if (!id) {
      id = `p_${crypto.randomUUID().slice(0, 12)}`;
      localStorage.setItem('md.playerId', id);
    }
    return id;
  } catch {
    return 'p_local';
  }
}

/**
 * Host-only world saves. Systems register with `registerSaveable(id, getState, setState)`; this
 * never reads their internals. Saves go to the room's Durable Object (host key) with a backup in
 * this browser, plus JSON export/import. Autosaves every 2 minutes and on `save:request`.
 */
export class SaveManager {
  private saveables = new Map<string, Saveable>();
  slot = 'default';
  worldName = 'New world';
  lastVersion = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private offs: Array<() => void> = [];
  private busy = false;

  constructor() {
    this.offs.push(bus.on('save:request', ({ reason }) => void this.save(reason).catch(() => undefined)));
  }

  register(s: Saveable): () => void {
    this.saveables.set(s.id, s);
    return () => this.saveables.delete(s.id);
  }

  /** True when this browser may save/load: the host online, or anyone offline (local-only). */
  get canSave(): boolean {
    return net.isOnline ? net.isHost && !!net.hostKey() : true;
  }

  startAutosave(): void {
    this.stopAutosave();
    this.timer = setInterval(() => void this.save('autosave').catch(() => undefined), AUTOSAVE_MS);
  }
  stopAutosave(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Snapshot every registered system. */
  collect(reason = 'manual'): WorldSave {
    const systems: Record<string, unknown> = {};
    for (const [id, s] of this.saveables) {
      try {
        systems[id] = s.getState();
      } catch (err) {
        console.error(`[save] ${id}.getState failed`, err);
      }
    }
    void reason;
    return { format: 1, version: this.lastVersion, savedAt: Date.now(), slot: this.slot, name: this.worldName, systems };
  }

  /** Apply a save to every registered system that has data in it. */
  apply(save: WorldSave): void {
    for (const [id, s] of this.saveables) {
      if (!(id in save.systems)) continue;
      try {
        s.setState(save.systems[id]);
      } catch (err) {
        console.error(`[save] ${id}.setState failed`, err);
      }
    }
    this.slot = save.slot;
    this.worldName = save.name;
    this.lastVersion = save.version;
    bus.emit('save:loaded', { slot: save.slot, version: save.version });
  }

  async save(reason = 'manual'): Promise<WorldSave> {
    if (!this.canSave) throw new Error('Only the host can save this world');
    if (this.busy) return this.collect(reason);
    this.busy = true;
    try {
      const data = this.collect(reason);
      let where: 'room' | 'local' = 'local';
      if (net.isOnline && net.code) {
        try {
          const res = await this.remote('PUT', `save/${encodeURIComponent(this.slot)}`, JSON.stringify(data));
          const info = (await res.json()) as { version: number };
          data.version = this.lastVersion = info.version;
          where = 'room';
        } catch (err) {
          bus.emit('save:error', { message: `Room save failed, kept a local copy: ${String(err)}` });
        }
      }
      this.writeLocal(data);
      bus.emit('save:saved', { slot: this.slot, version: data.version, reason, where });
      return data;
    } finally {
      this.busy = false;
    }
  }

  /** Load a slot: from the room if online (host), else from this browser. */
  async load(slot = this.slot): Promise<WorldSave | null> {
    if (!this.canSave) throw new Error('Only the host can load this world');
    let save: WorldSave | null = null;
    if (net.isOnline && net.code) {
      try {
        const res = await this.remote('GET', `save/${encodeURIComponent(slot)}`);
        save = (await res.json()) as WorldSave;
        save.version = Number(res.headers.get('X-Save-Version') ?? save.version);
      } catch {
        save = null;
      }
    }
    save ??= this.readLocal(slot);
    if (save) this.apply(save);
    return save;
  }

  async listSlots(): Promise<SlotInfo[]> {
    const out = new Map<string, SlotInfo>();
    for (const s of this.localSlots()) out.set(s.slot, s);
    if (net.isOnline && net.code && this.canSave) {
      try {
        const res = await this.remote('GET', 'saves');
        const j = (await res.json()) as { saves: Array<{ slot: string; version: number; bytes: number; updatedAt: number }> };
        for (const s of j.saves) out.set(s.slot, { ...s, where: 'room' });
      } catch {
        /* offline room */
      }
    }
    return [...out.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async deleteSlot(slot: string): Promise<void> {
    if (!this.canSave) throw new Error('Only the host can delete saves');
    try {
      localStorage.removeItem(LOCAL_PREFIX + slot);
    } catch {
      /* ignore */
    }
    if (net.isOnline && net.code) await this.remote('DELETE', `save/${encodeURIComponent(slot)}`).catch(() => undefined);
  }

  /** New world in a fresh slot (systems reset themselves on `save:loaded` of an empty save). */
  newWorld(name: string): WorldSave {
    this.slot = `w${Date.now().toString(36)}`;
    this.worldName = name || 'New world';
    this.lastVersion = 0;
    const empty: WorldSave = { format: 1, version: 0, savedAt: Date.now(), slot: this.slot, name: this.worldName, systems: {} };
    bus.emit('save:loaded', { slot: this.slot, version: 0 });
    return empty;
  }

  exportJson(): string {
    return JSON.stringify(this.collect('export'), null, 1);
  }
  importJson(json: string): WorldSave {
    const s = JSON.parse(json) as WorldSave;
    if (s.format !== 1 || typeof s.systems !== 'object') throw new Error('Not a Manifest Destiny save');
    this.apply(s);
    return s;
  }

  private writeLocal(s: WorldSave): void {
    try {
      localStorage.setItem(LOCAL_PREFIX + s.slot, JSON.stringify(s));
    } catch (err) {
      bus.emit('save:error', { message: `Local backup failed: ${String(err)}` });
    }
  }
  private readLocal(slot: string): WorldSave | null {
    try {
      const raw = localStorage.getItem(LOCAL_PREFIX + slot);
      return raw ? (JSON.parse(raw) as WorldSave) : null;
    } catch {
      return null;
    }
  }
  private localSlots(): SlotInfo[] {
    const out: SlotInfo[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k?.startsWith(LOCAL_PREFIX)) continue;
        const raw = localStorage.getItem(k) ?? '';
        const s = JSON.parse(raw) as WorldSave;
        out.push({ slot: s.slot, version: s.version, bytes: raw.length, updatedAt: s.savedAt, where: 'local' });
      }
    } catch {
      /* ignore */
    }
    return out;
  }

  private async remote(method: string, path: string, body?: string): Promise<Response> {
    const key = net.hostKey();
    if (!key || !net.code) throw new Error('No host key for this room');
    const res = await fetch(`${roomServerUrl()}/room/${net.code}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body,
    });
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
    return res;
  }

  dispose(): void {
    this.stopAutosave();
    this.offs.forEach((f) => f());
  }
}

/** The page's save manager. */
export const saves = new SaveManager();

/** Register a system's state with the world save. Returns an unregister function. */
export function registerSaveable(id: string, getState: () => unknown, setState: (s: unknown) => void): () => void {
  return saves.register({ id, getState, setState });
}

export type { Json };
