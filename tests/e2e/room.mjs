// In-process stand-in for the W1 room server (worker/src/room.ts), for the e2e test.
// Same routing rules: clients talk only to the host (with `from`), the host reaches everyone
// else or a `to` list; host key required to host and to read or write saves.
import { randomBytes } from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_PLAYERS = 6;
const rooms = new Map();
const socketOwner = new Map(); // key `${thread}:${sid}` -> { room, peer }

const code6 = () => Array.from({ length: 6 }, () => ALPHABET[randomBytes(1)[0] % ALPHABET.length]).join('');
const json = (status, body, headers = {}) => ({ status, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } });

export function handleFetch(req) {
  const u = new URL(req.url);
  const parts = u.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'room') return json(404, { error: 'not_found' });
  if (parts.length === 1 && req.method === 'POST') {
    let code = code6();
    while (rooms.has(code)) code = code6();
    const hostKey = randomBytes(16).toString('hex');
    rooms.set(code, { code, hostKey, peers: new Map(), saves: new Map() });
    return json(200, { code, hostKey, wsPath: `/room/${code}/ws`, maxPlayers: MAX_PLAYERS });
  }
  const room = rooms.get((parts[1] ?? '').toUpperCase());
  if (!room) return json(404, { error: 'room_not_found' });
  const auth = (req.headers.Authorization ?? req.headers.authorization ?? '').replace(/^Bearer /, '');
  if (parts[2] === 'saves' || parts[2] === 'save') {
    if (!auth) return json(401, { error: 'host_key_required' });
    if (auth !== room.hostKey) return json(403, { error: 'bad_host_key' });
  }
  if (parts[2] === 'saves') return json(200, { saves: [...room.saves.entries()].map(([slot, s]) => ({ slot, version: s.version, bytes: s.data.length, updatedAt: s.at })) });
  if (parts[2] === 'save') {
    const slot = parts[3] ?? 'default';
    if (req.method === 'PUT') {
      const prev = room.saves.get(slot);
      const version = (prev?.version ?? 0) + 1;
      room.saves.set(slot, { version, data: req.body, at: Date.now() });
      return json(200, { slot, version, bytes: req.body.length, updatedAt: Date.now() });
    }
    if (req.method === 'GET') {
      const s = room.saves.get(slot);
      if (!s) return json(404, { error: 'no_save' });
      return { status: 200, body: s.data, headers: { 'Content-Type': 'application/json', 'X-Save-Version': String(s.version) } };
    }
    if (req.method === 'DELETE') { room.saves.delete(slot); return json(200, { ok: true }); }
  }
  return json(404, { error: 'not_found' });
}

/** `send(thread, msg)` posts to a worker thread. */
export function openSocket(thread, sid, url, send) {
  const u = new URL(url);
  const code = (u.pathname.split('/')[2] ?? '').toUpperCase();
  const room = rooms.get(code);
  const refuse = (c, closeCode, message) => {
    send(thread, { op: 'ws-opened', sid });
    send(thread, { op: 'ws-msg', sid, data: JSON.stringify({ type: 'error', code: c, message }) });
    send(thread, { op: 'ws-closed', sid, code: closeCode, reason: c });
  };
  if (!room) return refuse('room_not_found', 4004, 'No room with that code');
  const key = u.searchParams.get('key');
  if (key && key !== room.hostKey) return refuse('bad_host_key', 4006, 'Bad host key');
  const wantsHost = !!key;
  const host = [...room.peers.values()].find((p) => p.isHost);
  if (wantsHost && host) return refuse('host_already_connected', 4003, 'Host already connected');
  if (!wantsHost && !host) return refuse('host_offline', 4002, 'Host offline');
  if (room.peers.size >= MAX_PLAYERS) return refuse('room_full', 4001, 'Room full');
  const id = randomBytes(4).toString('hex');
  const peer = { id, name: u.searchParams.get('name') || 'Player', isHost: wantsHost, thread, sid };
  const info = (p) => ({ id: p.id, name: p.name, isHost: p.isHost });
  const others = [...room.peers.values()];
  room.peers.set(id, peer);
  socketOwner.set(`${thread.threadId}:${sid}`, { room, peer });
  send(thread, { op: 'ws-opened', sid });
  const hostId = wantsHost ? id : host.id;
  send(thread, { op: 'ws-msg', sid, data: JSON.stringify({ type: 'welcome', code, you: info(peer), hostId, peers: [...others, peer].map(info), maxPlayers: MAX_PLAYERS }) });
  for (const o of others) send(o.thread, { op: 'ws-msg', sid: o.sid, data: JSON.stringify({ type: 'join', peer: info(peer) }) });
}

export function socketSend(thread, sid, data, send) {
  const own = socketOwner.get(`${thread.threadId}:${sid}`);
  if (!own) return;
  const { room, peer } = own;
  const msg = JSON.parse(data);
  if (msg.type === 'ping') return send(thread, { op: 'ws-msg', sid, data: '{"type":"pong"}' });
  const to = (p, body) => send(p.thread, { op: 'ws-msg', sid: p.sid, data: JSON.stringify(body) });
  if (!peer.isHost) {
    const host = [...room.peers.values()].find((p) => p.isHost);
    if (host) to(host, { ...msg, from: peer.id });
    return;
  }
  const { to: target, ...body } = msg;
  const out = { ...body, from: peer.id };
  const clients = [...room.peers.values()].filter((p) => p !== peer);
  const list = target === undefined ? clients : clients.filter((c) => (Array.isArray(target) ? target : [target]).includes(c.id));
  for (const c of list) to(c, out);
}

export function socketClose(thread, sid, send) {
  const k = `${thread.threadId}:${sid}`;
  const own = socketOwner.get(k);
  if (!own) return;
  socketOwner.delete(k);
  const { room, peer } = own;
  room.peers.delete(peer.id);
  send(thread, { op: 'ws-closed', sid, code: 1000, reason: 'bye' });
  for (const o of room.peers.values()) {
    send(o.thread, { op: 'ws-msg', sid: o.sid, data: JSON.stringify(peer.isHost ? { type: 'room_closed', reason: 'host_left' } : { type: 'leave', id: peer.id, reason: 'left' }) });
  }
}
