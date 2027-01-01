export * from './types';
export * from './registry';
export * from './loot';
import { defs } from './registry';
import { ITEMS } from './defs/items';
import { GUNS, GUN_PARTS } from './defs/guns';
import { ENEMIES } from './defs/enemies';
import { LOOT } from './defs/loot';
import { PLANETS } from './defs/planets';
import { CHAINS, GOON_WAVES } from './defs/chains';

let loaded = false;
/** Register the starter defs once. Safe to call repeatedly. Returns the registry. */
export function loadStarterDefs() {
  if (loaded) return defs;
  loaded = true;
  defs.register('item', ITEMS);
  defs.register('gun', GUNS);
  defs.register('gunPart', GUN_PARTS);
  defs.register('enemy', ENEMIES);
  defs.register('loot', LOOT);
  defs.register('planet', PLANETS);
  defs.register('chain', CHAINS);
  defs.register('goonWave', GOON_WAVES);
  return defs;
}
loadStarterDefs();
