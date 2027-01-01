import * as THREE from 'three';
import { enemies } from '../index';
import { BossDirector } from './BossDirector';
import { BeastlordFight } from './BeastlordFight';
import { KolmTwinsFight } from './KolmTwinsFight';
import { AurekTitanFight } from './AurekTitanFight';
import { MechWardenFight } from './MechWardenFight';
import type { BossFight } from './BossFight';
import './defs';
import './events';

export * from './events';
export { BOSS_PART_DEFS } from './defs';
export { BossFight, bossHpScale, type BossPlayer, type BossWire, type FightHost, type FightStatus } from './BossFight';
export { BossDirector, BOSSES_NET_ID } from './BossDirector';
export { BeastlordFight } from './BeastlordFight';
export { KolmTwinsFight, TWIN_WINDOW } from './KolmTwinsFight';
export { AurekTitanFight, PYLON_WINDOW, CORE_PULL_TIME, CORE_REACH } from './AurekTitanFight';
export { MechWardenFight } from './MechWardenFight';
export { gateHealth, rawDamage, rawKill, capLethal, type DamageGate } from './gate';

/** The game's boss director, on the shared `enemies` manager. */
export const bosses = new BossDirector(enemies);

/** True while a boss fight runs (goons/ holds back attacks). Also see `bosses:fightActive`. */
export function isBossFightActive(): boolean {
  return bosses.isFightActive;
}

export type BossKind = 'beastlord' | 'kolm-twins' | 'aurek-titan' | 'mech-warden';

/** Make a fight by kind, e.g. for a planet's `bossArena` slot: `bosses.add(createBossFight('aurek-titan', 'kessrel-arena', centre))`. */
export function createBossFight(kind: BossKind, id: string, centre: THREE.Vector3 | { x: number; y: number; z: number }, radius?: number): BossFight {
  const c = centre instanceof THREE.Vector3 ? centre.clone() : new THREE.Vector3(centre.x, centre.y, centre.z);
  switch (kind) {
    case 'beastlord': return new BeastlordFight(id, c, radius);
    case 'kolm-twins': return new KolmTwinsFight(id, c, radius);
    case 'aurek-titan': return new AurekTitanFight(id, c, radius ?? 28);
    case 'mech-warden': return new MechWardenFight(id, c, radius ?? 18);
  }
}
