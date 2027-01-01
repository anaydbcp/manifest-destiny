/**
 * Headless check of the objective runner (offline host, 2 crew), runnable in Node:
 *   npx vite build --ssr src/objectives/test/sim.ts --outDir node_modules/.cache/objectives-sim --emptyOutDir && node node_modules/.cache/objectives-sim/sim.js
 * Not imported by the game.
 */
import { bus } from '../../core/EventBus';
import { enemies } from '../../enemies';
import type { ObjectiveStageView } from '../../ui/events';
import { ObjectiveRunner } from '../ObjectiveRunner';
import { defs } from '../../data';

const ok = (c: boolean, msg: string) => { console.log(`${c ? 'PASS' : 'FAIL'} ${msg}`); if (!c) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1; };
const seen: Array<ObjectiveStageView | null> = [];
let conquered = 0;
bus.on('ui:objectiveChain', (c) => seen.push(c.current));
bus.on('objectives:planetConquered', () => conquered++);

const crew = [{ id: 'pl:a', position: { x: 0, y: 0, z: 0 } }, { id: 'pl:b', position: { x: 1, y: 0, z: 0 } }];
const r = new ObjectiveRunner({ crew: () => crew, save: false, zones: { 'zone.thessa.uplink': { x: 0, y: 0, z: 0, radius: 5 } } });
r.linkUi();
r.start();
const last = () => seen[seen.length - 1];
ok(last()?.id === 'thessa.m1.drone' && seen.every((s) => s?.id === 'thessa.m1.drone'), 'panel knows only stage 1 at start');
bus.emit('objectives:collected', { itemId: 'item.drone-part' });
bus.emit('objectives:puzzleSolved', { id: 'puzzle.thessa.gate' });
ok(r.stageIndex === 0, 'an event for a later stage does nothing');
bus.emit('objectives:collected', { itemId: 'item.drone-part' });
const saved = JSON.parse(JSON.stringify(r.getState()));
bus.emit('objectives:collected', { itemId: 'item.drone-part' });
ok(last()?.id === 'thessa.m1.gate', 'three drone parts reveal stage 2');
bus.emit('objectives:puzzleSolved', { id: 'puzzle.thessa.gate' });
ok(last()?.id === 'thessa.m1.uplink', 'gate puzzle reveals stage 3');

// Save and load.
const r2 = new ObjectiveRunner({ crew: () => crew, save: false });
r2.setState(saved);
ok(r2.stageIndex === 0 && r2.getState().progress['item.drone-part'] === 2, 'progress survives save and load (2 of 3 parts)');
r2.dispose();

// Checkpoint reset on crew wipe: stage 3 keeps its checkpoint (stage 2 had checkpoint: true).
for (let i = 0; i < 60 * 20; i++) r.update(1 / 60);
bus.emit('combat:crewWiped', { at: 0 });
ok(r.stageIndex === 2 && (r.getState().progress['zone.thessa.uplink'] ?? 0) === 0, 'crew wipe resets the defend timer to the checkpoint');
ok(enemies.all().length > 0, 'defend stage sends waves');
for (let i = 0; i < 60 * 46; i++) r.update(1 / 60);
ok(last()?.id === 'thessa.m1.boss', 'holding the zone for 45 s reveals the boss stage');
ok(enemies.all().some((e) => e.def.id === 'boss.thessa.rootmother'), 'boss stage spawns the Rootmother');
const boss = enemies.all().find((e) => e.def.id === 'boss.thessa.rootmother')!;
enemies.damage(boss.id, 1e7, 'test');
ok(r.isDone && conquered === 1 && last() === null, 'killing the boss conquers the planet');

// Real W7 / W9 events count toward puzzle and help-NPC stages (once each).
{
  defs.register('chain', { id: 'chain.test.events', planet: 'planet.thessa', name: 'Events', reward: 'loot.chain.thessa', stages: [
    { id: 'ev.puzzle', type: 'puzzle', title: 'Solve two puzzles', targets: [{ id: 'puzzle.any', count: 2 }], reveal: '', checkpoint: false },
    { id: 'ev.npc', type: 'npcQuest', title: 'Escort someone', targets: [{ id: 'npcQuest.escort', count: 1 }], reveal: '', checkpoint: false },
  ] });
  const t = new ObjectiveRunner({ crew: () => crew, save: false, chain: 'chain.test.events' });
  r.dispose();
  t.start();
  bus.emit('puzzles:solved', { id: 'pz1', type: 'splitDoor', solo: false, reward: { lootRolls: 1, materials: 0 } } as never);
  bus.emit('objectives:puzzleSolved', { id: 'pz1' });
  ok(t.stageIndex === 0, 'the same puzzle reported twice counts once');
  bus.emit('puzzles:solved', { id: 'pz2', type: 'memory', solo: true, reward: { lootRolls: 1, materials: 0 } } as never);
  ok(t.stageIndex === 1, 'puzzles:solved completes a puzzle stage');
  bus.emit('npcs:questDone', { id: 'q7', type: 'rescue', village: 'v1', people: 'veyari' } as never);
  ok(t.stageIndex === 1, 'a rescue quest does not count for an escort target');
  bus.emit('npcs:questDone', { id: 'q8', type: 'escort', village: 'v1', people: 'veyari' } as never);
  ok(t.isDone, 'npcs:questDone completes a help-NPC stage');
}
