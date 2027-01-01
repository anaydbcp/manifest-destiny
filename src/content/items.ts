import type { ItemDef } from '../data';

/** Mission items the chains ask for. Shared drops so the whole crew's count goes up. */
export const CONTENT_ITEMS: ItemDef[] = [
  { id: 'item.drone-part', name: 'Survey drone part', icon: 'icon.part', rarity: 'uncommon', category: 'material', drop: 'shared', stackSize: 3, description: 'A piece of the Authority survey drone lost over Thessa.' },
  { id: 'item.kolm-key-half', name: 'Kolm key half', icon: 'icon.part', rarity: 'rare', category: 'material', drop: 'shared', stackSize: 2, description: 'Half of the key to the heart of Obrun.' },
  // Boss trophies (bosses:loot names them; loot/ drops one for the crew when the boss dies).
  { id: 'trophy.thessa.beastlord', name: "Beastlord's horn", icon: 'icon.trophy', rarity: 'legendary', category: 'cosmetic', drop: 'shared', stackSize: 1, description: 'Taken from the Veyari Beastlord on Thessa.' },
  { id: 'trophy.obrun.kolm-wardens', name: 'Kolm warden sigil', icon: 'icon.trophy', rarity: 'legendary', category: 'cosmetic', drop: 'shared', stackSize: 1, description: 'The twin wardens of Obrun wore it between them.' },
  { id: 'trophy.kessrel.titan-core', name: 'Titan core shard', icon: 'icon.trophy', rarity: 'legendary', category: 'cosmetic', drop: 'shared', stackSize: 1, description: 'Still warm. Pulled from the Aurek Titan on Kessrel.' },
];
