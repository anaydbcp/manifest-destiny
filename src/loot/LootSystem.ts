import { bus } from '../core/EventBus';
import { mulberry32 } from '../core/TestScene';
import { defs, rollLoot } from '../data';
import { net, type Json } from '../net';
import { Inventory, UPGRADE_EFFECTS, type LootSave } from './Inventory';
import { Workbench } from './Workbench';
import type { GunPartSlot, Rarity } from '../data/types';

export interface WorldDrop {
  [k: string]: Json;
  id: string;
  item: string;
  count: number;
  rarity: Rarity;
  /** Peer id this individual drop belongs to, or null for a shared drop. */
  owner: string | null;
  point: [number, number, number];
}

declare module '../core/EventBus' {
  interface GameEvents {
    /** Generic drop request other folders can emit on the host (crates, goon clears, bosses). */
    'loot:roll': { table: string; point: [number, number, number]; rolls?: number; source: string };
    'loot:dropSpawned': WorldDrop;
    'loot:dropTaken': { id: string; by: string };
    'loot:inventory': { playerId: string; save: LootSave };
    'loot:upgradeApplied': { playerId: string; upgrade: string; stat: 'maxHp' | 'maxShield' | 'maxStamina' | 'maxFuel'; amount: number };
    'loot:message': { playerId: string; text: string };
  }
}

/**
 * Host-authoritative loot: drops from enemies, vaults, crates, goon clears and bosses; individual gear
 * (each player rolls their own) and shared materials/fuel/ship parts (ship hold); backpacks; workbench.
 * Every machine makes one. `crew()` lists player ids for individual rolls; `positionOf(id)` for pickups.
 */
export class LootSystem {
  readonly inv = new Inventory();
  drops = new Map<string, WorldDrop>();
  crew: () => string[] = () => [this.me];
  positionOf: (playerId: string) => { x: number; y: number; z: number } | null = () => null;
  pickupRange = 2.2;
  private seq = 0;
  private rng = mulberry32(Date.now() & 0xffff);
  private offs: Array<() => void> = [];

  constructor() {
    this.offs.push(
      net.handle('loot:pickup', (a, from) => this.hostPickup(from || this.me, (a as { id: string }).id)),
      net.handle('loot:workbench', (a, from) => this.hostWorkbench(from || this.me, a as { op: string; gun?: string; part?: string; slot?: GunPartSlot })),
      net.handle('loot:equip', (a, from) => {
        const g = this.inv.gear(from || this.me);
        const uid = (a as { uid: string }).uid;
        if (g.guns.some((b) => b.uid === uid)) g.equipped = uid;
        this.sync(from || this.me);
        return null;
      }),
      net.onEvent('loot:dropSpawned', (p) => {
        const d = p as WorldDrop;
        this.drops.set(d.id, d);
        bus.emit('loot:dropSpawned', d);
      }),
      net.onEvent('loot:dropTaken', (p) => {
        const d = p as { id: string; by: string };
        this.drops.delete(d.id);
        bus.emit('loot:dropTaken', d);
      }),
      net.onEvent('loot:inventory', (p) => {
        const s = p as unknown as { playerId: string; save: LootSave };
        if (!net.isAuthority) this.inv.setState(s.save);
        bus.emit('loot:inventory', s);
      }),
      net.onEvent('loot:message', (p) => bus.emit('loot:message', p as { playerId: string; text: string })),
      // Sources.
      bus.on('enemies:enemyKilled', (e) => e.lootTable && this.roll(e.lootTable, [e.position.x, e.position.y, e.position.z], 1)),
      bus.on('dungeons:vaultOpened', (v) => {
        this.roll(v.lootTable, v.point, v.rolls);
        for (const x of v.extra) this.spawnDrop(x, 1 + Math.floor(this.rng() * 3), null, v.point);
      }),
      bus.on('loot:roll', (r) => this.roll(r.table, r.point, r.rolls ?? 1)),
      // Boss trophy for the crew (the loot table itself comes through loot:roll).
      bus.on('bosses:loot', (b) => { if (b.trophy && defs.has('item', b.trophy)) this.spawnDrop(b.trophy, 1, null, b.point); }),
      // Goon attack cleared: the bonus crate, and extra rolls for a clean sweep (nobody downed).
      bus.on('goons:reward', (r) => this.roll(r.lootTable, [r.at.x, r.at.y, r.at.z], r.reason === 'cleanSweep' ? 2 : 1)),
      bus.on('combat:salvageCache', (c) => {
        if (!net.isAuthority) return;
        const owner = c.ownerId.replace(/^pl:/, '');
        const mats = { ...c.materials, ...this.inv.takeMaterials(owner) };
        for (const [id, n] of Object.entries(mats)) if (n > 0 && defs.has('item', id)) this.spawnDrop(id, n, owner, c.point);
        this.sync(owner);
      }),
      bus.on('ship:destroyed', ({ holdLossFraction }) => {
        if (!net.isAuthority) return;
        const lost = this.inv.loseHold(holdLossFraction);
        if (lost.length) this.say('', `Lost from the hold: ${lost.map((s) => `${s.count} ${defs.get('item', s.item).name}`).join(', ')}`);
        this.syncAll();
      }),
    );
  }

  get me(): string {
    return net.isOnline ? net.selfId ?? 'local' : 'local';
  }

  /** Host: roll a table. Gear (individual) is rolled once per crew member; shared items once. */
  roll(table: string, point: [number, number, number], rolls = 1): void {
    if (!net.isAuthority || !defs.has('loot', table)) return;
    for (let r = 0; r < rolls; r++) {
      const shared = rollLoot(defs, table, this.rng);
      for (const d of shared) if (defs.get('item', d.item).drop === 'shared') this.spawnDrop(d.item, d.count, null, point);
      for (const pid of this.crew()) {
        for (const d of rollLoot(defs, table, this.rng)) if (defs.get('item', d.item).drop === 'individual') this.spawnDrop(d.item, d.count, pid, point);
      }
    }
  }

  spawnDrop(item: string, count: number, owner: string | null, p: [number, number, number]): void {
    if (!net.isAuthority) return;
    const a = this.rng() * Math.PI * 2, r = 0.5 + this.rng() * 1.5;
    const d: WorldDrop = { id: `drop${++this.seq}`, item, count, rarity: defs.get('item', item).rarity, owner, point: [p[0] + Math.cos(a) * r, p[1] + 0.4, p[2] + Math.sin(a) * r] };
    net.broadcast('loot:dropSpawned', d);
  }

  /** Client: try to pick up nearby drops I can see (call each step with my position). */
  autoPickup(pos: { x: number; y: number; z: number }): void {
    for (const d of this.drops.values()) {
      if (d.owner && d.owner !== this.me) continue;
      if (Math.hypot(d.point[0] - pos.x, d.point[1] - pos.y, d.point[2] - pos.z) > this.pickupRange) continue;
      if ((d as { pending?: boolean }).pending) continue;
      (d as { pending?: boolean }).pending = true;
      void net.hostCall('loot:pickup', { id: d.id }).catch(() => ((d as { pending?: boolean }).pending = false));
    }
  }

  private hostPickup(pid: string, id: string): Json {
    const d = this.drops.get(id);
    if (!d) return { ok: false };
    if (d.owner && d.owner !== pid) throw new Error('Not your drop');
    const pos = this.positionOf(pid);
    if (pos && Math.hypot(d.point[0] - pos.x, d.point[2] - pos.z) > this.pickupRange + 1.5) throw new Error('Too far');
    const def = defs.get('item', d.item);
    if (def.drop === 'shared') {
      Inventory.add(this.inv.hold, d.item, d.count);
      this.say('', `${d.count} ${def.name} to the ship hold`);
    } else {
      const res = this.inv.give(pid, d.item, d.count);
      if (res.overflow === d.count) throw new Error('Backpack full');
      if (res.upgrade) {
        const eff = UPGRADE_EFFECTS[res.upgrade];
        if (eff) bus.emit('loot:upgradeApplied', { playerId: pid, upgrade: res.upgrade, stat: eff.stat, amount: eff.amount });
        this.say(pid, `Permanent upgrade: ${def.name}`);
      } else this.say(pid, `${def.rarity === 'legendary' ? 'LEGENDARY ' : ''}${def.name}${d.count > 1 ? ` x${d.count}` : ''}`);
    }
    net.broadcast('loot:dropTaken', { id, by: pid });
    this.syncAll();
    return { ok: true };
  }

  private hostWorkbench(pid: string, a: { op: string; gun?: string; part?: string; slot?: GunPartSlot }): Json {
    const g = this.inv.gear(pid);
    let err: string | null = 'Unknown operation';
    if (a.op === 'attach' && a.gun && a.part) err = Workbench.attach(g, a.gun, a.part);
    if (a.op === 'detach' && a.gun && a.slot) err = Workbench.detach(g, a.gun, a.slot);
    if (a.op === 'craft' && a.part) err = Workbench.craft(g, { list: this.inv.hold }, a.part);
    if (err) throw new Error(err);
    this.syncAll();
    return { ok: true };
  }

  /** Client API for the workbench screen. */
  workbench(op: 'attach' | 'detach' | 'craft', args: { gun?: string; part?: string; slot?: GunPartSlot }): Promise<Json> {
    return net.hostCall('loot:workbench', { op, ...args });
  }
  equip(uid: string): Promise<Json> {
    return net.hostCall('loot:equip', { uid });
  }

  private say(playerId: string, text: string): void {
    net.broadcast('loot:message', { playerId, text });
  }
  private sync(_pid: string): void {
    this.syncAll();
  }
  /** Host: push inventories to everyone (small; fine for 6 players). */
  syncAll(): void {
    if (net.isAuthority) net.broadcast('loot:inventory', { playerId: '*', save: this.inv.getState() as unknown as Json });
  }

  getState(): LootSave {
    return this.inv.getState();
  }
  setState(s: LootSave): void {
    this.inv.setState(s);
    this.syncAll();
  }

  dispose(): void {
    this.offs.forEach((f) => f());
  }
}
