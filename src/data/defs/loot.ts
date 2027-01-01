import type { LootTable } from '../types';

export const LOOT: LootTable[] = [
  { id: 'loot.thessa.common', rolls: 1, emptyChance: 0.4, entries: [
    { item: 'mat.fiber', weight: 5, min: 1, max: 3 }, { item: 'mat.alloy', weight: 3, min: 1, max: 2 },
    { item: 'res.fuel', weight: 2, min: 1, max: 2 }, { item: 'table:loot.parts', weight: 1 },
  ] },
  { id: 'loot.parts', rolls: 1, entries: [
    { item: 'item.part.barrel.long', weight: 3 }, { item: 'item.part.barrel.short', weight: 3 }, { item: 'item.part.stock.brace', weight: 2 },
    { item: 'item.part.scope.x2', weight: 2 }, { item: 'item.part.mag.extended', weight: 1 },
  ] },
  { id: 'loot.pirate', rolls: 2, emptyChance: 0.3, entries: [
    { item: 'mat.alloy', weight: 4, min: 1, max: 3 }, { item: 'res.fuel', weight: 3, min: 1, max: 3 }, { item: 'res.hull-plate', weight: 2 },
    { item: 'item.gun.smg.swarmcutter', weight: 1 }, { item: 'table:loot.parts', weight: 1 },
  ] },
  { id: 'loot.goon', rolls: 1, emptyChance: 0.5, entries: [{ item: 'mat.goon-jelly', weight: 1, min: 1, max: 2 }] },
  { id: 'loot.goon.clear', rolls: 2, entries: [
    { item: 'mat.goon-jelly', weight: 4, min: 2, max: 5 }, { item: 'upg.stamina-module', weight: 1 }, { item: 'item.part.core.shock', weight: 1 }, { item: 'item.part.core.cryo', weight: 1 },
  ], guaranteed: [{ item: 'mat.goon-jelly', weight: 1, min: 2, max: 4 }] },
  { id: 'loot.vault', rolls: 2, entries: [
    { item: 'item.gun.shotgun.breacher', weight: 2 }, { item: 'item.gun.sniper.longwatch', weight: 2 }, { item: 'item.gun.launcher.mortar', weight: 1 },
    { item: 'upg.health-core', weight: 2 }, { item: 'upg.shield-cell', weight: 2 }, { item: 'upg.jetpack-tank', weight: 2 },
  ], guaranteed: [{ item: 'res.fuel', weight: 1, min: 3, max: 6 }, { item: 'res.engine-part', weight: 1 }] },
  { id: 'loot.boss.thessa', rolls: 2, entries: [
    { item: 'upg.health-core', weight: 2 }, { item: 'item.part.core.void', weight: 1 }, { item: 'cos.veyari-paint', weight: 1 },
  ], guaranteed: [{ item: 'item.gun.legendary.veyari-thorn', weight: 1 }, { item: 'mat.crystal', weight: 1, min: 2, max: 4 }] },
  { id: 'loot.chain.thessa', rolls: 0, entries: [], guaranteed: [{ item: 'res.fuel', weight: 1, min: 10, max: 10 }, { item: 'res.engine-part', weight: 1, min: 2, max: 2 }] },
  { id: 'loot.chain.obrun', rolls: 0, entries: [], guaranteed: [{ item: 'res.fuel', weight: 1, min: 10, max: 10 }, { item: 'mat.crystal', weight: 1, min: 3, max: 3 }] },
  { id: 'loot.chain.kessrel', rolls: 0, entries: [], guaranteed: [{ item: 'res.fuel', weight: 1, min: 10, max: 10 }, { item: 'mat.crystal', weight: 1, min: 5, max: 5 }] },
];
