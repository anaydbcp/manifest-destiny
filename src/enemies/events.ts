import type { EnemyState } from './types';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

declare module '../core/EventBus' {
  interface GameEvents {
    'enemies:spawned': { enemyId: string; defId: string; faction: string; position: Vec3Like };
    'enemies:stateChanged': { enemyId: string; defId: string; from: EnemyState; to: EnemyState; targetId: string | null };
    /** Fired on every attack, hit or miss. Combat can use it for hit reactions or to hurry a downed player's bleed-out. */
    'enemies:attack': {
      enemyId: string;
      defId: string;
      targetId: string;
      kind: 'melee' | 'ranged';
      hit: boolean;
      damage: number;
      from: Vec3Like;
      to: Vec3Like;
    };
    /** Host only. Loot (W8) listens to this to drop from `lootTable` at `position`. */
    'enemies:enemyKilled': {
      enemyId: string;
      defId: string;
      faction: string;
      lootTable?: string;
      position: Vec3Like;
      source?: string;
    };
    'enemies:despawned': { enemyId: string; defId: string };
  }
}

export {};
