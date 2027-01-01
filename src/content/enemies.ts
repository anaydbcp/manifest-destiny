import type { EnemyDef } from '../data';

const MON = 'quaternius-ultimate-monsters';
const CHAR = 'quaternius-ultimate-modular-characters.characters';
const MECH = 'quaternius-animated-mech';

/** Per-planet enemy mixes and the bosses named in the Game plan. */
export const CONTENT_ENEMIES: EnemyDef[] = [
  // ---- Thessa (Veyari herders and their beasts) ----
  { id: 'enemy.veyari.rider', name: 'Veyari Rider', faction: 'veyari', model: `${MON}.big.monkroose`, hp: 160, speed: 7, damage: 16, weaknesses: { burn: 1.3 }, weakPointMult: 2, lootTable: 'loot.thessa.common', behavior: 'melee' },
  { id: 'boss.thessa.ruinwarden', name: 'Ruin Warden', faction: 'veyari', model: `${MON}.big.tribal`, hp: 900, speed: 3, damage: 28, weaknesses: { shock: 1.3 }, weakPointMult: 2.5, lootTable: 'loot.miniboss', behavior: 'tank' },
  { id: 'boss.thessa.beastlord', name: 'The Veyari Beastlord', faction: 'veyari', model: `${MON}.big.dino`, hp: 3600, speed: 4, damage: 45, weaknesses: { burn: 1.4 }, weakPointMult: 3, lootTable: 'loot.boss.thessa', behavior: 'boss' },
  // ---- Obrun (Kolm miners: traps and ambushes) ----
  { id: 'enemy.kolm.miner', name: 'Kolm Miner', faction: 'kolm', model: `${CHAR}.worker`, hp: 100, speed: 4.5, damage: 14, weaknesses: { cryo: 1.3 }, weakPointMult: 2, lootTable: 'loot.obrun.common', behavior: 'melee' },
  { id: 'enemy.kolm.trapper', name: 'Kolm Trapper', faction: 'kolm', model: `${CHAR}.farmer`, hp: 80, speed: 5, damage: 18, weaknesses: { shock: 1.3 }, weakPointMult: 2, lootTable: 'loot.obrun.common', behavior: 'ranged' },
  { id: 'enemy.obrun.crawler', name: 'Crystal Crawler', faction: 'wildlife', model: `${MON}.blob.greenspikyblob`, hp: 120, speed: 6, damage: 15, weaknesses: { void: 1.4 }, weakPointMult: 1.5, lootTable: 'loot.obrun.common', behavior: 'swarm' },
  { id: 'boss.obrun.warden.east', name: 'Kolm Warden of the East Shaft', faction: 'kolm', model: `${MON}.big.yeti`, hp: 2200, speed: 3.5, damage: 38, weaknesses: { burn: 1.3 }, weakPointMult: 2.5, lootTable: 'loot.boss.obrun', behavior: 'boss' },
  { id: 'boss.obrun.warden.west', name: 'Kolm Warden of the West Shaft', faction: 'kolm', model: `${MON}.big.orc_skull`, hp: 2200, speed: 3.5, damage: 38, weaknesses: { cryo: 1.3 }, weakPointMult: 2.5, lootTable: 'loot.boss.obrun', behavior: 'boss' },
  // ---- Kessrel (Aurek engineers, drones and mechs) ----
  { id: 'enemy.aurek.engineer', name: 'Aurek Engineer', faction: 'aurek', model: `${CHAR}.suit`, hp: 90, speed: 5, damage: 14, weaknesses: { shock: 1.2 }, weakPointMult: 2, lootTable: 'loot.kessrel.common', behavior: 'ranged' },
  { id: 'enemy.aurek.drone', name: 'Aurek Drone', faction: 'aurek', model: `${MON}.flying.goleling`, hp: 60, speed: 9, damage: 8, weaknesses: { shock: 1.6 }, weakPointMult: 2, lootTable: 'loot.kessrel.common', behavior: 'flyer' },
  { id: 'enemy.aurek.mech', name: 'Aurek Patrol Mech', faction: 'aurek', model: `${MECH}.flat.mike`, hp: 420, speed: 3.5, damage: 24, weaknesses: { shock: 1.5, void: 1.2 }, weakPointMult: 3, lootTable: 'loot.kessrel.common', behavior: 'tank' },
  { id: 'boss.kessrel.mech.hammer', name: 'Aurek Hammer Mech', faction: 'aurek', model: `${MECH}.flat.george`, hp: 1400, speed: 3, damage: 32, weaknesses: { shock: 1.4 }, weakPointMult: 3, lootTable: 'loot.miniboss', behavior: 'tank' },
  { id: 'boss.kessrel.mech.lance', name: 'Aurek Lance Mech', faction: 'aurek', model: `${MECH}.flat.leela`, hp: 1200, speed: 4, damage: 30, weaknesses: { cryo: 1.4 }, weakPointMult: 3, lootTable: 'loot.miniboss', behavior: 'ranged' },
  { id: 'boss.kessrel.titan', name: 'The Aurek Titan', faction: 'aurek', model: `${MECH}.textured.stan`, hp: 6000, speed: 2.5, damage: 55, weaknesses: { shock: 1.3, void: 1.3 }, weakPointMult: 3, lootTable: 'loot.boss.kessrel', behavior: 'boss' },
  // ---- The Authority (finale, defiance ending) ----
  { id: 'enemy.authority.trooper', name: 'Authority Trooper', faction: 'authority', model: `${CHAR}.swat`, hp: 110, speed: 5, damage: 15, weaknesses: { void: 1.2 }, weakPointMult: 2, lootTable: 'loot.kessrel.common', behavior: 'ranged' },
  { id: 'enemy.authority.enforcer', name: 'Authority Enforcer Mech', faction: 'authority', model: `${MECH}.textured.mike`, hp: 800, speed: 3, damage: 30, weaknesses: { shock: 1.4 }, weakPointMult: 3, lootTable: 'loot.miniboss', behavior: 'tank' },
  // ---- Goons that src/goons/ names but data/ didn't define ----
  { id: 'enemy.goon.popper', name: 'Popper Goon', faction: 'goon', model: `${MON}.blob.pinkblob`, hp: 35, speed: 6.5, damage: 20, weaknesses: { cryo: 1.5 }, weakPointMult: 2, lootTable: 'loot.goon', behavior: 'swarm' },
  { id: 'enemy.goon.mother', name: 'Goon Mother', faction: 'goon', model: `${MON}.big.bluedemon`, hp: 1500, speed: 2.5, damage: 30, weaknesses: { burn: 1.3, void: 1.3 }, weakPointMult: 3, lootTable: 'loot.goon.clear', behavior: 'boss' },
];
