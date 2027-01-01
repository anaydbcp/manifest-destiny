import type { EnemyDef } from '../types';

export const ENEMIES: EnemyDef[] = [
  { id: 'enemy.veyari.warden', name: 'Veyari Warden', faction: 'veyari', model: 'char.alien.a', hp: 80, speed: 4.5, damage: 12, weaknesses: { burn: 1.3 }, weakPointMult: 2, lootTable: 'loot.thessa.common', behavior: 'ranged' },
  { id: 'enemy.veyari.thornbeast', name: 'Thornbeast', faction: 'wildlife', model: 'monster.beast', hp: 140, speed: 6, damage: 20, weaknesses: { cryo: 1.4 }, weakPointMult: 1.5, lootTable: 'loot.thessa.common', behavior: 'melee' },
  { id: 'enemy.pirate.scrapper', name: 'Scrap Pirate', faction: 'pirate', model: 'char.pirate', hp: 70, speed: 5, damage: 10, weaknesses: { shock: 1.3 }, weakPointMult: 2, lootTable: 'loot.pirate', behavior: 'ranged' },
  { id: 'enemy.goon.skitter', name: 'Skitter Goon', faction: 'goon', model: 'monster.goon.small', hp: 25, speed: 8, damage: 6, weaknesses: { burn: 1.5 }, weakPointMult: 2, lootTable: 'loot.goon', behavior: 'swarm' },
  { id: 'enemy.goon.brute', name: 'Brute Goon', faction: 'goon', model: 'monster.goon.big', hp: 220, speed: 3.5, damage: 25, weaknesses: { cryo: 1.3, void: 1.2 }, weakPointMult: 2.5, lootTable: 'loot.goon', behavior: 'tank' },
  { id: 'enemy.goon.spitter', name: 'Spitter Goon', faction: 'goon', model: 'monster.goon.flyer', hp: 45, speed: 6, damage: 9, weaknesses: { shock: 1.5 }, weakPointMult: 2, lootTable: 'loot.goon', behavior: 'flyer' },
  { id: 'boss.thessa.rootmother', name: 'The Rootmother', faction: 'veyari', model: 'monster.boss.a', hp: 3000, speed: 2, damage: 40, weaknesses: { burn: 1.5 }, weakPointMult: 3, lootTable: 'loot.boss.thessa', behavior: 'boss' },
];
