/**
 * Headless check of the enemy AI against 2 players, runnable in Node:
 *   npx vite build --ssr src/enemies/test/sim.ts --outDir /tmp/enemies-sim --emptyOutDir && node /tmp/enemies-sim/sim.js
 * Not imported by the game.
 */
import * as THREE from 'three';
import { HealthComponent } from '../../core/Health';
import { bus } from '../../core/EventBus';
import { EnemyManager } from '../EnemyManager';
import type { EnemyTarget } from '../types';
import { hpScale } from '../scaling';

interface SimPlayer extends EnemyTarget {
  downed: boolean;
  downedFor: number;
  shootCd: number;
  damageTaken: Record<string, number>;
}

function makePlayer(id: string, x: number, z: number): SimPlayer {
  const p: SimPlayer = {
    id,
    kind: 'player',
    position: new THREE.Vector3(x, 0, z),
    health: new HealthComponent(id, 100),
    radius: 0.4,
    downed: false,
    downedFor: 0,
    shootCd: 0,
    damageTaken: {},
    isDowned: () => p.downed,
  };
  p.health.events.on('died', () => { p.downed = true; p.downedFor = 0; });
  return p;
}

const results: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail: string) => results.push({ name, ok, detail });

function world(seed: number, withRocks = true): EnemyManager {
  const m = new EnemyManager({ loadModels: false, seed });
  if (withRocks) {
    const rocks = new THREE.Group();
    for (const [x, z] of [[10, 0], [0, 12], [-9, 0], [6, 8]] as const) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(2.5, 3, 2.5));
      r.position.set(x, 1.5, z);
      rocks.add(r);
    }
    rocks.updateMatrixWorld(true);
    m.nav.obstacles.push(rocks);
  }
  return m;
}

function run(m: EnemyManager, players: SimPlayer[], seconds: number, shoot = true, onTick?: (t: number) => void, range = 16): void {
  const dt = 1 / 60;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    for (const p of players) {
      if (p.downed) {
        p.downedFor += dt;
        if (p.downedFor > 8) { p.downed = false; p.health.revive(100); }
        continue;
      }
      p.shootCd -= dt;
      if (shoot && p.shootCd <= 0) {
        let best: string | null = null;
        let bd = range;
        for (const e of m.all()) {
          if (e.isDead) continue;
          const d = e.position.distanceTo(p.position);
          if (d < bd) { bd = d; best = e.id; }
        }
        if (best) m.damage(best, 6, p.id);
        p.shootCd = 0.4;
      }
    }
    m.update(dt);
    m.frame(1, dt);
    onTick?.(i * dt);
  }
}

// Track damage per family via the bus.
const dmgByDef: Record<string, number> = {};
const attacksByDef: Record<string, number> = {};
const kills: string[] = [];
bus.on('enemies:attack', (a) => {
  attacksByDef[a.defId] = (attacksByDef[a.defId] ?? 0) + 1;
  dmgByDef[a.defId] = (dmgByDef[a.defId] ?? 0) + a.damage;
});
bus.on('enemies:enemyKilled', (k) => kills.push(k.defId));

// 1. Each family fights 2 players.
for (const [name, comp, at, count] of [
  ['veyari riders + tamed beasts', ['veyari_beast_rider', 'veyari_tamed_beast', 'veyari_tamed_beast'], new THREE.Vector3(22, 0, 2), 3],
  ['pirate gunners', ['pirate_gunner'], new THREE.Vector3(2, 0, 28), 3],
  ['predator wildlife', ['wildlife_stalker'], new THREE.Vector3(-20, 0, 3), 1],
] as const) {
  const m = world(7);
  const players = [makePlayer('p1', 0, 0), makePlayer('p2', 3, 0)];
  for (const p of players) m.registerTarget(p);
  m.setPlayerCount(2);
  for (const k of Object.keys(dmgByDef)) delete dmgByDef[k];
  kills.length = 0;
  const squad = m.spawnGroup(comp, at, count);
  const states = new Set<string>();
  run(m, players, 45, true, () => { for (const e of squad) states.add(e.state); });
  const dealt = comp.reduce((s, d) => s + (dmgByDef[d] ?? 0), 0);
  check(`${name}: hurt the players`, dealt > 0, `${squad.length} spawned, ${dealt} damage dealt, states seen: ${[...states].join(',')}`);
  check(`${name}: players killed them`, kills.length === squad.length, `${kills.length}/${squad.length} killed, enemyKilled events fired`);
}

// 2. Passive wildlife flees and never attacks.
{
  const m = world(3, false);
  const players = [makePlayer('p1', 0, 0), makePlayer('p2', 3, 0)];
  for (const p of players) m.registerTarget(p);
  const herd = m.spawnGroup('wildlife_grazer', new THREE.Vector3(5, 0, 4), 3);
  const startD = herd.map((e) => e.position.distanceTo(players[0].position));
  let fled = false;
  run(m, players, 6, false, () => { if (herd.some((e) => e.state === 'flee')) fled = true; });
  const endD = herd.map((e) => e.position.distanceTo(players[0].position));
  const away = endD.every((d, i) => d > startD[i]);
  check('passive wildlife: flees from players, never attacks', fled && away && !(attacksByDef['wildlife_grazer'] > 0),
    `fled=${fled}, distances ${startD.map((d) => d.toFixed(1)).join('/')} -> ${endD.map((d) => d.toFixed(1)).join('/')}`);
}

// 3. Focus downed players.
{
  const m = world(11, false);
  const p1 = makePlayer('p1', 0, 0);
  const p2 = makePlayer('p2', 6, 0);
  m.registerTarget(p1);
  m.registerTarget(p2);
  p2.health.takeDamage(1000, 'test'); // p2 is downed
  const squad = m.spawnGroup(['veyari_tamed_beast'], new THREE.Vector3(3, 0, 18), 4);
  run(m, [p1, p2], 3, false);
  const onP2 = squad.filter((e) => e.target?.id === 'p2').length;
  check('group tactics: focus the downed player', onP2 > squad.length / 2, `${onP2}/${squad.length} targeting the downed player`);

  // Surround: attackers on p1 spread around it.
  p2.downed = false;
  m.unregisterTarget('p2');
  run(m, [p1], 6, false);
  const angles = squad.filter((e) => !e.isDead).map((e) => Math.atan2(e.position.x - p1.position.x, e.position.z - p1.position.z)).sort((a, b) => a - b);
  let maxGap = 0;
  for (let i = 0; i < angles.length; i++) {
    const next = i + 1 < angles.length ? angles[i + 1] : angles[0] + Math.PI * 2;
    maxGap = Math.max(maxGap, next - angles[i]);
  }
  check('group tactics: surround', angles.length >= 3 && maxGap < Math.PI * 1.2, `largest gap around the player ${(maxGap * 57.3).toFixed(0)} deg with ${angles.length} attackers`);
}

// 4. Retreat when hurt.
{
  const m = world(5, false);
  const p1 = makePlayer('p1', 0, 0);
  m.registerTarget(p1);
  const e = m.spawn('pirate_gunner', new THREE.Vector3(0, 0, 14));
  run(m, [p1], 2, false);
  m.damage(e.id, e.health.maxHp * 0.8, 'p1');
  const stateAfter = e.state;
  check('retreat when hurt', stateAfter === 'flee', `state after heavy damage: ${stateAfter}`);
}

// 5. Player-count scaling.
{
  const m = world(1, false);
  m.setPlayerCount(1);
  const a = m.spawnGroup('pirate_gunner', new THREE.Vector3(50, 0, 50), 4);
  const soloHp = a[0].health.maxHp;
  m.setPlayerCount(6);
  const b = m.spawnGroup('pirate_gunner', new THREE.Vector3(-50, 0, -50), 4);
  check('scaling with player count', b.length > a.length && b[0].health.maxHp > soloHp * 2 && a[0].health.maxHp === b[0].health.maxHp,
    `1 player: ${a.length} gunners at ${soloHp} hp (rescaled to ${m.get(a[0].id)?.health.maxHp} at 6); 6 players: ${b.length} at ${b[0].health.maxHp} hp (x${hpScale(6)})`);
}

// 6. Host -> client sync at 20 Hz through JSON.
{
  const host = world(9);
  const client = new EnemyManager({ loadModels: false, emitEvents: false });
  client.setAuthority(false);
  const players = [makePlayer('p1', 0, 0), makePlayer('p2', 3, 0)];
  for (const p of players) { host.registerTarget(p); client.registerTarget(p); }
  host.setPlayerCount(2);
  host.spawnGroup(['veyari_beast_rider', 'veyari_tamed_beast'], new THREE.Vector3(20, 0, 0), 2);
  host.spawnGroup('pirate_gunner', new THREE.Vector3(0, 0, 24), 2);
  let maxDrift = 0;
  let mismatch = 0;
  let bytes = 0;
  run(host, players, 30, true, (t) => {
    const frame = Math.round(t * 60);
    if (frame % 3 === 0) {
      const json = JSON.stringify(host.getState());
      bytes = Math.max(bytes, json.length);
      client.setState(JSON.parse(json));
    }
    client.frame(1, 1 / 60);
    if (frame % 3 === 2) {
      for (const e of host.all()) {
        const c = client.get(e.id);
        if (!c) { mismatch++; continue; }
        if (!e.isDead) maxDrift = Math.max(maxDrift, c.position.distanceTo(e.position));
        if (c.state !== e.state) mismatch++;
      }
    }
  });
  check('networked sync to a second client', maxDrift < 1.5 && client.all().length === host.all().length,
    `max drift ${maxDrift.toFixed(2)} m, ${mismatch} brief state mismatches, host ${host.all().length} / client ${client.all().length} enemies left, largest snapshot ${bytes} bytes`);
}

// 7. Defs from the src/data registry spawn and fight with mapped behaviors.
{
  const m = world(13, false);
  const players = [makePlayer('p1', 0, 0), makePlayer('p2', 3, 0)];
  for (const p of players) m.registerTarget(p);
  const ids = ['enemy.pirate.scrapper', 'enemy.veyari.thornbeast', 'enemy.goon.skitter', 'enemy.goon.brute'];
  const spawned = ids.map((id, i) => m.spawn(id, new THREE.Vector3(Math.sin(i * 1.6) * 15, 0, Math.cos(i * 1.6) * 15)));
  for (const k of Object.keys(dmgByDef)) delete dmgByDef[k];
  run(m, players, 20, false);
  const hitters = ids.filter((id) => (dmgByDef[id] ?? 0) > 0);
  check('src/data enemy defs work through the same AI', hitters.length === ids.length,
    `${spawned.map((e) => `${e.def.id}=${e.tuning.behavior}`).join(', ')}; dealt damage: ${hitters.length}/${ids.length}`);
}

let failed = 0;
for (const r of results) {
  if (!r.ok) failed++;
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name} — ${r.detail}`);
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
if (failed) (globalThis as { process?: { exitCode: number } }).process!.exitCode = 1;
