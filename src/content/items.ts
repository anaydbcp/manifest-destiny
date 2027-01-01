import type { ItemDef } from '../data';

/** Mission items the chains ask for. Shared drops so the whole crew's count goes up. */
export const CONTENT_ITEMS: ItemDef[] = [
  { id: 'item.drone-part', name: 'Survey drone part', icon: 'icon.part', rarity: 'uncommon', category: 'material', drop: 'shared', stackSize: 3, description: 'A piece of the Authority survey drone lost over Thessa.' },
  { id: 'item.kolm-key-half', name: 'Kolm key half', icon: 'icon.part', rarity: 'rare', category: 'material', drop: 'shared', stackSize: 2, description: 'Half of the key to the heart of Obrun.' },
];
