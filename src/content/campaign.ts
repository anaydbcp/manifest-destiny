import * as THREE from 'three';
import { bus } from '../core';
import { net } from '../net';
import { spawnEnemy, type Vec3Like } from '../enemies';
import { ObjectivePlaceholders, type ObjectiveRunner, type ObjectiveZone } from '../objectives';
import type { PuzzleManager, PuzzleType } from '../puzzles';
import { createBossFight, type BossDirector, type BossKind } from '../enemies/bosses';
import type { PlanetSlot } from '../planets/types';
import { FINALE_CHAINS } from './chains';

/** What Campaign needs from a planets/ `Planet` (a real Planet fits). */
export interface PlanetLike {
  readonly def: { id: string };
  slots(kind?: PlanetSlot['kind']): PlanetSlot[];
  heightAt(x: number, z: number): number;
}

export const PLANET_CHAIN: Record<string, string> = {
  'planet.thessa': 'chain.thessa', 'planet.obrun': 'chain.obrun', 'planet.kessrel': 'chain.kessrel',
};

/** Puzzle stage targets and the puzzles/ type that fills them (placed on the planet's puzzle slots). */
export const STAGE_PUZZLES: Record<string, { type: PuzzleType; tag?: string }> = {
  'puzzle.thessa.splitdoor': { type: 'splitDoor' },
  'puzzle.obrun.lightbeam': { type: 'lightBeam' },
  'puzzle.kessrel.power': { type: 'powerRouting', tag: 'kessrel' },
};

/** Reach targets and the POI tag they sit on (first POI with that tag, else any POI). */
export const REACH_POI: Record<string, string> = { 'poi.obrun.wreck': 'wreck', 'poi.kessrel.factory': 'relay' };
export const REACH_RADIUS = 10;

/** Plain enemies a stage spawns when it starts (at the target's zone). */
export const STAGE_SPAWNS: Record<string, string[]> = {
  'thessa.3': ['boss.thessa.ruinwarden'],
};
/** Boss fights (src/enemies/bosses/) a stage adds at the planet's boss arena. Their wins credit the stage. */
export const STAGE_BOSSES: Record<string, Array<{ kind: BossKind; offset: number }>> = {
  'thessa.4': [{ kind: 'beastlord', offset: 0 }],
  'obrun.4': [{ kind: 'kolm-twins', offset: 0 }],
  'kessrel.3': [{ kind: 'mech-warden', offset: -30 }, { kind: 'mech-warden', offset: 30 }],
  'kessrel.4': [{ kind: 'aurek-titan', offset: 0 }],
};

export interface CampaignOptions {
  runner: ObjectiveRunner;
  planet: PlanetLike;
  /** Living crew positions (the same list ObjectiveRunner uses). */
  crew: () => Array<{ id: string; position: Vec3Like }>;
  /** When given, the planet's puzzle stages are placed in it. */
  puzzles?: PuzzleManager;
  /** When given, boss stages add their fights to it (the scene links it to net and combat). */
  bosses?: BossDirector;
  /** Story director (or anything with the ending state), for the final choice. */
  story?: { state: { ending: 'authority' | 'defiance' | null } };
}

/**
 * Wires the content chains into a running planet: objective zones from planet slots, puzzles
 * on puzzle slots, reach checks for POIs, stage spawns and boss fights, the final choice
 * and the finale chain. Make one per planet visit on every machine; the host does the work.
 */
export class Campaign {
  private offs: Array<() => void> = [];
  private reachT = 0;
  /** Stand-in pickups for collect stages (Thessa's drone parts). Add `root` to the scene. */
  readonly placeholders: ObjectivePlaceholders;

  constructor(private opts: CampaignOptions) {
    const { runner } = opts;
    runner.zones = { ...runner.zones, ...Campaign.zonesFor(opts.planet) };
    if (opts.puzzles) this.placePuzzles(opts.puzzles);
    const pois = opts.planet.slots('poi');
    const at = (i: number) => { const s = pois[i % Math.max(1, pois.length)]; return s ? { x: s.x + 3, y: opts.planet.heightAt(s.x + 3, s.z), z: s.z } : { x: 10 * i, y: 0, z: 10 }; };
    this.placeholders = new ObjectivePlaceholders(runner, { pickups: { 'item.drone-part': [at(0), at(1), at(2)] } });
    this.offs.push(
      bus.on('puzzles:solved', ({ id }) => { if (net.isAuthority && STAGE_PUZZLES[id]) bus.emit('objectives:puzzleSolved', { id }); }),
      bus.on('objectives:stageStarted', ({ stageId }) => this.onStage(stageId)),
      bus.on('story:ending', () => { if (net.isAuthority) bus.emit('objectives:interacted', { targetId: 'story.choice' }); }),
      bus.on('objectives:planetConquered', ({ chain }) => {
        const ending = opts.story?.state.ending;
        if (net.isAuthority && chain === 'chain.kessrel' && ending) setTimeout(() => runner.start(FINALE_CHAINS[ending]), 0);
      }),
    );
  }

  /** The content chain for a planet. */
  static chainFor(planetId: string): string {
    return PLANET_CHAIN[planetId] ?? 'chain.thessa';
  }

  /** Objective zones for every content target, from the planet's slots. */
  static zonesFor(planet: PlanetLike): Record<string, ObjectiveZone> {
    const id = planet.def.id.replace('planet.', '');
    const first = (kind: PlanetSlot['kind'], tag?: string) =>
      planet.slots(kind).find((s) => !tag || s.tag === tag) ?? planet.slots(kind)[0] ?? planet.slots('hub')[0];
    const z = (s: PlanetSlot | undefined, radius: number): ObjectiveZone =>
      s ? { x: s.x, y: planet.heightAt(s.x, s.z), z: s.z, radius } : { x: 0, y: 0, z: 0, radius };
    const zones: Record<string, ObjectiveZone> = {
      [`zone.${id}.beacon`]: z(first('hub'), 8),
      'zone.kessrel.landers': z(first('hub'), 10),
      'zone.kessrel.archive': z(first('poi', 'shrine'), 10),
    };
    for (const [target, tag] of Object.entries(REACH_POI)) zones[target] = z(first('poi', tag), REACH_RADIUS);
    zones['zone.boss'] = z(first('bossArena'), 24);
    zones['boss.thessa.ruinwarden'] = z(first('dungeon'), 4);
    return zones;
  }

  private placePuzzles(puzzles: PuzzleManager): void {
    const slots = this.opts.planet.slots('puzzle');
    const mine = Object.entries(STAGE_PUZZLES).filter(([id]) => id.includes(this.opts.planet.def.id.replace('planet.', '')));
    mine.forEach(([id, p], i) => {
      if (puzzles.puzzles.has(id)) return;
      const s = slots[i % Math.max(1, slots.length)];
      const origin: [number, number, number] = s ? [s.x, this.opts.planet.heightAt(s.x, s.z), s.z] : [20, 0, 20];
      puzzles.add(p.type, { id, seed: id.length * 7919, origin, crew: Math.max(1, net.peers.size), tag: p.tag });
    });
  }

  private onStage(stageId: string): void {
    if (!net.isAuthority) return;
    for (const enemy of STAGE_SPAWNS[stageId] ?? []) this.spawn(enemy);
    const arena = this.opts.runner.zones['zone.boss'] ?? { x: 0, y: 0, z: 0, radius: 24 };
    (STAGE_BOSSES[stageId] ?? []).forEach((b, i) => {
      if (!this.opts.bosses) return;
      const id = `${stageId}:${b.kind}:${i}`;
      try {
        this.opts.bosses.add(createBossFight(b.kind, id, { x: arena.x + b.offset, y: arena.y, z: arena.z }));
      } catch (err) {
        console.warn('[content] boss fight failed', b.kind, err);
      }
    });
  }

  private spawn(enemy: string): void {
    const s = this.opts.runner.zones[enemy] ?? { x: 0, y: 0, z: 0 };
    try {
      spawnEnemy(enemy, new THREE.Vector3(s.x, s.y, s.z));
    } catch (err) {
      console.warn('[content] stage spawn failed', enemy, err);
    }
  }

  /** Every machine, each render frame. */
  frame(dt: number): void { this.placeholders.frame(dt); }

  /** Each fixed step (the host does the work): pickups and POI reach checks. */
  update(dt: number): void {
    this.placeholders.update(dt);
    if (!net.isAuthority) return;
    this.reachT -= dt;
    if (this.reachT > 0) return;
    this.reachT = 0.5;
    const stage = this.opts.runner.current;
    if (!stage || stage.type !== 'reach') return;
    for (const t of stage.targets) {
      const z = this.opts.runner.zones[t.id];
      if (!z) continue;
      if (this.opts.crew().some((c) => Math.hypot(c.position.x - z.x, c.position.z - z.z) <= z.radius)) bus.emit('objectives:reached', { poiId: t.id });
    }
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.placeholders.dispose();
  }
}
