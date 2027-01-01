/**
 * One headless player for the e2e test (runs in a worker thread, see run.mjs). The host drives the
 * game; both clients check what they can see. Every check goes to the main thread as a result line.
 */
import { control, post, role } from './shim';
import * as THREE from 'three';
import { bus } from '../../src/core/EventBus';
import { net } from '../../src/net';
import { registerContent } from '../../src/content';
import { ShipEntity } from '../../src/ship/ShipEntity';
import { CREW_SHIP_ID } from '../../src/ship/controls';
import { StationSystem } from '../../src/ship/stations/StationSystem';
import { LandingSequence } from '../../src/landing/LandingSequence';
import { SpaceDirector } from '../../src/space/SpaceDirector';
import { starmap } from '../../src/starmap';
import { enemies, linkEnemiesToNet } from '../../src/enemies';
import { GoonDirector, fastGoonRules } from '../../src/goons/GoonDirector';
import { ObjectiveRunner } from '../../src/objectives/ObjectiveRunner';
import { LootSystem } from '../../src/loot/LootSystem';
import { saves } from '../../src/save';
import { defs } from '../../src/data';
import { ColonyManager } from '../../src/building/ColonyManager';
import { installSession as installSpacePlugin, spaceDirector } from '../../src/game/plugins/space';
import { install as installAmbientPlugin } from '../../src/game/plugins/ambient';
import type { GamePluginContext, GameSessionContext } from '../../src/game/plugins';
import '../../src/ui/events';

const me = role === 'host' ? 'H' : 'J';
let step = 'boot';
const check = (ok: boolean, name: string, detail = '') => post({ op: 'check', who: me, step, ok, name, detail });
const fail = (name: string, err: unknown) => check(false, name, err instanceof Error ? `${err.message}\n${(err.stack ?? '').split('\n').slice(1, 4).join('\n')}` : String(err));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (cond()) return true; await sleep(50); }
  return cond();
}
/** Host ↔ joiner barrier through the main thread (the test's own sync, not the game's). */
const flags = new Set<string>();
control.push((m) => { if (m.op === 'flag') flags.add(m.name as string); });
const signal = (name: string) => post({ op: 'flag', name });
const waitFlag = (name: string, ms = 60_000) => until(() => flags.has(name), ms);
let joinCode = '';
control.push((m) => { if (m.op === 'code') joinCode = m.code as string; });

// What every client saw.
const seen = {
  encounterStarted: [] as string[], encounterEnded: [] as string[], phases: [] as string[],
  stages: [] as string[], meter: [] as Array<{ active: boolean; left: number; total: number }>, cleared: 0,
  drops: [] as Array<{ id: string; owner?: string }>, inventory: 0, landingResults: [] as string[], saveErrors: [] as string[],
};
bus.on('space:encounterStarted', (e) => seen.encounterStarted.push(e.kind));
bus.on('space:encounterEnded', (e) => seen.encounterEnded.push(`${e.kind}:${e.outcome}`));
bus.on('starmap:phase', ({ phase }) => seen.phases.push(phase));
bus.on('ui:objectiveChain', (c) => seen.stages.push(c.current?.id ?? 'done'));
bus.on('ui:goonMeter', (m) => seen.meter.push(m));
bus.on('ui:goonCleared', () => seen.cleared++);
bus.on('loot:dropSpawned', (d) => seen.drops.push({ id: d.id, owner: d.owner ?? undefined }));
bus.on('loot:inventory', () => seen.inventory++);
bus.on('landing:result', (r) => seen.landingResults.push(`${r.kind}:${r.outcome}`));
bus.on('save:error', ({ message }) => seen.saveErrors.push(message));
const ambientSeen = { time: 0, weather: 0 };
bus.on('ambient:time', () => ambientSeen.time++);
bus.on('ambient:weather', () => ambientSeen.weather++);
(process as unknown as { on(ev: string, fn: (e: unknown) => void): void }).on('unhandledRejection', (e) => fail('unhandled promise rejection', e));

async function main(): Promise<void> {
  // ---------------------------------------------------------------- lobby and join code
  step = 'lobby';
  try {
    if (role === 'host') {
      await net.host('Host');
      check(/^[A-Z]{6}$/.test(net.code ?? ''), 'host gets a 6-letter join code', net.code ?? '');
      post({ op: 'code', code: net.code });
    } else {
      await until(() => !!joinCode, 10_000);
      await net.join(joinCode.toLowerCase(), 'Joiner');
    }
    check(await until(() => net.peers.size === 2, 5000), 'both players in the room', `peers ${net.peers.size}`);
  } catch (err) { fail('lobby', err); return finish(); }

  // ---------------------------------------------------------------- world
  step = 'setup';
  const problems = registerContent();
  check(problems.length === 0, 'content defs validate', problems.slice(0, 6).join('; '));
  const root = new THREE.Scene();
  const ship = new ShipEntity(CREW_SHIP_ID, root);
  ship.owner = undefined;
  net.entities.register(ship);
  const stations = new StationSystem(ship);
  const landing = new LandingSequence(ship, stations, { landed: true });
  const space = new SpaceDirector(stations, { loadModels: false });
  starmap.attachNet();
  linkEnemiesToNet(enemies, net);
  const crew = () => net.peerList.map((p, i) => ({ id: p.id, position: { x: i * 2, y: 0, z: 0 } }));
  const goons = new GoonDirector({ rules: { ...fastGoonRules(), randomPerMinute: 0 }, crew });
  goons.linkUi();
  const objectives = new ObjectiveRunner({ chain: 'chain.thessa.m1', crew });
  objectives.linkUi();
  const loot = new LootSystem();
  loot.crew = () => net.peerList.map((p) => p.id);
  let running = true;
  const dt = 1 / 60;
  (async () => {
    while (running) {
      try {
        stations.update(dt);
        landing.update(dt);
        space.update(dt);
        enemies.update(dt);
        goons.update(dt);
        objectives.update(dt);
        net.update(dt);
        net.frame();
        enemies.frame(1, dt);
        space.frame(dt);
      } catch (err) { fail('game loop threw', err); running = false; }
      await sleep(1000 / 60);
    }
  })();
  signal(`${me}:ready`);
  await waitFlag(role === 'host' ? 'J:ready' : 'H:ready');

  // ---------------------------------------------------------------- takeoff, star map travel with an encounter, landing
  step = 'travel';
  if (role === 'host') {
    starmap.at = 'obrun';
    let forced = false;
    const waitResult = (kind: string) => new Promise<string>((res) => {
      const off = bus.on('landing:result', (r) => { if (r.kind === kind) { off(); res(r.outcome); } });
      setTimeout(() => { off(); res('timeout'); }, 30_000);
    });
    starmap.handlers = {
      takeoff: async () => {
        const err = landing.start('takeoff');
        if (err) { check(false, 'takeoff starts', err); return false; }
        const out = await waitResult('takeoff');
        check(out !== 'timeout', 'takeoff sequence finishes', out);
        return out !== 'failed' && out !== 'timeout';
      },
      flyLeg: async (leg) => {
        if (!forced) { forced = true; leg.encounter = 'pirates'; }
        await sleep(300);
      },
      encounter: async (kind, leg) => {
        // Stand-in gunners: shoot every contact after a few seconds.
        const gun = setInterval(() => { for (const a of space.actors.values()) if (a.spec.hostile && a.age > 2) a.damage(999); }, 500);
        const out = await space.encounterHandler()(kind, leg);
        clearInterval(gun);
        return out;
      },
      land: async () => {
        const err = landing.start('landing');
        if (err) { check(false, 'landing starts', err); return false; }
        const out = await waitResult('landing');
        check(out !== 'timeout', 'landing sequence finishes', out);
        return out !== 'timeout';
      },
      loadPlanet: async () => undefined,
      fuel: () => ship.sim.stats.fuel,
      spendFuel: (n) => ship.sim.addFuel(-n),
    };
    try {
      const r = await Promise.race([starmap.travel('thessa', 'cheapest'), sleep(90_000).then(() => ({ ok: false, reason: 'travel timed out after 90 s' }))]);
      check(r.ok, 'star map travel Obrun → Thessa', r.reason ?? '');
      check(starmap.at === 'thessa', 'crew is at Thessa', starmap.at);
      check(landing.landed, 'ship is landed on Thessa');
    } catch (err) { fail('travel', err); }
    signal('travelled');
  } else {
    await waitFlag('travelled', 120_000);
    await sleep(500);
    check(seen.encounterStarted.length > 0 && seen.encounterEnded.length > 0, 'joiner saw the encounter start and end', `${seen.encounterStarted} / ${seen.encounterEnded}`);
    check(seen.landingResults.some((x) => x.startsWith('takeoff')) && seen.landingResults.some((x) => x.startsWith('landing')), 'joiner saw takeoff and landing results', seen.landingResults.join(', '));
    check(starmap.at === 'thessa', 'joiner star map mirror shows Thessa', starmap.at);
    check(seen.phases.includes('landing'), 'joiner saw star map phases', [...new Set(seen.phases)].join(', '));
  }

  // ---------------------------------------------------------------- first objective stages on Thessa
  step = 'objectives';
  if (role === 'host') {
    bus.emit('goons:landed', { planet: 'planet.thessa' });
    objectives.start('chain.thessa.m1');
    await sleep(500);
    for (let i = 0; i < 3; i++) bus.emit('objectives:collected', { itemId: 'item.drone-part' });
    await sleep(300);
    bus.emit('objectives:puzzleSolved', { id: 'puzzle.thessa.gate' });
    check(objectives.stageIndex === 2, 'host: drone parts and gate complete the first two stages', `stage ${objectives.stageIndex}`);
    signal('objectives');
  } else {
    await waitFlag('objectives');
    check(await until(() => seen.stages.includes('thessa.m1.uplink'), 3000), 'joiner panel revealed stages one by one', seen.stages.join(' → '));
    check(seen.stages[0] === 'thessa.m1.drone', 'joiner first saw only stage 1', seen.stages[0] ?? 'none');
  }

  // ---------------------------------------------------------------- goon attack
  step = 'goons';
  if (role === 'host') {
    goons.force('debug');
    await until(() => seen.meter.some((m) => m.active && m.total > 0), 9000);
    const spawned = enemies.all().filter((e) => String(e.def.faction) === 'goon').length;
    check(spawned > 0, 'goon attack spawns goons after the warning', `${spawned} goons`);
    signal('goons-spawned');
    await waitFlag('J:goons-seen', 10_000);
    for (let w = 0; w < 16 && goons.active; w++) {
      for (const e of [...enemies.all()]) if (!e.isDead && String(e.def.faction) === 'goon') enemies.damage(e.id, 1e6, 'e2e');
      await sleep(1500);
    }
    const left = enemies.all().filter((e) => !e.isDead && String(e.def.faction) === 'goon').map((e) => e.def.id);
    check(!goons.active, 'killing every goon ends the attack', `active ${goons.active}, live goons: ${left.join(',') || 'none'}, meter ${JSON.stringify(seen.meter.at(-1))}`);
    signal('goons-done');
  } else {
    await waitFlag('goons-spawned', 15_000);
    const m = seen.meter.find((x) => x.active && x.total > 0);
    check(!!m, 'joiner sees GOON ATTACK meter', m ? `${m.left}/${m.total}` : 'no meter');
    check(await until(() => enemies.all().some((e) => String(e.def.faction) === 'goon'), 3000), 'joiner sees the goons through net sync', `${enemies.all().length} enemies mirrored`);
    signal('J:goons-seen');
    await waitFlag('goons-done', 30_000);
    check(await until(() => seen.cleared > 0, 3000), 'joiner sees CLEARED');
  }

  // ---------------------------------------------------------------- loot
  step = 'loot';
  if (role === 'host') {
    bus.emit('loot:roll', { table: 'loot.vault', point: [1, 0, 1], source: 'e2e' });
    signal('loot');
  } else {
    await waitFlag('loot');
    const mine = () => [...loot.drops.values()].filter((d) => !d.owner || d.owner === net.selfId);
    check(await until(() => mine().length > 0, 4000), 'joiner sees loot drops it can take', `${loot.drops.size} drops known, ${seen.drops.length} spawn events`);
    const d = mine()[0];
    if (d) {
      try {
        const before = seen.inventory;
        await net.hostCall('loot:pickup', { id: d.id });
        check(await until(() => seen.inventory > before || !loot.drops.has(d.id), 3000), 'joiner picks up a drop through the host', d.item);
      } catch (err) { fail('joiner pickup', err); }
    }
    signal('J:loot');
  }
  if (role === 'host') await waitFlag('J:loot', 15_000);

  // ---------------------------------------------------------------- save and reload
  step = 'save';
  if (role === 'host') {
    try {
      check(saves.canSave, 'host can save');
      await saves.save('e2e');
      check(seen.saveErrors.length === 0, 'host save went to the room', seen.saveErrors.join('; '));
      // Lose progress, then reload.
      objectives.setState({ ...objectives.getState(), stage: 0, checkpoint: 0, progress: {} });
      starmap.at = 'relay';
      const w = await saves.load();
      check(!!w, 'host reloads the world save');
      check(objectives.stageIndex === 2, 'objective progress survives save and reload', `stage ${objectives.stageIndex}`);
      check(starmap.at === 'thessa', 'star map position survives save and reload', starmap.at);
      const keys = w ? Object.keys((w as unknown as { systems?: Record<string, unknown> }).systems ?? w) : [];
      check(keys.length > 0, 'save holds the registered systems', keys.join(', '));
    } catch (err) { fail('save and reload', err); }
    signal('saved');
  } else {
    await waitFlag('saved', 20_000);
    check(!saves.canSave, 'joiner cannot save the world');
    let refused = false;
    try { await saves.save('e2e-joiner'); } catch { refused = true; }
    check(refused, 'joiner save is refused');
    signal('J:done');
  }
  if (role === 'host') await waitFlag('J:done', 10_000);

  // ---------------------------------------------------------------- colony: client builds, removes and deposits
  step = 'colony';
  {
    const cm = new ColonyManager();
    const offNet = cm.attachNet();
    if (role === 'host') {
      const c = cm.found('planet.kessrel');
      c.deposit({ 'mat.alloy': 60, 'mat.fiber': 40, 'mat.crystal': 20 });
      let deposits = 0;
      cm.takeMaterials = (pid): Record<string, number> => {
        if (pid === 'local' || pid === net.selfId) return {};
        deposits++;
        return { 'mat.alloy': 5 };
      };
      let pumping = true;
      void (async () => { while (pumping) { cm.update(0.25); await sleep(50); } })();
      signal('colony-founded');
      await waitFlag('J:colony', 20_000);
      pumping = false;
      check(deposits === 1, 'host took the joiner\'s backpack materials for the colony', `${deposits} deposits, alloy ${c.state.storage['mat.alloy'] ?? 0}`);
    } else {
      await waitFlag('colony-founded', 20_000);
      check(await until(() => !!cm.byPlanet('planet.kessrel'), 5000), 'joiner sees the host\'s colony through its broadcast');
      const c = cm.byPlanet('planet.kessrel');
      if (c) {
        const before = c.state.pieces.length;
        // First free cell the generator fits in.
        let cell: [number, number] | null = null;
        for (let x = 0; x < 16 && !cell; x++) for (let z = 0; z < 16 && !cell; z++) if (!c.canPlace('generator', [x, z], 0)) cell = [x, z];
        const ok = cell ? await cm.request(c.id, 'generator', cell, 0) : false;
        check(ok, 'joiner builds a generator through the host', cell ? cell.join(',') : 'no free cell');
        check(await until(() => c.state.pieces.length > before, 4000), 'the same Colony object on the joiner shows the new piece (not frozen)', `${before} → ${c.state.pieces.length}`);
        const gen = c.state.pieces.find((p) => p.kind === 'generator');
        const removed = gen ? await cm.removeRequest(c.id, gen.id) : false;
        check(removed, 'joiner removes a piece through the host');
        check(await until(() => !c.state.pieces.some((p) => p.id === gen?.id), 4000), 'joiner sees the removal');
        const stored = await cm.depositRequest(c.id);
        check(stored['mat.alloy'] === 5, 'joiner stores backpack materials through the host', JSON.stringify(stored));
      }
      signal('J:colony');
    }
    offNet();
    cm.dispose();
  }

  // ---------------------------------------------------------------- cross-folder events (FIX cards from the event audit)
  step = 'events';
  if (role === 'host') {
    try {
      defs.register('chain', { id: 'chain.e2e.events', planet: 'planet.thessa', name: 'Events', reward: 'loot.chain.thessa', stages: [
        { id: 'e2e.puzzle', type: 'puzzle', title: 'Solve a co-op puzzle', targets: [{ id: 'puzzle.any', count: 1 }], reveal: '', checkpoint: false },
        { id: 'e2e.npc', type: 'npcQuest', title: 'Help a villager', targets: [{ id: 'npcQuest.any', count: 1 }], reveal: '', checkpoint: false },
      ] });
      const ev = new ObjectiveRunner({ chain: 'chain.e2e.events', crew, save: false });
      ev.start();
      bus.emit('puzzles:solved', { id: 'e2e.pz', type: 'splitDoor', solo: false, reward: { lootRolls: 1, materials: 0 } } as never);
      check(ev.stageIndex === 1, 'puzzles:solved (W7) completes a puzzle stage', `stage ${ev.stageIndex}`);
      bus.emit('npcs:questDone', { id: 'e2e.q', type: 'escort', village: 'v', people: 'veyari' } as never);
      check(ev.isDone, 'npcs:questDone (W9) completes a help-NPC stage', `stage ${ev.stageIndex}`);
      ev.dispose();
    } catch (err) { fail('objective events', err); }
    try {
      const colonies = new ColonyManager();
      const c = colonies.found('planet.thessa');
      colonies.setCrewPlanet('planet.obrun');
      const warned: string[] = [];
      const off = bus.on('building:raidWarning', (w) => { if (w.colony === c.id) warned.push(w.source); });
      bus.emit('space:tailEscaped', { zone: 'pirate', at: Date.now() });
      for (let t = 0; t < 130 && !warned.length; t += 0.5) colonies.update(0.5);
      off();
      check(warned[0] === 'pirates', 'an escaped space tail leads to a pirate raid on the colony', warned.join(', ') || 'no raid warning within 130 s');
      colonies.dispose();
    } catch (err) { fail('tail raid', err); }
  }

  // ---------------------------------------------------------------- game plugins (src/game/plugins/ambient.ts and space.ts)
  step = 'plugins';
  try {
    const cam = new THREE.PerspectiveCamera();
    const fakeSurface = { combat: { isDead: () => false, targets: { get: () => undefined } }, players: () => [], cam: { camera: cam } };
    const ctx = { scene: root, net, planetId: 'planet.thessa', session: { stations, state: { phase: 'orbit' } }, surface: fakeSurface } as unknown as GamePluginContext;
    const amb = installAmbientPlugin(ctx);
    // The scene's own handler says 'avoided'; the session plugin must route trips to the director.
    starmap.handlers = { ...starmap.handlers, encounter: async () => 'avoided' };
    const sp = installSpacePlugin(ctx as unknown as GameSessionContext);
    check(!!spaceDirector(), 'space session plugin makes a director at game start');
    const spLoop = setInterval(() => { sp.update?.(1 / 60); sp.frame?.(1, 1 / 60); }, 1000 / 60);
    signal(`${me}:plugins`);
    await waitFlag(role === 'host' ? 'J:plugins' : 'H:plugins');
    const startedBefore = seen.encounterStarted.length;
    if (role === 'host') {
      for (let i = 0; i < 60; i++) { amb.update?.(1 / 30); amb.frame?.(1, 1 / 30); await sleep(33); }
      const d = spaceDirector()!;
      const gun = setInterval(() => { for (const a of d.actors.values()) if (a.spec.hostile && a.age > 2) a.damage(999); }, 500);
      const out = await Promise.race([starmap.handlers.encounter('pirates', { zone: 'pirate' } as never, {} as never), sleep(60_000).then(() => 'timeout')]);
      clearInterval(gun);
      check(out === 'won', 'star map encounter runs through the space plugin', out);
      signal('plugin-encounter');
    } else {
      await waitFlag('plugin-encounter', 90_000);
      await sleep(300);
      check(ambientSeen.time > 0 && ambientSeen.weather > 0, 'joiner gets ambient time and weather from the host', `time ${ambientSeen.time}, weather ${ambientSeen.weather}`);
      check(seen.encounterStarted.length > startedBefore, 'joiner saw the plugin encounter', seen.encounterStarted.join(', '));
    }
    amb.dispose?.();
    clearInterval(spLoop);
    sp.dispose?.();
  } catch (err) { fail('game plugins', err); }
  running = false;
  finish();
}

function finish(): void {
  step = 'end';
  post({ op: 'done', who: me });
}

void main().catch((err) => { fail('test crashed', err); finish(); });
