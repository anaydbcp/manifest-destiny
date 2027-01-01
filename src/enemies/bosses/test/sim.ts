/**
 * Headless check: 2 players beat each boss, plus the fail paths (twin revive, pylon recharge, wipe reset).
 *   npx vite build --ssr src/enemies/bosses/test/sim.ts --outDir node_modules/.cache/bosses-sim --emptyOutDir && node node_modules/.cache/bosses-sim/sim.js
 * Not imported by the game.
 */
import * as THREE from 'three';
import { HealthComponent } from '../../../core/Health';
import { bus } from '../../../core/EventBus';
import { EnemyManager } from '../../EnemyManager';
import type { Enemy } from '../../Enemy';
import type { EnemyTarget } from '../../types';
import '../defs';
import { BossDirector } from '../BossDirector';
import { BossFight, bossHpScale, type BossPlayer } from '../BossFight';
import { BeastlordFight } from '../BeastlordFight';
import { KolmTwinsFight } from '../KolmTwinsFight';
import { AurekTitanFight, PYLON_WINDOW } from '../AurekTitanFight';
import { MechWardenFight } from '../MechWardenFight';

interface SimPlayer extends EnemyTarget {
  position: THREE.Vector3;
  interacting: boolean;
}
const mkPlayer = (id: string, x: number, z: number, hp = 20000): SimPlayer => {
  const p: SimPlayer = { id, kind: 'player', position: new THREE.Vector3(x, 0, z), health: new HealthComponent(id, hp), radius: 0.4, interacting: false };
  p.isDowned = () => p.health.isDead;
  return p;
};

const results: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail = '') => results.push({ name, ok, detail });
const log: string[] = [];
const killed: string[] = [];
const rolls: string[] = [];
const activeFlips: boolean[] = [];
const resets: string[] = [];
let healthEvents = 0;
bus.on('bosses:bossKilled', (k) => killed.push(k.id));
bus.on('loot:roll', (r) => rolls.push(r.table));
bus.on('bosses:fightActive', (a) => activeFlips.push(a.active));
bus.on('bosses:fightReset', (r) => resets.push(`${r.bossId}:${r.reason}`));
bus.on('bosses:health', () => healthEvents++);
bus.on('bosses:message', (m) => log.push(m.text));
const objKills: string[] = [];
const goonFlags: boolean[] = [];
bus.on('objectives:bossKilled', ({ id }) => objKills.push(id));
bus.on('goons:bossFight', ({ active }) => goonFlags.push(active));

function setup(players: SimPlayer[]) {
  const m = new EnemyManager({ loadModels: false, seed: 5 });
  const d = new BossDirector(m);
  for (const p of players) m.registerTarget(p);
  d.players = (): BossPlayer[] => players.map((p) => ({ id: p.id, position: p.position, down: p.health.isDead, interacting: p.interacting }));
  return { m, d };
}

/** Run until `until` or `seconds`; `act` is each player's per-shot choice (every 0.2 s). */
function run(m: EnemyManager, seconds: number, act: (t: number) => void, until: () => boolean): number {
  const dt = 1 / 60;
  let shot = 0;
  for (let i = 0; i < seconds * 60; i++) {
    shot -= dt;
    if (shot <= 0) { act(i * dt); shot = 0.2; }
    m.update(dt);
    m.frame(1, dt);
    if (until()) return i * dt;
  }
  return -1;
}
const hit = (e: Enemy | undefined, n: number, by: string) => (e && !e.isDead ? e.health.takeDamage(n, by) : 0);
const partOf = (f: BossFight, role: string) => f.parts.get(role);

// 1. Veyari Beastlord: whoever it faces can't hurt the weak spot; the other one can.
{
  const a = mkPlayer('p1', 0, 0);
  const b = mkPlayer('p2', 9, 2);
  const { m, d } = setup([a, b]);
  const f = d.add(new BeastlordFight('beast', new THREE.Vector3(0, 0, -8), 24));
  run(m, 0.2, () => undefined, () => false);
  check('beastlord: arena trigger starts the fight', f.status === 'active');
  const body = partOf(f, 'body')!;
  check('beastlord: health scales for 2 players', body.health.maxHp === Math.round(1600 * bossHpScale(2)), `maxHp ${body.health.maxHp}`);
  run(m, 3, () => undefined, () => !!body.target);
  const facing = body.target?.id ?? 'p1';
  const other = facing === 'p1' ? 'p2' : 'p1';
  const before = body.health.hp;
  hit(partOf(f, 'weak'), 50, facing);
  const fromFacing = before - body.health.hp;
  hit(partOf(f, 'weak'), 50, other);
  const fromOther = before - fromFacing - body.health.hp;
  hit(body, 50, other);
  const onHide = before - fromFacing - fromOther - body.health.hp;
  check('beastlord: weak spot ignores the player it faces', fromFacing === 0 && fromOther === 150, `facing ${fromFacing}, other ${fromOther}`);
  check('beastlord: hide takes 15%', Math.abs(onHide - 7.5) < 0.01, `hide ${onHide}`);
  const t = run(m, 180, () => {
    for (const p of ['p1', 'p2']) {
      if (body.target?.id === p) hit(body, 20, p);
      else hit(partOf(f, 'weak'), 20, p);
    }
  }, () => f.status === 'won');
  check('beastlord: 2 players beat it', t > 0 && killed.includes('boss.thessa.beastlord'), `won at ${t.toFixed(1)} s, phase ${f.phase}`);
  check('beastlord: loot table rolled', rolls.includes('loot.boss.thessa'), rolls.join(','));
}

// 2. Twin Kolm wardens: one alone gets back up; both within 10 s die.
{
  const a = mkPlayer('p1', -4, 0);
  const b = mkPlayer('p2', 4, 0);
  const { m, d } = setup([a, b]);
  const f = d.add(new KolmTwinsFight('twins', new THREE.Vector3(0, 0, -6), 24));
  run(m, 0.2, () => undefined, () => false);
  const dur = partOf(f, 'dur')!;
  const ves = partOf(f, 'ves')!;
  run(m, 60, () => { hit(dur, 60, 'p1'); hit(dur, 60, 'p2'); }, () => f.partBars()[0].downed);
  check('twins: a warden at 0 HP is knocked down, not dead', !dur.isDead && f.partBars()[0].downed, `hp ${dur.health.hp}`);
  hit(dur, 500, 'p1');
  check('twins: a downed warden takes no damage', dur.health.hp === 1);
  run(m, 10.5, () => undefined, () => false);
  check('twins: the downed warden rises after 10 s', !f.partBars()[0].downed && dur.health.hp > dur.health.maxHp * 0.35, `hp ${Math.round(dur.health.hp)}/${dur.health.maxHp}`);
  const t = run(m, 120, () => {
    // Split damage so both drop close together.
    const ra = dur.health.hp / dur.health.maxHp;
    const rb = ves.health.hp / ves.health.maxHp;
    hit(ra >= rb ? dur : ves, 45, 'p1');
    hit(rb > ra ? ves : dur, 45, 'p2');
  }, () => f.status === 'won');
  check('twins: 2 players beat them together', t > 0 && dur.isDead && ves.isDead && killed.includes('boss.obrun.kolm-twins'), `won at ${t.toFixed(1)} s`);
  check('twins: loot falls back to an existing table', rolls.includes('loot.vault'), rolls.join(','));
}

// 3. Aurek Titan: three phases, pylons together, climb on and pull the core.
{
  const a = mkPlayer('p1', -6, 4);
  const b = mkPlayer('p2', 6, 4);
  const { m, d } = setup([a, b]);
  const f = d.add(new AurekTitanFight('titan', new THREE.Vector3(0, 0, -6), 28));
  run(m, 0.2, () => undefined, () => false);
  const titan = partOf(f, 'titan')!;
  run(m, 60, () => { hit(titan, 60, 'p1'); hit(titan, 60, 'p2'); }, () => f.phase === 2);
  check('titan: phase 2 at 66%', f.phase === 2 && f.invulnerable, `hp ${Math.round(titan.health.hp)}/${titan.health.maxHp}`);
  const hpShielded = titan.health.hp;
  hit(titan, 400, 'p1');
  check('titan: shielded in phase 2', titan.health.hp === hpShielded);
  const pylons = [0, 1, 2].map((i) => partOf(f, `pylon${i}`)!);
  hit(pylons[0], 5000, 'p1');
  run(m, PYLON_WINDOW + 1, () => undefined, () => false);
  check('titan: a lone broken pylon recharges', f.phase === 2 && pylons[0].health.hp === pylons[0].health.maxHp, `pylon hp ${pylons[0].health.hp}`);
  for (const p of pylons) hit(p, p.health.maxHp - 5, 'p2');
  run(m, 0.5, () => undefined, () => false);
  for (const p of pylons) hit(p, 100, 'p1');
  run(m, 0.2, () => undefined, () => false);
  check('titan: pylons broken together drop the shield (phase 3)', f.phase === 3 && !f.invulnerable && pylons.every((p) => p.isDead));
  run(m, 90, () => { hit(titan, 60, 'p1'); hit(titan, 60, 'p2'); }, () => f.invulnerable);
  check('titan: kneels at 0 HP instead of dying', !titan.isDead && f.invulnerable && titan.health.hp === 1);
  a.position.set(titan.position.x + 2, 0, titan.position.z);
  a.interacting = true;
  const t = run(m, 10, () => undefined, () => f.status === 'won');
  check('titan: one player climbs on and pulls the core', t > 0 && titan.isDead && killed.includes('boss.kessrel.aurek-titan'), `pulled in ${t.toFixed(1)} s`);
}

// 4. Mech mini-boss.
{
  const a = mkPlayer('p1', 0, 0);
  const b = mkPlayer('p2', 4, 0);
  const { m, d } = setup([a, b]);
  const f = d.add(new MechWardenFight('mech', new THREE.Vector3(0, 0, -6), 18));
  run(m, 0.2, () => undefined, () => false);
  const t = run(m, 60, () => { hit(partOf(f, 'mech'), 30, 'p1'); hit(partOf(f, 'mech'), 30, 'p2'); }, () => f.status === 'won');
  check('mech warden: mini-boss beaten, guards called', t > 0 && f.phase === 2 && killed.includes('boss.aurek.mech-warden'));
}

// 5. Crew wipe resets the fight.
{
  const a = mkPlayer('p1', 0, 0);
  const b = mkPlayer('p2', 4, 0);
  const { m, d } = setup([a, b]);
  const f = d.add(new BeastlordFight('beast2', new THREE.Vector3(0, 0, -8), 24));
  run(m, 0.2, () => undefined, () => false);
  a.health.takeDamage(1e9, 'test');
  b.health.takeDamage(1e9, 'test');
  run(m, 3, () => undefined, () => false);
  check('wipe: fight resets and parts are removed', f.status === 'cooldown' && resets.includes('boss.thessa.beastlord:wiped') && [...m.all()].every((e) => e.isDead));
}

check('events: fightActive toggled on and off', activeFlips.includes(true) && activeFlips[activeFlips.length - 1] === false, activeFlips.join(','));
check('events: objectives:bossKilled for every boss', ['boss.thessa.beastlord', 'boss.obrun.kolm-twins', 'boss.kessrel.aurek-titan', 'boss.aurek.mech-warden'].every((id) => objKills.includes(id)), objKills.join(','));
check('events: goons:bossFight on and off', goonFlags.includes(true) && goonFlags[goonFlags.length - 1] === false, goonFlags.join(','));
check('events: HUD health events emitted', healthEvents > 20, `${healthEvents}`);

for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
console.log(`\nmessages: ${[...new Set(log)].slice(0, 12).join(' | ')}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
