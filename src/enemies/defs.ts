import { defs } from '../data';
import type { EnemyBehavior, EnemyDefLike } from './types';

/**
 * Enemy defs. The src/data/ registry is asked first (`defs.tryGet('enemy', id)`), then the W3 family
 * defs below, which live here until content/ moves them into data. `setEnemyDefLookup` swaps the
 * first source (tests, mods).
 */
const local = new Map<string, EnemyDefLike>();
let external: ((id: string) => EnemyDefLike | undefined) | null = (id) => defs.tryGet('enemy', id);

export function setEnemyDefLookup(fn: ((id: string) => EnemyDefLike | undefined) | null): void {
  external = fn;
}

export function registerEnemyDefs(defs: readonly EnemyDefLike[]): void {
  for (const d of defs) local.set(d.id, d);
}

export function getEnemyDef(id: string): EnemyDefLike | undefined {
  return external?.(id) ?? local.get(id);
}

export function listEnemyDefs(): EnemyDefLike[] {
  return [...local.values()];
}

/** Fully resolved AI tuning for a def. */
export interface ResolvedTuning {
  behavior: EnemyBehavior;
  attackRange: number;
  attackCooldown: number;
  sightRange: number;
  fleeAtHpFrac: number;
  radius: number;
  height: number;
  color: string;
  accuracy: number;
}

const FACTION_COLORS: Record<string, string> = {
  veyari: '#c98a3a',
  kolm: '#7d6a58',
  aurek: '#8fa3b8',
  pirate: '#b34a4a',
  wildlife: '#6f9a4e',
  goon: '#8a3ad1',
};

export function behaviorFor(def: EnemyDefLike): EnemyBehavior {
  switch (def.behavior) {
    case 'melee':
    case 'swarm':
    case 'tank':
    case 'boss':
      return def.faction === 'wildlife' ? 'predator' : 'melee';
    case 'ranged':
    case 'flyer':
      return 'ranged';
    case 'passive':
    case 'predator':
      return def.behavior;
  }
  if (def.faction === 'pirate') return 'ranged';
  if (def.faction === 'wildlife') return 'passive';
  return 'melee';
}

/** Damage multiplier for an element against this def (1 when not weak). */
export function weaknessMult(def: EnemyDefLike, element: string | undefined): number {
  const w = def.weaknesses;
  if (!element || !w) return 1;
  if (Array.isArray(w)) return w.includes(element) ? 1.5 : 1;
  return (w as Partial<Record<string, number>>)[element] ?? 1;
}

export function resolveTuning(def: EnemyDefLike): ResolvedTuning {
  const behavior = behaviorFor(def);
  const ranged = behavior === 'ranged';
  // Boss defs from data/ (e.g. the Rootmother) carry no body size; give them boss scale, not player scale.
  const boss = def.behavior === 'boss';
  return {
    behavior,
    attackRange: def.attackRange ?? (ranged ? 18 : boss ? 3.5 : 2),
    attackCooldown: def.attackCooldown ?? (ranged ? 0.9 : 1.2),
    sightRange: def.sightRange ?? (behavior === 'passive' ? 14 : ranged ? 35 : 28),
    fleeAtHpFrac: def.fleeAtHpFrac ?? (behavior === 'passive' ? 1 : behavior === 'predator' ? 0.2 : 0.25),
    radius: def.radius ?? (boss ? 1.8 : 0.6),
    height: def.height ?? (boss ? 5 : 1.8),
    color: def.color ?? FACTION_COLORS[def.faction] ?? '#999999',
    accuracy: def.accuracy ?? 0.75,
  };
}

/** Starter defs for the W3 families. Models and loot tables use src/data naming; missing models fall back to primitives. */
export const STARTER_ENEMY_DEFS: readonly EnemyDefLike[] = [
  {
    id: 'veyari_beast_rider',
    name: 'Veyari Beast Rider',
    faction: 'veyari',
    model: 'monster.beast',
    riderModel: 'quaternius-ultimate-modular-characters.characters.farmer',
    hp: 120,
    speed: 6.5,
    damage: 14,
    behavior: 'melee',
    attackRange: 2.6,
    radius: 1.0,
    height: 2.6,
    weaknesses: { shock: 1.4 },
    lootTable: 'loot.thessa.common',
  },
  {
    id: 'veyari_tamed_beast',
    name: 'Tamed Crested Hound',
    faction: 'veyari',
    model: 'quaternius-ultimate-monsters.blob.dog',
    hp: 60,
    speed: 7,
    damage: 8,
    behavior: 'melee',
    attackRange: 1.8,
    attackCooldown: 0.9,
    radius: 0.6,
    height: 1.1,
    weaknesses: { burn: 1.4 },
    lootTable: 'loot.thessa.common',
  },
  {
    id: 'pirate_gunner',
    name: 'Scrap Pirate Gunner',
    faction: 'pirate',
    model: 'char.pirate',
    gunModel: 'gun.rifle',
    hp: 80,
    speed: 4.5,
    damage: 7,
    behavior: 'ranged',
    attackRange: 20,
    attackCooldown: 0.8,
    accuracy: 0.7,
    weaknesses: { void: 1.4 },
    lootTable: 'loot.pirate',
  },
  {
    id: 'wildlife_grazer',
    name: 'Meadow Grazer',
    faction: 'wildlife',
    model: 'quaternius-ultimate-monsters.big.bunny',
    hp: 40,
    speed: 6,
    damage: 0,
    behavior: 'passive',
    radius: 0.8,
    height: 1.4,
    lootTable: 'loot.thessa.common',
  },
  {
    id: 'wildlife_stalker',
    name: 'Thessa Stalker',
    faction: 'wildlife',
    model: 'quaternius-ultimate-monsters.big.yeti',
    hp: 90,
    speed: 7.5,
    damage: 12,
    behavior: 'predator',
    attackRange: 2.2,
    sightRange: 24,
    radius: 0.8,
    height: 1.5,
    weaknesses: { cryo: 1.4 },
    lootTable: 'loot.thessa.common',
  },
];

registerEnemyDefs(STARTER_ENEMY_DEFS);
