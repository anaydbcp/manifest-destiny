// GameRoom: one Durable Object per join code.
// - Up to MAX_PLAYERS WebSockets (hibernation API, so an idle room costs no duration).
// - The connection that presents the host key is the host. Client messages go to the host;
//   host messages go to one client, a list, or everyone.
// - When the host disconnects, every client is closed with CloseCode.HostLeft. The room's
//   code, host key and saves stay, so the host can reconnect with the same key and code.
// - World saves live in this object's SQLite storage, readable and writable only with the host key.

import { DurableObject } from "cloudflare:workers";
import type { Env } from "./index";
import {
  CloseCode,
  DEFAULT_SAVE_SLOT,
  MAX_MESSAGE_SIZE,
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  MAX_SAVE_BYTES,
  PING_FRAME,
  PONG_FRAME,
  RESERVED_TYPES,
  type ErrorCode,
  type GameMessage,
  type PeerInfo,
  type SaveInfo,
  type ServerMessage,
} from "./protocol";
import { errorResponse, hashHostKey, json, randomHostKey, randomPeerId, safeEqual } from "./util";
import * as raids from "./raids";

/** Kept on each socket with serializeAttachment, so it survives hibernation. */
interface Attachment extends PeerInfo {
  /** Set once we've announced this socket's departure, so it isn't announced twice. */
  gone?: boolean;
}

/** SQLite rows stay well under the per-row limit: at most 3 UTF-8 bytes per UTF-16 unit. */
const SAVE_CHUNK_CHARS = 500_000;
const SLOT_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const OPEN = 1; // WebSocket.READY_STATE_OPEN

export class GameRoom extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS saves (
        slot TEXT PRIMARY KEY,
        version INTEGER NOT NULL,
        bytes INTEGER NOT NULL,
        chunks INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS save_chunks (
        slot TEXT NOT NULL,
        idx INTEGER NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (slot, idx)
      );
    `);
    // Keep-alive pings are answered by the runtime without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_FRAME, PONG_FRAME));
  }

  // ---- RPC from the Worker ---------------------------------------------------------------

  /** Claim this room for a new host. Returns false if the code is already taken. */
  /** Worker: is this the hash of this room's host key? (Proves a raider host owns its home room.) */
  async checkHostKey(hostKeyHash: string): Promise<boolean> {
    const stored = this.getMeta("host_key_hash");
    return stored !== null && safeEqual(hostKeyHash, stored);
  }

  async init(code: string, hostKeyHash: string): Promise<boolean> {
    if (this.getMeta("host_key_hash") !== null) return false;
    this.ctx.storage.transactionSync(() => {
      this.setMeta("code", code);
      this.setMeta("host_key_hash", hostKeyHash);
      this.setMeta("created_at", String(Date.now()));
    });
    return true;
  }

  // ---- HTTP ------------------------------------------------------------------------------

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "ws") return this.handleWebSocket(request, url);
    if (this.getMeta("host_key_hash") === null) {
      return errorResponse(404, "room_not_found", "No room with that code");
    }
    if (parts[0] === "saves") return this.handleListSaves(request);
    if (parts[0] === "save") return this.handleSave(request, parts[1] ?? DEFAULT_SAVE_SLOT);
    if (parts[0] === "raid") return this.handleRaid(request, parts.slice(1));
    return errorResponse(404, "not_found", "Unknown room endpoint");
  }

  // ---- WebSockets ------------------------------------------------------------------------

  private async handleWebSocket(request: Request, url: URL): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return errorResponse(426, "upgrade_required", "Connect with a WebSocket");
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    // Refusals still upgrade, so the browser can read the reason before the close.
    const refuse = (code: ErrorCode, closeCode: CloseCode, message: string): Response => {
      server.accept(); // not hibernatable, so it never counts as a player
      server.send(JSON.stringify({ type: "error", code, message } satisfies ServerMessage));
      server.close(closeCode, code);
      return new Response(null, { status: 101, webSocket: client });
    };

    const storedHash = this.getMeta("host_key_hash");
    const roomCode = this.getMeta("code");
    if (storedHash === null || roomCode === null) {
      return refuse("room_not_found", CloseCode.RoomNotFound, "No room with that code");
    }

    const key = url.searchParams.get("key");
    const raidTicket = url.searchParams.get("raid");
    let wantsHost = false;
    if (key) {
      if (!safeEqual(await hashHostKey(key), storedHash)) {
        return refuse("bad_host_key", CloseCode.BadHostKey, "That host key doesn't match this room");
      }
      wantsHost = true;
    }

    const open = this.openSockets();
    const host = open.find((ws) => this.peer(ws)?.isHost);
    if (wantsHost && host) {
      return refuse("host_already_connected", CloseCode.HostAlreadyConnected, "The host is already connected");
    }
    if (!wantsHost && !host) {
      return refuse("host_offline", CloseCode.HostOffline, "The host isn't in this room right now");
    }
    if (open.length >= MAX_PLAYERS) {
      return refuse("room_full", CloseCode.RoomFull, `This room already has ${MAX_PLAYERS} players`);
    }

    let raid: raids.RaidChallenge | null = null;
    if (raidTicket && !wantsHost) {
      const book = this.raidBook();
      raid = raids.useTicket(book, raidTicket, Date.now());
      if (!raid) return refuse("bad_raid_ticket", CloseCode.BadRaidTicket, "That raid ticket isn't valid or has been used");
      this.saveRaidBook(book);
    }

    const id = randomPeerId();
    const me: Attachment = { id, name: cleanName(url.searchParams.get("name"), id), isHost: wantsHost, ...(raid ? { raider: true } : {}) };
    this.ctx.acceptWebSocket(server, [wantsHost ? "host" : "client"]);
    server.serializeAttachment(me);

    const peers = [...open.map((ws) => this.peer(ws)).filter(isPeer), me].map(toPeerInfo);
    const hostId = wantsHost ? id : this.peer(host!)!.id;
    send(server, { type: "welcome", code: roomCode, you: toPeerInfo(me), hostId, peers, maxPlayers: MAX_PLAYERS });
    const join = JSON.stringify({ type: "join", peer: toPeerInfo(me) } satisfies ServerMessage);
    for (const ws of open) trySend(ws, join);
    if (raid && host) send(host, { type: "raid_update", raid: raids.view(raid, "defender") });

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const me = this.peer(ws);
    if (!me || me.gone) return;

    if (typeof raw !== "string") return sendError(ws, "bad_message", "Send JSON text frames, not binary");
    if (raw.length > MAX_MESSAGE_SIZE) return sendError(ws, "too_large", `Messages are limited to ${MAX_MESSAGE_SIZE} bytes`);

    let msg: GameMessage;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || typeof (parsed as GameMessage).type !== "string") {
        throw new Error("no type");
      }
      msg = parsed as GameMessage;
    } catch {
      return sendError(ws, "bad_message", 'Messages must be JSON objects with a string "type"');
    }

    if (msg.type === "ping") return trySend(ws, PONG_FRAME); // ping with extra fields
    if (msg.type === "kick") {
      if (!me.isHost) return sendError(ws, "not_host", "Only the host can kick");
      return this.kick(ws, msg.id);
    }
    if (RESERVED_TYPES.has(msg.type)) {
      return sendError(ws, "reserved_type", `"${msg.type}" is a reserved message type`);
    }

    if (!me.isHost) {
      // Clients talk only to the host.
      const host = this.openSockets().find((s) => this.peer(s)?.isHost);
      if (host) trySend(host, JSON.stringify({ ...msg, from: me.id }));
      return;
    }

    // Host: to one client, a list, or everyone else.
    const { to, ...body } = msg as GameMessage & { to?: unknown };
    const out = JSON.stringify({ ...body, from: me.id });
    const clients = this.openSockets().filter((s) => s !== ws);
    if (to === undefined) {
      for (const s of clients) trySend(s, out);
      return;
    }
    const targets = typeof to === "string" ? [to] : Array.isArray(to) ? to : null;
    if (!targets || !targets.every((t) => typeof t === "string")) {
      return sendError(ws, "bad_message", '"to" must be a peer id or a list of peer ids');
    }
    for (const target of targets) {
      const s = clients.find((c) => this.peer(c)?.id === target);
      if (s) trySend(s, out);
      else sendError(ws, "unknown_peer", `No client with id ${target}`, target);
    }
  }

  override async webSocketClose(ws: WebSocket, code: number, _reason: string, _wasClean: boolean): Promise<void> {
    this.depart(ws);
    // Finish the closing handshake if the runtime hasn't already.
    if (ws.readyState !== 3) {
      try {
        ws.close(code === 1005 || code === 1006 ? 1000 : code, "bye");
      } catch {
        // already closed
      }
    }
  }

  override async webSocketError(ws: WebSocket, _error: unknown): Promise<void> {
    this.depart(ws);
  }

  private kick(hostWs: WebSocket, targetId: unknown): void {
    if (typeof targetId !== "string") return sendError(hostWs, "bad_message", 'kick needs an "id"');
    const target = this.openSockets().find((s) => s !== hostWs && this.peer(s)?.id === targetId);
    if (!target) return sendError(hostWs, "unknown_peer", `No client with id ${targetId}`, targetId);
    const att = this.peer(target)!;
    const leave = JSON.stringify({ type: "leave", id: att.id, reason: "kicked" } satisfies ServerMessage);
    for (const s of this.openSockets()) trySend(s, leave); // the kicked client hears it too
    target.serializeAttachment({ ...att, gone: true } satisfies Attachment);
    target.close(CloseCode.Kicked, "kicked");
  }

  /** Announce a socket leaving. If it was the host, close the room for everyone. */
  private depart(ws: WebSocket): void {
    const me = this.peer(ws);
    if (!me || me.gone) return;
    try {
      ws.serializeAttachment({ ...me, gone: true } satisfies Attachment);
    } catch {
      // socket already gone; the flag only guards against double announcements
    }
    const others = this.openSockets().filter((s) => s !== ws);
    if (me.isHost) {
      const closed = JSON.stringify({ type: "room_closed", reason: "host_left" } satisfies ServerMessage);
      for (const s of others) {
        const att = this.peer(s);
        if (att) s.serializeAttachment({ ...att, gone: true } satisfies Attachment);
        trySend(s, closed);
        try {
          s.close(CloseCode.HostLeft, "host_left");
        } catch {
          // ignore
        }
      }
    } else {
      const leave = JSON.stringify({ type: "leave", id: me.id, reason: "left" } satisfies ServerMessage);
      for (const s of others) trySend(s, leave);
    }
  }

  /** Hibernatable sockets that are open and haven't been announced as gone. */
  private openSockets(): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === OPEN && !this.peer(ws)?.gone);
  }

  private peer(ws: WebSocket): Attachment | null {
    return (ws.deserializeAttachment() as Attachment | null) ?? null;
  }

  // ---- Raids (W12) -----------------------------------------------------------------------

  private raidBook(): raids.RaidBook {
    return raids.parseBook(this.getMeta("raids"));
  }

  private saveRaidBook(book: raids.RaidBook): void {
    this.setMeta("raids", JSON.stringify(book));
  }

  private hostSocket(): WebSocket | undefined {
    return this.openSockets().find((ws) => this.peer(ws)?.isHost);
  }

  /** Raider requests come through the Worker, which checked the raider's own host key and set X-Raid-From. */
  private async handleRaid(request: Request, rest: string[]): Promise<Response> {
    const from = request.headers.get("X-Raid-From");
    const now = Date.now();
    const book = this.raidBook();
    const reply = (r: raids.RaidChallenge | raids.RaidError, who: "raider" | "defender", status = 200): Response => {
      if (raids.isRaidError(r)) return errorResponse(r.status, r.error, r.message);
      this.saveRaidBook(book);
      return json(raids.view(r, who), status);
    };
    const body = async (): Promise<Record<string, unknown>> => {
      try {
        const b: unknown = await request.json();
        return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
      } catch {
        return {};
      }
    };

    // GET /raid: the defender host lists raids (polls for new challenges).
    if (rest.length === 0 && request.method === "GET") {
      const denied = await this.authorize(request);
      if (denied) return denied;
      raids.sweep(book, now);
      this.saveRaidBook(book);
      return json({ raids: book.raids.map((x) => raids.view(x, "defender")) });
    }

    // POST /raid: a raider host challenges this world.
    if (rest.length === 0) {
      if (request.method !== "POST") return errorResponse(405, "method_not_allowed", "Use GET or POST");
      if (!from) return errorResponse(401, "raider_key_required", "Send X-Raider-Code and your own room's host key");
      const host = this.hostSocket();
      if (!host) return errorResponse(409, "host_offline", "That world's host isn't online, so it can't be raided now");
      const b = await body();
      const r = raids.challenge(book, { id: randomPeerId(), fromCode: from, fromName: b.name, crew: b.crew, ownCode: this.getMeta("code") ?? "" }, now);
      if (!raids.isRaidError(r)) send(host, { type: "raid_challenge", raid: raids.view(r, "defender") });
      return reply(r, "raider", 201);
    }

    const r = raids.find(book, rest[0]!);
    if (!r) return errorResponse(404, "no_raid", "No raid with that id");
    raids.sweep(book, now);

    // GET /raid/<id>: either side polls.
    if (rest.length === 1) {
      if (request.method !== "GET") return errorResponse(405, "method_not_allowed", "Use GET");
      if (from) return from === r.fromCode ? reply(r, "raider") : errorResponse(403, "not_your_raid", "That raid belongs to another crew");
      const denied = await this.authorize(request);
      return denied ?? reply(r, "defender");
    }

    if (request.method !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const action = rest[1];
    if (action === "collect") {
      if (from !== r.fromCode) return errorResponse(403, "not_your_raid", "Only the raiding crew's host collects the loot");
      return reply(raids.collect(book, r.id), "raider");
    }
    const denied = await this.authorize(request);
    if (denied) return denied;
    const b = await body();
    if (action === "answer") {
      const free = MAX_PLAYERS - this.openSockets().length;
      return reply(raids.answer(book, r.id, b.accept, free, randomHostKey(), now), "defender");
    }
    if (action === "result") return reply(raids.finish(book, r.id, b.outcome, b.loot, now), "defender");
    if (action === "claim") return reply(raids.claim(book, r.id, b.ticket, now), "defender");
    return errorResponse(404, "not_found", "Unknown raid endpoint");
  }

  // ---- Saves -----------------------------------------------------------------------------

  private async authorize(request: Request): Promise<Response | null> {
    const header = request.headers.get("Authorization") ?? "";
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (!match) return errorResponse(401, "host_key_required", "Send the host key as: Authorization: Bearer <hostKey>");
    const stored = this.getMeta("host_key_hash")!;
    if (!safeEqual(await hashHostKey(match[1]!), stored)) {
      return errorResponse(403, "bad_host_key", "That host key doesn't match this room");
    }
    return null;
  }

  private async handleListSaves(request: Request): Promise<Response> {
    if (request.method !== "GET") return errorResponse(405, "method_not_allowed", "Use GET");
    const denied = await this.authorize(request);
    if (denied) return denied;
    const rows = this.sql
      .exec<{ slot: string; version: number; bytes: number; updated_at: number }>(
        "SELECT slot, version, bytes, updated_at FROM saves ORDER BY updated_at DESC",
      )
      .toArray();
    const saves: SaveInfo[] = rows.map((r) => ({ slot: r.slot, version: r.version, bytes: r.bytes, updatedAt: r.updated_at }));
    return json({ saves });
  }

  private async handleSave(request: Request, slot: string): Promise<Response> {
    if (!SLOT_PATTERN.test(slot)) {
      return errorResponse(400, "bad_slot", "Slot names are 1-32 letters, digits, - or _");
    }
    const denied = await this.authorize(request);
    if (denied) return denied;

    switch (request.method) {
      case "GET":
        return this.readSave(slot);
      case "PUT":
        return this.writeSave(request, slot);
      case "DELETE":
        this.ctx.storage.transactionSync(() => {
          this.sql.exec("DELETE FROM save_chunks WHERE slot = ?", slot);
          this.sql.exec("DELETE FROM saves WHERE slot = ?", slot);
        });
        return new Response(null, { status: 204 });
      default:
        return errorResponse(405, "method_not_allowed", "Use GET, PUT or DELETE");
    }
  }

  private currentSave(slot: string): { version: number; bytes: number; chunks: number; updated_at: number } | null {
    return (
      this.sql
        .exec<{ version: number; bytes: number; chunks: number; updated_at: number }>(
          "SELECT version, bytes, chunks, updated_at FROM saves WHERE slot = ?",
          slot,
        )
        .toArray()[0] ?? null
    );
  }

  private readSave(slot: string): Response {
    const meta = this.currentSave(slot);
    if (!meta) return errorResponse(404, "no_save", `No save in slot "${slot}"`);
    const chunks = this.sql
      .exec<{ data: string }>("SELECT data FROM save_chunks WHERE slot = ? ORDER BY idx", slot)
      .toArray();
    return new Response(chunks.map((c) => c.data).join(""), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        ETag: `"${meta.version}"`,
        "X-Save-Version": String(meta.version),
        "X-Save-Updated-At": String(meta.updated_at),
      },
    });
  }

  private async writeSave(request: Request, slot: string): Promise<Response> {
    const declared = Number(request.headers.get("Content-Length") ?? "0");
    if (declared > MAX_SAVE_BYTES) return errorResponse(413, "too_large", `Saves are limited to ${MAX_SAVE_BYTES} bytes`);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength > MAX_SAVE_BYTES) return errorResponse(413, "too_large", `Saves are limited to ${MAX_SAVE_BYTES} bytes`);
    if (bytes.byteLength === 0) return errorResponse(400, "empty_save", "The save body is empty");

    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      JSON.parse(text);
    } catch {
      return errorResponse(400, "bad_save", "The save must be UTF-8 JSON");
    }

    const current = this.currentSave(slot);
    const ifMatch = request.headers.get("If-Match");
    if (ifMatch !== null) {
      const expected = Number(ifMatch.replace(/^W\//, "").replace(/"/g, ""));
      const have = current?.version ?? 0;
      if (!Number.isInteger(expected) || expected !== have) {
        return json({ error: "version_conflict", message: "The save changed since you read it", version: have }, 412);
      }
    }

    const chunks = splitIntoChunks(text, SAVE_CHUNK_CHARS);
    const info: SaveInfo = { slot, version: (current?.version ?? 0) + 1, bytes: bytes.byteLength, updatedAt: Date.now() };
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM save_chunks WHERE slot = ?", slot);
      chunks.forEach((data, idx) => this.sql.exec("INSERT INTO save_chunks (slot, idx, data) VALUES (?, ?, ?)", slot, idx, data));
      this.sql.exec(
        `INSERT INTO saves (slot, version, bytes, chunks, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(slot) DO UPDATE SET version = excluded.version, bytes = excluded.bytes,
           chunks = excluded.chunks, updated_at = excluded.updated_at`,
        slot,
        info.version,
        info.bytes,
        chunks.length,
        info.updatedAt,
      );
    });
    return json(info, 200, { ETag: `"${info.version}"`, "X-Save-Version": String(info.version) });
  }

  // ---- meta table ------------------------------------------------------------------------

  private getMeta(key: string): string | null {
    return this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = ?", key).toArray()[0]?.value ?? null;
  }

  private setMeta(key: string, value: string): void {
    this.sql.exec("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
  }
}

function isPeer(a: Attachment | null): a is Attachment {
  return a !== null;
}

function toPeerInfo(a: Attachment): PeerInfo {
  return a.raider ? { id: a.id, name: a.name, isHost: a.isHost, raider: true } : { id: a.id, name: a.name, isHost: a.isHost };
}

function cleanName(raw: string | null, id: string): string {
  // Drop control characters, collapse spaces, cut to length.
  const name = (raw ?? "").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH);
  return name || `Player ${id.slice(1, 5)}`;
}

function send(ws: WebSocket, msg: ServerMessage): void {
  trySend(ws, JSON.stringify(msg));
}

function trySend(ws: WebSocket, data: string): void {
  try {
    ws.send(data);
  } catch {
    // The socket closed between the check and the send; its close handler will clean up.
  }
}

function sendError(ws: WebSocket, code: ErrorCode, message: string, id?: string): void {
  send(ws, id === undefined ? { type: "error", code, message } : { type: "error", code, message, id });
}

/** Split text into pieces without cutting a UTF-16 surrogate pair in half. */
function splitIntoChunks(text: string, size: number): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(i + size, text.length);
    if (end < text.length) {
      const c = text.charCodeAt(end - 1);
      if (c >= 0xd800 && c <= 0xdbff) end -= 1;
    }
    out.push(text.slice(i, end));
    i = end;
  }
  return out;
}
