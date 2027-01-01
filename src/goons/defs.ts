import { registerEnemyDefs, getEnemyDef, type EnemyDefLike } from '../enemies';

/** Goon enemy ids. Goonlings, spitters and brutes come from src/data/; poppers and the Mother live here until content/ moves them. */
export const GOON = {
  goonling: 'enemy.goon.skitter',
  spitter: 'enemy.goon.spitter',
  brute: 'enemy.goon.brute',
  popper: 'enemy.goon.popper',
  mother: 'enemy.goon.mother',
} as const;

const EXTRA: EnemyDefLike[] = [
  {
    id: GOON.popper, name: 'Popper Goon', faction: 'goon', model: 'quaternius-ultimate-monsters.blob.pinkblob',
    hp: 35, speed: 6.5, damage: 4, behavior: 'melee', attackRange: 1.6, radius: 0.5, height: 1.0,
    weaknesses: { burn: 1.5 }, lootTable: 'loot.goon', color: '#c04dff',
  },
  {
    id: GOON.mother, name: 'Goon Mother', faction: 'goon', model: 'quaternius-ultimate-monsters.big.bluedemon',
    hp: 900, speed: 2.2, damage: 30, behavior: 'melee', attackRange: 3.2, attackCooldown: 1.6, radius: 1.4, height: 3.6,
    sightRange: 60, weaknesses: { cryo: 1.3, shock: 1.3 }, lootTable: 'loot.goon.clear', color: '#7a2cff',
  },
];

/** Brutes knock players back; the brute def in data has no field for it, so goons/ adds it here. */
export const BRUTE_KNOCKBACK = 9;
/** Popper burst. */
export const POPPER_RADIUS = 4;
export const POPPER_DAMAGE = 28;
/** The Mother adds a goonling every this many seconds, up to this many alive from her. */
export const MOTHER_SPAWN_EVERY = 6;
export const MOTHER_BROOD_CAP = 10;

let done = false;
export function registerGoonDefs(): void {
  if (done) return;
  done = true;
  registerEnemyDefs(EXTRA.filter((d) => !getEnemyDef(d.id)));
}

export function isGoonDef(defId: string): boolean {
  return String(getEnemyDef(defId)?.faction) === 'goon';
}
