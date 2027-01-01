import { defs } from '../data';
import type { GunPartDef } from '../data/types';
import { computeStats, type GunStats } from '../combat/Weapon';
import { Inventory, type GunBuild, type PlayerGear } from './Inventory';

/** Gun crafting: attach/detach parts from the backpack, and craft parts (strong cores cost goon jelly). */
export const Workbench = {
  stats(build: GunBuild): GunStats {
    const parts = Object.values(build.parts).filter(Boolean).map((id) => defs.get('gunPart', id!));
    return computeStats(defs.get('gun', build.gun), parts);
  },

  /** Attach a part item from the backpack to a gun; the old part goes back into the backpack. */
  attach(g: PlayerGear, gunUid: string, partId: string): string | null {
    const build = g.guns.find((b) => b.uid === gunUid);
    if (!build) return 'No such gun';
    const part: GunPartDef = defs.get('gunPart', partId);
    const itemId = `item.${partId}`;
    if (!Inventory.remove(g.backpack, itemId, 1)) return 'Part not in backpack';
    const old = build.parts[part.slot];
    if (old) Inventory.add(g.backpack, `item.${old}`, 1, g.capacity + 1);
    build.parts[part.slot] = partId;
    return null;
  },

  detach(g: PlayerGear, gunUid: string, slot: GunPartDef['slot']): string | null {
    const build = g.guns.find((b) => b.uid === gunUid);
    const old = build?.parts[slot];
    if (!build || !old) return 'Nothing in that slot';
    if (Inventory.add(g.backpack, `item.${old}`, 1, g.capacity)) return 'Backpack full';
    delete build.parts[slot];
    return null;
  },

  /** Craft a part that has a `cost` (cores). Consumes materials from backpack first, then the ship hold. */
  craft(g: PlayerGear, hold: { list: import('./Inventory').Stack[] }, partId: string): string | null {
    const part = defs.get('gunPart', partId);
    if (!part.cost) return 'That part can only be found, not crafted';
    for (const [id, n] of Object.entries(part.cost)) {
      if (Inventory.count(g.backpack, id) + Inventory.count(hold.list, id) < n) return `Need ${n} ${defs.get('item', id).name}`;
    }
    for (const [id, n] of Object.entries(part.cost)) {
      const fromPack = Math.min(n, Inventory.count(g.backpack, id));
      Inventory.remove(g.backpack, id, fromPack);
      if (n - fromPack > 0) Inventory.remove(hold.list, id, n - fromPack);
    }
    if (Inventory.add(g.backpack, `item.${partId}`, 1, g.capacity)) return 'Backpack full';
    return null;
  },
};
