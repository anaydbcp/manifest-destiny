import { defs } from '../data';
import type { GunPartSlot, ItemDef } from '../data/types';

export interface Stack { item: string; count: number }
export interface GunBuild {
  /** Unique instance id (a player can own two of the same gun). */
  uid: string;
  gun: string;
  parts: Partial<Record<GunPartSlot, string>>;
}
export interface PlayerGear {
  backpack: Stack[];
  capacity: number;
  guns: GunBuild[];
  equipped: string | null;
  /** Permanent upgrades applied, by item id. */
  upgrades: Record<string, number>;
}
export interface LootSave { players: Record<string, PlayerGear>; hold: Stack[]; seq: number }

export const UPGRADE_EFFECTS: Record<string, { stat: 'maxHp' | 'maxShield' | 'maxStamina' | 'maxFuel'; amount: number }> = {
  'upg.health-core': { stat: 'maxHp', amount: 20 },
  'upg.shield-cell': { stat: 'maxShield', amount: 15 },
  'upg.stamina-module': { stat: 'maxStamina', amount: 15 },
  'upg.jetpack-tank': { stat: 'maxFuel', amount: 20 },
};

function item(id: string): ItemDef {
  return defs.get('item', id);
}

/** Backpack (per player, limited slots) and the ship's shared hold. Pure data; LootSystem syncs it. */
export class Inventory {
  players: Record<string, PlayerGear> = {};
  hold: Stack[] = [];
  private seq = 0;

  gear(pid: string): PlayerGear {
    return (this.players[pid] ??= { backpack: [], capacity: 24, guns: [{ uid: `g${++this.seq}`, gun: 'gun.rifle.survey', parts: {} }], equipped: null, upgrades: {} });
  }

  /** Add to a stack list; returns how many didn't fit (capacity in slots). */
  static add(list: Stack[], id: string, count: number, capacity = Infinity): number {
    const max = item(id).stackSize ?? 1;
    let left = count;
    for (const s of list) {
      if (s.item !== id || s.count >= max) continue;
      const take = Math.min(max - s.count, left);
      s.count += take;
      left -= take;
      if (!left) return 0;
    }
    while (left > 0 && list.length < capacity) {
      const take = Math.min(max, left);
      list.push({ item: id, count: take });
      left -= take;
    }
    return left;
  }

  static count(list: Stack[], id: string): number {
    return list.filter((s) => s.item === id).reduce((n, s) => n + s.count, 0);
  }

  static remove(list: Stack[], id: string, count: number): boolean {
    if (Inventory.count(list, id) < count) return false;
    let left = count;
    for (let i = list.length - 1; i >= 0 && left > 0; i--) {
      const s = list[i]!;
      if (s.item !== id) continue;
      const take = Math.min(s.count, left);
      s.count -= take;
      left -= take;
      if (!s.count) list.splice(i, 1);
    }
    return true;
  }

  /** Give an item to a player: guns go to the gun list, upgrades apply at once, the rest to the backpack. */
  give(pid: string, id: string, count = 1): { overflow: number; gun?: GunBuild; upgrade?: string } {
    const g = this.gear(pid);
    const def = item(id);
    if (def.category === 'gun' && def.ref) {
      const build: GunBuild = { uid: `g${++this.seq}`, gun: def.ref, parts: {} };
      for (let i = 0; i < count; i++) g.guns.push(i ? { ...build, uid: `g${++this.seq}` } : build);
      return { overflow: 0, gun: build };
    }
    if (def.category === 'upgrade') {
      g.upgrades[id] = (g.upgrades[id] ?? 0) + count;
      return { overflow: 0, upgrade: id };
    }
    return { overflow: Inventory.add(g.backpack, id, count, g.capacity) };
  }

  /** Materials (not gear) a player loses on bleed-out. */
  takeMaterials(pid: string): Record<string, number> {
    const g = this.gear(pid);
    const out: Record<string, number> = {};
    g.backpack = g.backpack.filter((s) => {
      const cat = item(s.item).category;
      if (cat !== 'material' && cat !== 'goonJelly') return true;
      out[s.item] = (out[s.item] ?? 0) + s.count;
      return false;
    });
    return out;
  }

  /** Lose a fraction of every shared hold stack (ship death). */
  loseHold(fraction: number): Stack[] {
    const lost: Stack[] = [];
    for (const s of this.hold) {
      const n = Math.floor(s.count * fraction);
      if (n > 0) { s.count -= n; lost.push({ item: s.item, count: n }); }
    }
    this.hold = this.hold.filter((s) => s.count > 0);
    return lost;
  }

  getState(): LootSave {
    return structuredClone({ players: this.players, hold: this.hold, seq: this.seq });
  }
  setState(s: LootSave): void {
    this.players = structuredClone(s.players);
    this.hold = structuredClone(s.hold);
    this.seq = s.seq;
  }
}
