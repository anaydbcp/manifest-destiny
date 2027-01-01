import type { LootTable } from '../data';

/** Per-planet loot, boss and chain rewards (later planets pay more). */
export const CONTENT_LOOT: LootTable[] = [
  { id: 'loot.obrun.common', rolls: 1, emptyChance: 0.35, entries: [
    { item: 'mat.crystal', weight: 4, min: 1, max: 2 }, { item: 'mat.alloy', weight: 3, min: 1, max: 3 },
    { item: 'res.fuel', weight: 2, min: 1, max: 3 }, { item: 'table:loot.parts', weight: 2 },
  ] },
  { id: 'loot.kessrel.common', rolls: 1, emptyChance: 0.3, entries: [
    { item: 'mat.alloy', weight: 5, min: 2, max: 4 }, { item: 'res.hull-plate', weight: 2 }, { item: 'res.engine-part', weight: 1 },
    { item: 'res.fuel', weight: 2, min: 2, max: 3 }, { item: 'table:loot.parts', weight: 2 }, { item: 'item.part.core.shock', weight: 1 },
  ] },
  { id: 'loot.miniboss', rolls: 2, entries: [
    { item: 'upg.shield-cell', weight: 2 }, { item: 'upg.stamina-module', weight: 2 }, { item: 'item.part.scope.x2', weight: 2 },
    { item: 'item.part.mag.extended', weight: 2 }, { item: 'item.gun.sniper.longwatch', weight: 1 },
  ], guaranteed: [{ item: 'res.engine-part', weight: 1 }] },
  { id: 'loot.boss.obrun', rolls: 2, entries: [
    { item: 'upg.health-core', weight: 2 }, { item: 'upg.jetpack-tank', weight: 2 }, { item: 'item.part.core.cryo', weight: 2 },
  ], guaranteed: [{ item: 'mat.crystal', weight: 1, min: 4, max: 6 }, { item: 'item.gun.launcher.mortar', weight: 1 }] },
  { id: 'loot.boss.kessrel', rolls: 3, entries: [
    { item: 'upg.health-core', weight: 2 }, { item: 'upg.shield-cell', weight: 2 }, { item: 'item.part.core.void', weight: 2 },
  ], guaranteed: [{ item: 'res.engine-part', weight: 1, min: 3, max: 3 }, { item: 'mat.crystal', weight: 1, min: 6, max: 8 }] },
  { id: 'loot.chain.thessa', rolls: 1, entries: [{ item: 'table:loot.vault', weight: 1 }], guaranteed: [{ item: 'res.fuel', weight: 1, min: 12, max: 12 }, { item: 'res.engine-part', weight: 1, min: 2, max: 2 }] },
  { id: 'loot.chain.obrun', rolls: 1, entries: [{ item: 'table:loot.vault', weight: 1 }], guaranteed: [{ item: 'res.fuel', weight: 1, min: 15, max: 15 }, { item: 'mat.crystal', weight: 1, min: 5, max: 5 }] },
  { id: 'loot.chain.kessrel', rolls: 2, entries: [{ item: 'table:loot.vault', weight: 1 }], guaranteed: [{ item: 'res.fuel', weight: 1, min: 20, max: 20 }, { item: 'mat.crystal', weight: 1, min: 8, max: 8 }] },
  { id: 'loot.chain.finale', rolls: 2, entries: [{ item: 'table:loot.vault', weight: 1 }], guaranteed: [{ item: 'res.fuel', weight: 1, min: 25, max: 25 }, { item: 'upg.health-core', weight: 1 }] },
];
