import * as THREE from 'three';
import { EnemyManager } from './EnemyManager';
import type { Enemy } from './Enemy';
import type { SpawnOptions } from './types';

export * from './types';
export * from './defs';
export * from './scaling';
export { EnemyManager, type EnemyManagerOptions } from './EnemyManager';
export { Enemy } from './Enemy';
export { EnemyGroup } from './groups';
export { NavWorld } from './nav';
export type { Vec3Like } from './events';
export { playerTarget } from './targets';

/** The game's enemy manager. Scenes attach it, feed it players and call update/frame. */
export const enemies = new EnemyManager();

/** Generic spawner, reused by goons (W4), bosses and world events. */
export function spawnEnemy(defId: string, position: THREE.Vector3 | { x: number; y: number; z: number }, opts?: SpawnOptions): Enemy {
  const p = position instanceof THREE.Vector3 ? position : new THREE.Vector3(position.x, position.y, position.z);
  return enemies.spawn(defId, p, opts);
}
export { linkEnemiesToNet, linkEnemiesToCombat, ENEMIES_NET_ID } from './integrations';
export type { EnemyManagerEvents, EnemyAttackHandler } from './EnemyManager';
