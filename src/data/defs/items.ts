import type { ItemDef } from '../types';
import { GUNS, GUN_PARTS } from './guns';

const BASE: ItemDef[] = [
  { id: 'res.fuel', name: 'Fuel Cell', icon: 'icon.fuel', rarity: 'common', category: 'shipResource', drop: 'shared', stackSize: 50 },
  { id: 'res.hull-plate', name: 'Hull Plate', icon: 'icon.plate', rarity: 'common', category: 'shipResource', drop: 'shared', stackSize: 20 },
  { id: 'res.engine-part', name: 'Engine Part', icon: 'icon.engine', rarity: 'uncommon', category: 'shipResource', drop: 'shared', stackSize: 10 },
  { id: 'mat.alloy', name: 'Alloy Scrap', icon: 'icon.alloy', rarity: 'common', category: 'material', drop: 'shared', stackSize: 99 },
  { id: 'mat.fiber', name: 'Thessan Fiber', icon: 'icon.fiber', rarity: 'common', category: 'material', drop: 'shared', stackSize: 99 },
  { id: 'mat.crystal', name: 'Resonant Crystal', icon: 'icon.crystal', rarity: 'rare', category: 'material', drop: 'shared', stackSize: 30 },
  { id: 'mat.goon-jelly', name: 'Goon Jelly', icon: 'icon.jelly', rarity: 'uncommon', category: 'goonJelly', drop: 'individual', stackSize: 99, description: 'Crafts strong elemental cores.' },
  { id: 'upg.health-core', name: 'Health Core', icon: 'icon.health', rarity: 'rare', category: 'upgrade', drop: 'individual' },
  { id: 'upg.shield-cell', name: 'Shield Cell', icon: 'icon.shield', rarity: 'rare', category: 'upgrade', drop: 'individual' },
  { id: 'upg.stamina-module', name: 'Stamina Module', icon: 'icon.stamina', rarity: 'uncommon', category: 'upgrade', drop: 'individual' },
  { id: 'upg.jetpack-tank', name: 'Jetpack Tank', icon: 'icon.jetpack', rarity: 'uncommon', category: 'upgrade', drop: 'individual' },
  { id: 'cos.veyari-paint', name: 'Veyari Paint', icon: 'icon.paint', rarity: 'epic', category: 'cosmetic', drop: 'individual' },
];

const legendary = (id: string) => (id.includes('legendary') ? 'legendary' : 'common');

/** Every gun and gun part also exists as an item (id `item.<def id>`). */
export const ITEMS: ItemDef[] = [
  ...BASE,
  ...GUNS.map<ItemDef>((g) => ({ id: `item.${g.id}`, name: g.name, icon: `icon.${g.family}`, rarity: legendary(g.id), category: 'gun', drop: 'individual', ref: g.id })),
  ...GUN_PARTS.map<ItemDef>((p) => ({ id: `item.${p.id}`, name: p.name, icon: `icon.part.${p.slot}`, rarity: p.rarity, category: 'gunPart', drop: 'individual', ref: p.id })),
];
