// Smoke test against a running `npm run dev` (wrangler dev).
//   npm run dev          (in one terminal)
//   npm run smoke        (in another; BASE_URL defaults to http://localhost:8787)
// Uses Node 22's built-in fetch and WebSocket, no extra packages.

const BASE = process.env.BASE_URL ?? "http://localhost:8787";
const WS_BASE = BASE.replace(/^http/, "ws");

// Under wrangler dev, a close that the room starts on a hibernated socket only reaches a Node
// client once the local runtime drops the connection, about 10 seconds later. The close
// code is right; it's just late. Browsers report it sooner. Clients should act on the
// room's own message (room_closed, leave with reason "kicked") rather than wait for the close.
const SERVER_CLOSE_MS = 20000;

let failures = 0;
function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
}

/** Open a socket and collect its messages. */
function connect(code, { name, key } = {}) {
  const url = new URL(`${WS_BASE}/room/${code}/ws`);
  if (name) url.searchParams.set("name", name);
  if (key) url.searchParams.set("key", key);
  const ws = new WebSocket(url);
  const inbox = [];
  const waiters = [];
  let closed = null;
  ws.addEventListener("message", (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === "welcome") client.id = msg.you.id;
    inbox.push(msg);
    for (const w of [...waiters]) if (w.pred(msg)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(msg); }
  });
  const closedP = new Promise((resolve) => ws.addEventListener("close", (e) => { closed = { code: e.code, reason: e.reason }; resolve(closed); }));
  const client = {
    id: null, ws, inbox, closedP,
    get closed() { return closed; },
    send: (obj) => ws.send(typeof obj === "string" ? obj : JSON.stringify(obj)),
    next(pred, ms = 3000) {
      const hit = inbox.find(pred);
      if (hit) { inbox.splice(inbox.indexOf(hit), 1); return Promise.resolve(hit); }
      return new Promise((resolve, reject) => {
        const w = { pred, resolve: (m) => { clearTimeout(t); inbox.splice(inbox.indexOf(m), 1); resolve(m); } };
        const t = setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); reject(new Error("timeout waiting for message")); }, ms);
        waiters.push(w);
      });
    },
    close: () => ws.close(1000),
  };
  return client;
}
const type = (t) => (m) => m.type === t;
const withTimeout = (p, ms = 3000) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error("timeout")), ms))]);

async function main() {
  // Create a room
  const created = await fetch(`${BASE}/room`, { method: "POST" });
  const room = await created.json();
  check("POST /room creates a room", created.status === 201 && /^[A-Z]{6}$/.test(room.code) && room.hostKey?.length > 20, room.code);

  // Joining before the host is there is refused
  const early = connect(room.code, { name: "Early" });
  const earlyErr = await early.next(type("error"));
  const earlyClose = await withTimeout(early.closedP);
  check("client can't join before the host", earlyErr.code === "host_offline" && earlyClose.code === 4002);

  // Wrong host key is refused
  const bad = connect(room.code, { key: "not-the-key" });
  check("wrong host key is refused", (await bad.next(type("error"))).code === "bad_host_key");

  // Host joins
  const host = connect(room.code, { name: "Host", key: room.hostKey });
  const hw = await host.next(type("welcome"));
  check("host gets welcome as host", hw.you.isHost && hw.hostId === hw.you.id && hw.peers.length === 1);

  // Second host connection is refused
  const host2 = connect(room.code, { key: room.hostKey });
  check("second host connection is refused", (await host2.next(type("error"))).code === "host_already_connected");

  // Client joins
  const a = connect(room.code, { name: "Alice" });
  const aw = await a.next(type("welcome"));
  check("client gets welcome", !aw.you.isHost && aw.hostId === hw.you.id && aw.peers.length === 2);
  const hj = await host.next(type("join"));
  check("host hears the join", hj.peer.id === aw.you.id && hj.peer.name === "Alice");

  // Relay: client -> host
  a.send({ type: "input", seq: 1, keys: ["w"] });
  const toHost = await host.next(type("input"));
  check("client message reaches the host with from", toHost.from === aw.you.id && toHost.seq === 1);

  // Second client
  const b = connect(room.code, { name: "Bob" });
  const bw = await b.next(type("welcome"));
  await a.next(type("join"));
  await host.next(type("join"));

  // Relay: host -> all
  host.send({ type: "snapshot", tick: 7 });
  const [sa, sb] = await Promise.all([a.next(type("snapshot")), b.next(type("snapshot"))]);
  check("host broadcast reaches every client", sa.tick === 7 && sb.tick === 7 && sa.from === hw.you.id);

  // Relay: host -> one client
  host.send({ type: "private", to: bw.you.id, secret: 42 });
  const pb = await b.next(type("private"));
  check("host message with to reaches only that client", pb.secret === 42 && pb.to === undefined);
  let aGotPrivate = true;
  try { await a.next(type("private"), 500); } catch { aGotPrivate = false; }
  check("other clients don't get it", !aGotPrivate);

  // Client messages never go to other clients
  b.send({ type: "chat", text: "hi" });
  await host.next(type("chat"));
  let aGotChat = true;
  try { await a.next(type("chat"), 500); } catch { aGotChat = false; }
  check("client messages go only to the host", !aGotChat);

  // Reserved types and bad JSON
  a.send({ type: "welcome" });
  check("reserved types are refused", (await a.next(type("error"))).code === "reserved_type");
  a.send("not json");
  check("bad JSON is refused", (await a.next(type("error"))).code === "bad_message");

  // Ping
  a.send('{"type":"ping"}');
  check("ping gets pong", !!(await a.next(type("pong"))));

  // Fill the room to 6
  const more = [];
  for (const n of ["C", "D", "E"]) { const c = connect(room.code, { name: n }); await c.next(type("welcome")); more.push(c); }
  // 7th is refused
  const seventh = connect(room.code, { name: "Seventh" });
  const full = await seventh.next(type("error"));
  const fullClose = await withTimeout(seventh.closedP);
  check("7th join is refused with room_full", full.code === "room_full" && fullClose.code === 4001);

  // Leave event
  more[2].close();
  const leave = await host.next(type("leave"));
  check("leave event reaches the host", leave.reason === "left");

  // Kick
  host.send({ type: "kick", id: more[1].id });
  const kclose = await withTimeout(more[1].closedP, SERVER_CLOSE_MS);
  check("host can kick a client", kclose.code === 4005);

  // Saves
  const saveUrl = `${BASE}/room/${room.code}/save`;
  let r = await fetch(saveUrl, { method: "PUT", body: JSON.stringify({ world: 1 }) });
  check("save without host key is refused", r.status === 401);
  r = await fetch(saveUrl, { method: "PUT", headers: { Authorization: "Bearer wrong" }, body: "{}" });
  check("save with wrong key is refused", r.status === 403);
  r = await fetch(saveUrl, { headers: { Authorization: "Bearer wrong" } });
  check("load with wrong key is refused", r.status === 403);
  const auth = { Authorization: `Bearer ${room.hostKey}` };
  r = await fetch(saveUrl, { method: "PUT", headers: auth, body: JSON.stringify({ world: 1 }) });
  const s1 = await r.json();
  check("host can save, version 1", r.status === 200 && s1.version === 1);
  r = await fetch(saveUrl, { method: "PUT", headers: { ...auth, "If-Match": '"1"' }, body: JSON.stringify({ world: 2 }) });
  check("second save is version 2", (await r.json()).version === 2);
  r = await fetch(saveUrl, { method: "PUT", headers: { ...auth, "If-Match": '"1"' }, body: "{}" });
  check("stale If-Match is refused", r.status === 412);
  r = await fetch(saveUrl, { headers: auth });
  const loaded = await r.json();
  check("host can load the latest save", loaded.world === 2 && r.headers.get("X-Save-Version") === "2");
  const big = JSON.stringify({ blob: "é".repeat(700_000) + "😀".repeat(300_000) });
  r = await fetch(`${saveUrl}/big`, { method: "PUT", headers: auth, body: big });
  check("large save across several chunks", r.status === 200);
  r = await fetch(`${saveUrl}/big`, { headers: auth });
  check("large save reads back identical", (await r.text()) === big);
  r = await fetch(`${BASE}/room/${room.code}/saves`, { headers: auth });
  check("list saves", (await r.json()).saves.length === 2);
  r = await fetch(`${saveUrl}/big`, { method: "DELETE", headers: auth });
  check("delete a save", r.status === 204);

  // Host leaves -> room closes for everyone
  host.close();
  const rc = await a.next(type("room_closed"));
  const aclose = await withTimeout(a.closedP, SERVER_CLOSE_MS);
  check("host leaving closes the room", rc.reason === "host_left" && aclose.code === 4000);
  await withTimeout(b.closedP, SERVER_CLOSE_MS);

  // Host can come back; save is still there
  const back = connect(room.code, { key: room.hostKey });
  check("host can reopen the room", (await back.next(type("welcome"))).you.isHost);
  r = await fetch(saveUrl, { headers: auth });
  check("save survives the host leaving", (await r.json()).world === 2);
  back.close();

  // Unknown room
  const nowhere = connect("ZZZZZZ");
  check("unknown room is refused", (await nowhere.next(type("error"))).code === "room_not_found");
  r = await fetch(`${BASE}/room/ZZZZZZ/save`, { headers: auth });
  check("unknown room save 404s", r.status === 404);

  console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
