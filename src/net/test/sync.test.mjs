// End-to-end check of src/net against the room server. Needs `cd worker && npm run dev` running.
// Set ROOM_SERVER to test another server (default http://localhost:8787).
if (process.env.ROOM_SERVER) globalThis.location = new URL('http://test/?server=' + encodeURIComponent(process.env.ROOM_SERVER));
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
import { Net, bus } from '../../../node_modules/.cache/net-test/net.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };

class Dot {
  constructor(init) { this.id = init.id; this.kind = init.kind; this.owner = init.owner; this.s = { ...init.state }; }
  getState() { return { x: Math.round(this.s.x * 1000) / 1000, z: Math.round(this.s.z * 1000) / 1000 }; }
  setState(s) { this.s = { ...s }; }
  applyInput(i, dt) { this.s.x += i.dx * dt; this.s.z += i.dz * dt; }
}

const host = new Net();
await host.host('Alice');
check(host.isHost && /^[A-Z]{6}$/.test(host.code), `host in room ${host.code}`);
const client = new Net();
await client.join(host.code.toLowerCase(), 'Bob');
check(!client.isHost && client.peers.size === 2, 'client joined, sees 2 peers');
await sleep(300);
check(host.peers.size === 2, 'host sees client');

for (const n of [host, client]) n.entities.define('dot', (init) => new Dot(init));
host.entities.spawn('dot', { id: 'dot:host', owner: host.selfId, state: { x: 0, z: 0 } });
host.entities.spawn('dot', { id: 'dot:client', owner: client.selfId, state: { x: 0, z: 0 } });

// 3 s of play at 60 Hz: host moves +x at 2/s, client moves +z at 3/s.
const dt = 1 / 60;
const clientViews = [];
for (let i = 0; i < 180; i++) {
  host.entities.submitInput('dot:host', { dx: 2, dz: 0 }, dt);
  client.entities.submitInput('dot:client', { dx: 0, dz: 3 }, dt);
  host.update(dt); client.update(dt);
  client.frame();
  const v = client.entities.get('dot:host');
  if (v) clientViews.push(v.s.x);
  await sleep(1000 / 60);
}
await sleep(400);
for (let i = 0; i < 30; i++) { host.update(dt); client.update(dt); client.frame(); await sleep(16); }
const hd = host.entities.get('dot:host').s, hc = host.entities.get('dot:client').s;
const cd = client.entities.get('dot:host').s, cc = client.entities.get('dot:client').s;
console.log({ hostHost: hd, hostClient: hc, clientHost: cd, clientClient: cc });
check(Math.abs(hd.x - 6) < 0.01, 'host dot moved 6 on the host');
check(hc.z > 8.5 && hc.z <= 9.001, `client dot moved on the host (${hc.z}; inputs before the spawn arrived are dropped)`);
check(Math.abs(cc.z - hc.z) < 0.01, `client prediction matches host after acks (${cc.z})`);
check(Math.abs(cd.x - hd.x) < 0.05, `client sees host dot at host position after settling (${cd.x})`);
// smoothness: client's view of host dot should increase monotonically in small steps
let maxStep = 0, backwards = 0;
for (let i = 1; i < clientViews.length; i++) { const d = clientViews[i] - clientViews[i - 1]; maxStep = Math.max(maxStep, d); if (d < -1e-6) backwards++; }
check(backwards === 0 && maxStep < 0.2, `remote motion is smooth (max step ${maxStep.toFixed(3)}, backwards ${backwards})`);

// RPC and broadcast
host.handle('add', ([a, b], from) => { if (from !== client.selfId) throw new Error('wrong from'); return a + b; });
check((await client.hostCall('add', [2, 3])) === 5, 'client hostCall returns host result');
let rejected = false; try { await client.hostCall('nope'); } catch { rejected = true; }
check(rejected, 'unknown RPC rejects');
check((await host.hostCall('add2', null).catch(() => 'rej')) === 'rej', 'host-local unknown RPC rejects');
let got = null; client.onEvent('boom', (p) => (got = p));
host.broadcast('boom', { n: 1 });
await sleep(300);
check(got && got.n === 1, 'broadcast event reached client');
let threw = false; try { client.broadcast('x'); } catch { threw = true; }
check(threw, 'client cannot broadcast');

// start + late joiner
let started = null; const off = bus.on('net:start', (p) => (started = p.scene));
host.startGame('net-test');
await sleep(300);
const late = new Net();
let lateStart = false;
late.entities.define('dot', (init) => new Dot(init));
await late.join(host.code, 'Cara');
await sleep(500);
check(late.started && late.startedScene === 'net-test', 'late joiner learns the game started');
check(!!late.entities.get('dot:host') && !!late.entities.get('dot:client'), 'late joiner got a full snapshot');
off();

// room full
const extra = [];
for (let i = 0; i < 3; i++) { const n = new Net(); await n.join(host.code, 'P' + i); extra.push(n); }
let fullErr = null; try { await new Net().join(host.code, 'Seventh'); } catch (e) { fullErr = e; }
check(fullErr && fullErr.code === 'room_full', `7th player refused (${fullErr && fullErr.message})`);
let badErr = null; try { await new Net().join('ZZZZZZ', 'x'); } catch (e) { badErr = e; }
check(badErr && badErr.code === 'room_not_found', `bad code refused (${badErr && badErr.message})`);

// host leaves -> everyone disconnected with host_left
const reasons = [];
bus.on('net:disconnected', (p) => reasons.push(p.reason));
host.leave();
await sleep(1500);
console.log('reasons', reasons);
check(reasons.filter((r) => r === 'host_left').length === 5 && reasons.includes('left'), 'everyone got host_left; host got left');
check(client.state === 'offline' && client.entities.all().length === 0, 'client reset to offline');
// kick, then host reopens the same room with the saved key
const h2 = new Net(); await h2.host('Host2'); const code2 = h2.code;
const k = new Net(); await k.join(code2, 'Kicked'); await sleep(200);
const before = reasons.length;
h2.kick(k.selfId); await sleep(800);
check(reasons.slice(before).includes('kicked') && k.state === 'offline', 'kicked client is sent out with reason kicked');
h2.leave(); await sleep(300);
const h3 = new Net(); await h3.host('Host2', { reopen: true });
check(h3.code === code2 && h3.isHost, `host reopened the same room ${h3.code}`);
h3.leave();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
