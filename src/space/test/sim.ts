/**
 * Headless check of every space encounter against the real ship and stations (offline host):
 *   npx vite build --ssr src/space/test/sim.ts --outDir node_modules/.cache/space-sim --emptyOutDir && node node_modules/.cache/space-sim/sim.js
 * Not imported by the game.
 */
import * as THREE from 'three';
import { bus } from '../../core/EventBus';
import { ShipEntity } from '../../ship/ShipEntity';
import { StationSystem } from '../../ship/stations/StationSystem';
import { SpaceDirector } from '../SpaceDirector';
import type { SpaceEncounterKind, SpaceOutcome } from '../events';

const ok = (c: boolean, msg: string) => { console.log(`${c ? 'PASS' : 'FAIL'} ${msg}`); if (!c) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1; };
const scene = new THREE.Scene();
const ship = new ShipEntity('crew-ship', scene);
const sys = new StationSystem(ship);
let seed = 3;
const d = new SpaceDirector(sys, { loadModels: false, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647) });
const step = (s: number) => { for (let t = 0; t < s; t += 1 / 30) { sys.update(1 / 30); d.update(1 / 30); } };
const killHostiles = () => { for (const a of d.actors.values()) if (a.spec.hostile) a.damage(1e6); };
const runFor = async (kind: SpaceEncounterKind, act: () => void, secs = 30): Promise<SpaceOutcome | 'running'> => {
  let out: SpaceOutcome | 'running' = 'running';
  void d.run(kind, 'pirate').then((o) => { out = o; });
  for (let i = 0; i < secs * 30 && out === 'running'; i++) { act(); step(1 / 30); await Promise.resolve(); }
  return out;
};
let started = 0, ended = 0;
bus.on('space:encounterStarted', () => started++);
bus.on('space:encounterEnded', () => ended++);

async function main(): Promise<void> {
  const hull0 = ship.sim.stats.hull + ship.sim.stats.shields;
  let targets = 0;
  let o = await runFor('ambush', () => { targets = Math.max(targets, sys.targets.size); if (d.actors.size && [...d.actors.values()].every((a) => a.age > 8)) killHostiles(); });
  ok(o === 'won' && targets >= 5, `ambush: ${targets} enemy ships joined turret targets, won when all died`);
  ok(ship.sim.stats.hull + ship.sim.stats.shields < hull0, 'ambush ships damaged the real ship');

  o = await runFor('tail', () => undefined, 70);
  ok(o === 'avoided', 'tail left alone breaks off (colony raid event)');
  o = await runFor('tail', () => killHostiles());
  ok(o === 'won', 'tail shot down = won');

  const place = (type: string) => { const a = [...d.actors.values()].find((x) => x.type === type); if (a) { ship.sim.pos.copy(a.pos).add(new THREE.Vector3(0, 0, 20)); ship.sim.vel.set(0, 0, 0); } };
  o = await runFor('distress', () => { place('wreck'); killHostiles(); }, 40);
  ok(o === 'won', `distress (real or trap) resolves: ${o}`);

  ship.sim.power.engines = 1.6;
  o = await runFor('derelict', () => place('derelict'), 20);
  ok(o === 'won', 'derelict: dock + engineer power boards it');
  ship.sim.power.engines = 1;

  o = await runFor('asteroidStorm', () => undefined, 60);
  ok(o === 'won', 'asteroid storm survived');
  o = await runFor('trader', () => undefined, 20);
  ok(o === 'won', 'Authority trader refuels and leaves');

  let sawPod = false;
  o = await runFor('goonNest', () => {
    const nest = [...d.actors.values()].find((a) => a.type === 'nest');
    if ([...d.actors.values()].some((a) => a.type === 'pod')) sawPod = true;
    if (nest && nest.age > 10) nest.damage(1e6);
  }, 30);
  ok(sawPod && o === 'won', 'goon nest launches pods; destroying the nest wins');

  o = await runFor('rival', () => undefined, 2);
  ok(o === 'avoided', 'rival slot is empty until the PvP card fills it');
  d.setRivalHandler(async () => 'won');
  o = await runFor('rival', () => undefined, 2);
  ok(o === 'won', 'rival slot runs the registered handler');

  ok(started === 10 && ended === 10, `start and end events for each (${started}/${ended})`);
  ok(d.pick('goonSwarm', 'nebula') === 'goonNest' && d.pick('asteroids', 'asteroid') === 'asteroidStorm', 'star map kinds map onto encounters');
}
void main();
