import type * as THREE from 'three';
import type { HealthComponent } from '../core/Health';

/** Factions an enemy can belong to. Mirrors `EnemyDef.faction` from src/data/. */
export type EnemyFaction = 'veyari' | 'kolm' | 'aurek' | 'pirate' | 'wildlife' | 'goon';

/** How an enemy fights (or doesn't). Picked from the def, or from the faction when the def leaves it out. */
export type EnemyBehavior = 'melee' | 'ranged' | 'passive' | 'predator';

/** AI state machine states. */
export type EnemyState = 'idle' | 'patrol' | 'alert' | 'chase' | 'attack' | 'flee' | 'dead';

/**
 * The fields the AI needs from an enemy definition. The core fields (id, faction, model, hp, speed,
 * damage, weaknesses, lootTable) match `EnemyDef` in src/data/ so a real def can be passed straight in;
 * the AI tuning fields are optional and default from the behavior.
 */
export interface EnemyDefLike {
  id: string;
  name?: string;
  faction: EnemyFaction | string;
  /** Asset manifest id. A missing asset becomes a toon primitive body, coloured by faction. */
  model: string;
  hp: number;
  /** Move speed in m/s when chasing. */
  speed: number;
  /** Damage per hit (melee) or per shot (ranged). */
  damage: number;
  /** Element names (1.5x each) or element -> multiplier, as `EnemyDef` in src/data/ has it. */
  weaknesses?: readonly string[] | Readonly<Partial<Record<string, number>>>;
  lootTable?: string;

  /** An AI behavior, or one of src/data/'s kinds ('swarm', 'tank', 'flyer', 'boss'), which map onto them. */
  behavior?: EnemyBehavior | string;
  /** Metres. Melee reach or ranged engagement distance. */
  attackRange?: number;
  /** Seconds between attacks. */
  attackCooldown?: number;
  /** Metres at which it notices hostile targets. */
  sightRange?: number;
  /** Flee when hp falls below this fraction (0..1). */
  fleeAtHpFrac?: number;
  /** Body radius and height, metres. */
  radius?: number;
  height?: number;
  /** Fallback body colour when the model is missing. */
  color?: string;
  /** Extra model id mounted on top (e.g. a Veyari rider on a beast) or held (a pirate's gun). */
  riderModel?: string;
  gunModel?: string;
  /** 0..1 hit chance at point-blank for ranged attacks. */
  accuracy?: number;
}

/** Anything enemies can fight: players now, natives/colony turrets later. */
export interface EnemyTarget {
  id: string;
  kind: 'player' | 'native' | 'npc' | 'structure';
  /** Live world position, read every tick (a getter is fine). Enemies never write to it. */
  readonly position: THREE.Vector3;
  health: HealthComponent;
  /** Downed players are still targets (enemies focus them) but can't be "killed" by enemies here. */
  isDowned?: () => boolean;
  /** Approximate body radius for melee reach. */
  radius?: number;
}

/** Plain-JSON snapshot of one enemy for net sync and saves. */
export interface EnemyNetState {
  id: string;
  defId: string;
  groupId: string | null;
  /** x, y, z, yaw */
  p: [number, number, number, number];
  state: EnemyState;
  hp: number;
  maxHp: number;
  targetId: string | null;
}

export interface EnemyManagerState {
  t: number;
  playerCount: number;
  enemies: EnemyNetState[];
}

export interface SpawnOptions {
  /** Join (or create) this group for shared alerts and tactics. */
  groupId?: string;
  /** Tamed creatures follow this enemy while calm. */
  leaderId?: string;
  /** Centre of the patrol area; defaults to the spawn position. */
  home?: THREE.Vector3;
  patrolRadius?: number;
  /** Skip player-count HP scaling (bosses that scale themselves). */
  noScaling?: boolean;
  /** Start already alert on this target. */
  targetId?: string;
  /** Force an id (used by net clients mirroring the host). */
  id?: string;
}
