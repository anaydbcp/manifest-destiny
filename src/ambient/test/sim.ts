/**
 * Headless check of a full Thessa day and night (offline host, 2 crew), runnable in Node:
 *   npx vite build --ssr src/ambient/test/sim.ts --outDir node_modules/.cache/ambient-sim --emptyOutDir && node node_modules/.cache/ambient-sim/sim.js
 * Not imported by the game.
 */
import { bus } from '../../core/EventBus';
import { enemies } from '../../enemies';
import { AmbientSystem } from '../AmbientSystem';
import { NIGHT_GLIDER } from '../profiles';

const ok = (c: boolean, msg: string) => { console.log(`${c ? 'PASS' : 'FAIL'} ${msg}`); if (!c) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1; };
const crew = [{ id: 'pl:a', position: { x: 0, y: 0, z: 0 } }, { id: 'pl:b', position: { x: 3, y: 0, z: 0 } }];
let seed = 11;
const a = new AmbientSystem({ crew: () => crew, save: false, eventEvery: [40, 60], rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647) });
const weathers = new Set<string>();
const events = new Set<string>();
let nightfall = 0, daybreak = 0, meteors = 0, loot = 0, pressure = 0;
bus.on('ambient:weather', ({ kind }) => weathers.add(kind));
bus.on('ambient:worldEvent', ({ kind, phase }) => { if (phase === 'start') events.add(kind); });
bus.on('ambient:nightfall', () => nightfall++);
bus.on('ambient:daybreak', () => daybreak++);
bus.on('ambient:meteorImpact', () => meteors++);
bus.on('loot:roll', () => loot++);
bus.on('goons:pressure', () => pressure++);

a.start();
ok(!a.isNight && enemies.all().some((e) => e.def.id === 'wildlife_grazer'), 'morning: a grazer herd spawns');
ok(enemies.all().some((e) => e.def.id === 'wildlife_stalker'), 'morning: a predator stalks the herd');
let sawNightCreature = false;
const dt = 1 / 10;
for (let s = 0; s < a.profile.dayLength * 1.05; s += dt) {
  a.update(dt);
  enemies.update(dt);
  if (a.isNight && enemies.all().some((e) => e.def.id === NIGHT_GLIDER && !e.isDead)) sawNightCreature = true;
}
ok(a.day === 2, `a full day passes (now day ${a.day}, ${a.clock()})`);
ok(nightfall === 1 && daybreak === 1, 'nightfall and daybreak fire once each');
ok(sawNightCreature, 'night-only creatures appear at night');
ok(!enemies.all().some((e) => e.def.id === NIGHT_GLIDER && !e.isDead), 'night creatures are gone by day');
ok(weathers.size >= 2, `weather changes over the day: ${[...weathers].join(', ')}`);
ok(events.size >= 2, `world events happen: ${[...events].join(', ')}`);
a.startEvent('meteorShower');
for (let s = 0; s < 20; s += dt) a.update(dt);
ok(meteors >= 8 && pressure >= 8 && loot >= 8, `meteor shower: ${meteors} impacts leave loot and feed goon pressure`);
a.setWeather('swampFog');
ok(a.zones.length === 3, 'swamp fog puts down 3 toxic hazard zones');
