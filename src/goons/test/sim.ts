/**
 * Headless check of the goon director (offline host, 2 crew members), runnable in Node:
 *   npx vite build --ssr src/goons/test/sim.ts --outDir node_modules/.cache/goons-sim --emptyOutDir && node node_modules/.cache/goons-sim/sim.js
 * Not imported by the game.
 */
import { bus } from '../../core/EventBus';
import { enemies } from '../../enemies';
import '../../ui/events';
import { GoonDirector, fastGoonRules } from '../GoonDirector';
import { GOON } from '../defs';

const meter: Array<{ active: boolean; left: number; total: number; wave?: number }> = [];
let cleared = 0;
const ended: Array<{ cleared: boolean; cleanSweep: boolean }> = [];
bus.on('ui:goonMeter', (m) => meter.push(m));
bus.on('ui:goonCleared', () => cleared++);
bus.on('goons:attackEnded', (e) => ended.push(e));

const crew = [{ id: 'pl:a', position: { x: 0, y: 0, z: 0 } }, { id: 'pl:b', position: { x: 2, y: 0, z: 0 } }];
let seed = 7;
const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const d = new GoonDirector({ rules: fastGoonRules(), crew: () => crew, rng });
d.linkUi();
const step = (s: number) => { for (let t = 0; t < s; t += 1 / 60) { d.update(1 / 60); enemies.update(1 / 60); } };
const killAll = () => { for (const e of [...enemies.all()]) if (!e.isDead) enemies.damage(e.id, 1e6, 'test'); step(0.1); };
const ok = (c: boolean, msg: string) => { console.log(`${c ? 'PASS' : 'FAIL'} ${msg}`); if (!c) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1; };

bus.emit('goons:landed', {});
// 1. Looting during landing grace does nothing; after grace it starts an attack.
bus.emit('goons:pressure', { amount: 8, reason: 'loot' });
step(1);
ok(!d.active, 'no attack during landing grace');
step(5);
ok(d.active, 'loot pressure starts an attack after grace');
step(5.5);
const first = meter[meter.length - 1]!;
ok(first.active && first.total === d.scaledCount(8, 2) && first.left === first.total, `meter shows ${first.left}/${first.total} goons for 2 players`);
const one = [...enemies.all()][0]!;
enemies.damage(one.id, 1e6, 'test');
ok(meter[meter.length - 1]!.left === first.total - 1, 'meter counts down on a kill');
killAll();
step(6);
killAll();
ok(ended.length === 1 && ended[0]!.cleared && cleared === 1, 'two-wave pressure attack clears with CLEARED');

// 2. Cooldown blocks pressure, a trap forces one anyway.
bus.emit('goons:pressure', { amount: 10, reason: 'loot' });
step(1);
ok(!d.active, 'cooldown blocks a pressure attack');
bus.emit('goons:force', { trigger: 'trap' });
ok(d.active, 'always-trigger trap starts an attack during cooldown');
step(5.5);
for (let w = 0; w < 3; w++) { killAll(); step(6); }
ok(ended.length === 2 && ended[1]!.cleared, 'forced attack runs all 3 waves');

// 3. Random chance.
step(10);
let t = 0;
while (!d.active && t < 120) { step(1); t++; }
ok(d.active, `random chance starts an attack (${t}s)`);
d.reset(); enemies.clear();

// 4. Goon Mother ends the wave early.
bus.emit('goons:force', { trigger: 'vault', big: true });
step(5.5);
killAll(); step(6); killAll(); step(6);
const mother = enemies.all().find((e) => e.def.id === GOON.mother);
ok(!!mother, 'Goon Mother spawns on the last wave of a big attack');
const before = enemies.all().filter((e) => !e.isDead).length;
step(7);
ok(enemies.all().filter((e) => !e.isDead).length > before, 'Goon Mother spawns goonlings');
enemies.damage(mother!.id, 1e7, 'test');
step(0.1);
ok(ended.length === 3 && ended[2]!.cleared && enemies.all().every((e) => e.isDead || !String(e.def.faction).includes('goon')), 'killing the Mother ends the wave and the attack');

// 5. Boss fight and crew wipe.
step(10);
bus.emit('goons:bossFight', { active: true });
ok(d.quietLeft() === Infinity, 'no attacks during a boss fight');
bus.emit('goons:bossFight', { active: false });
bus.emit('combat:crewWiped', { at: 0 });
ok(d.quietLeft() >= 4, 'crew wipe starts the quiet time');

// 6. Other folders' triggers (FIX · crash landings, vaults, traps and colonies).
const endNow = () => { d.reset(); enemies.clear(); step(30); };
endNow();
bus.emit('landing:goonPressure', { amount: 100, reason: 'crash', forceAttack: true, at: [0, 0, 0] });
ok(d.active, 'a crash landing forces an attack');
endNow();
bus.emit('dungeons:goonAttack', { reason: 'trap:gas', point: [1, 0, 1] });
ok(d.active, 'an always-trigger trap forces an attack');
endNow();
bus.emit('dungeons:vaultOpened', { dungeonId: 'd', lootTable: 'loot.x', rolls: 1, extra: [], point: [0, 0, 0] });
ok(d.active, 'opening a vault forces an attack');
endNow();
for (let i = 0; i < 20; i++) bus.emit('building:goonPressure', { colony: 'c', amount: 20 });
step(1);
ok(d.active, 'colony building raises pressure into an attack');
endNow();
for (let i = 0; i < 20; i++) bus.emit('dungeons:goonPressure', { amount: 15, reason: 'trap:spikes' });
step(1);
ok(d.active, 'tripped traps raise pressure into an attack');
endNow();
bus.emit('objectives:stageStarted', { chain: 'c', stageId: 's', index: 0, type: 'kill', goonChance: 1 });
step(1);
ok(d.active, 'a stage with goonChance 1 starts an attack when the quiet time allows');
