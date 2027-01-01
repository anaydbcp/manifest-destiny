// Headless 2-client run of the main game: host + client connect through a room server, sit in seats,
// land on Thessa and reach the first stage (the client picks up a drone part the host credits).
// Run the room server (cd worker && npm run dev), then in two shells from the repo root:
//   ROLE=host node src/game/test/run.mjs      ROLE=client node src/game/test/run.mjs
// ROOM_SERVER overrides http://localhost:8787.
const role = process.env.ROLE!;
const fs = await import('node:fs');
const store = new Map<string, string>();
const mk = () => ({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, String(v)), removeItem: (k: string) => store.delete(k) });
(globalThis as any).localStorage = mk(); (globalThis as any).sessionStorage = mk();
(globalThis as any).location = new URL('http://test/?server=' + (process.env.ROOM_SERVER ?? 'http://localhost:8787'));
const THREE = await import('three');
const { net } = await import('/src/net/index.ts');
const { bus } = await import('/src/core/EventBus.ts');
await import('/src/content/index.ts');
const { GameSession } = await import('/src/game/GameSession.ts');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (...a: unknown[]) => console.log(`[${role}]`, ...a);
const stages: string[] = []; bus.on('objectives:stageStarted', ({ stageId }: any) => stages.push(stageId));
const phases: string[] = []; bus.on('game:phase', (s: any) => phases.push(`${s.phase}:${s.planet}`));
const results: string[] = []; bus.on('landing:result', (r: any) => results.push(r.outcome));
const progress: any[] = []; bus.on('ui:objectiveProgress', (p: any) => progress.push(p));
if (role === 'host') { await net.host('Host'); fs.writeFileSync(process.env.CODE_FILE ?? '/tmp/md-game-code', net.code!); log('room', net.code); }
else { let code = ''; for (let i = 0; i < 100 && !code; i++) { try { code = fs.readFileSync(process.env.CODE_FILE ?? '/tmp/md-game-code', 'utf8'); } catch { await sleep(100); } } await net.join(code, 'Client'); log('joined', code); }
const session = new GameSession({ parent: new THREE.Object3D() });
session.begin();
await session.stations.claim(role === 'host' ? 'pilot' : 'navigator').catch((e: Error) => log('claim failed', e.message));
const dt = 0.05;
let started = false;
for (let i = 0; i < 20 * 60; i++) {
  session.update(dt); session.frame(dt);
  if (role === 'host' && !started && net.peers.size >= 2 && (Object.values(session.stations.seats).filter(Boolean).length >= 2 || i > 300)) { started = true; log('start landing:', session.landing.start('landing')); }
  // Client walks to the drone parts once on the planet.
  if (role === 'client' && session.state.phase === 'planet' && session.campaign) {
    const pk = (session.campaign.placeholders as any).pickups.find((p: any) => !p.taken);
    if (pk) session.me.set(pk.mesh.position.x, 0, pk.mesh.position.z);
  }
  if (session.state.phase === 'planet' && stages.length && (role === 'host' ? progress.some((p) => p.have >= 1) : i > 20 * 40)) break;
  await sleep(dt * 1000 / 4);
}
log('phases', phases.join(' > '));
log('landing', results.join(','), 'seats', JSON.stringify(session.stations.seats));
log('stages', stages.join(','), 'progress', JSON.stringify(progress.at(-1)));
const ok = session.state.phase === 'planet' && stages[0] === 'thessa.1' && results.length > 0;
log(ok ? 'REACHED THESSA STAGE 1' : 'DID NOT REACH');
process.exitCode = ok ? 0 : 1;
await sleep(500);
net.leave?.();
process.exit(process.exitCode ?? 0);
