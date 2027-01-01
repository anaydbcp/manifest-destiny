import { bus } from '../core/EventBus';
import { defs } from '../data';
import { net, type Json } from '../net';
import { Colony } from './Colony';
import type { ColonyState, PieceKind } from './types';

/** Healing item the greenhouse grows (registered here so the loot and inventory code knows it). */
if (!defs.tryGet('item', 'item.heal-pack')) {
  defs.register('item', { id: 'item.heal-pack', name: 'Field Heal Pack', icon: 'icon.health', rarity: 'common', category: 'material', drop: 'shared', stackSize: 20, description: 'Grown in colony greenhouses. Restores health.' });
}

const PLANET_NAMES: Record<string, string> = { 'planet.thessa': 'Thessa', 'planet.obrun': 'Obrun', 'planet.kessrel': 'Kessrel' };

/**
 * All of the crew's colonies. Host-authoritative: clients build with `request(...)` (a hostCall),
 * and the host broadcasts colony state about once a second while anything changes.
 */
export class ColonyManager {
  readonly colonies = new Map<string, Colony>();
  private dirty = false;
  private syncT = 0;
  private offs: Array<() => void> = [];
  /** Host: takes a player's backpack materials for `depositRequest` (the game wires it to loot/). */
  takeMaterials: ((playerId: string) => Record<string, number>) | null = null;
  /** Host: raids owed by ships that tailed the crew and got away (seconds until the warning). */
  private tailRaids: Array<{ colony: string; t: number }> = [];

  constructor() {
    this.offs.push(
      bus.on('building:siteUnlocked', ({ planet, name }) => {
        if (!this.byPlanet(planet)) this.found(planet, name);
      }),
      // Conquest unlocks the colony site at the landing zone (host; clients get the colony state).
      bus.on('objectives:planetConquered', ({ planet }) => {
        if (net.isAuthority && !this.byPlanet(planet)) this.found(planet);
      }),
      bus.on('building:placed', () => (this.dirty = true)),
      bus.on('building:removed', () => (this.dirty = true)),
      bus.on('building:storage', () => (this.dirty = true)),
      bus.on('building:pieceDestroyed', () => (this.dirty = true)),
      bus.on('building:colonyFallen', () => (this.dirty = true)),
      bus.on('building:colonyRetaken', () => (this.dirty = true)),
      bus.on('building:raidWarning', () => (this.dirty = true)),
      // A player who joins mid-game gets the colonies on the next broadcast.
      bus.on('net:peerJoined', () => (this.dirty = true)),
      // A tail the crew ignored in space follows them home: their newest colony gets a pirate raid
      // a minute or two later.
      bus.on('space:tailEscaped', () => {
        if (!net.isAuthority) return;
        const target = this.newestActive();
        if (target) this.tailRaids.push({ colony: target.id, t: 60 + Math.random() * 60 });
      }),
    );
  }

  /** The most recently founded colony that is still standing. */
  newestActive(): Colony | undefined {
    let out: Colony | undefined;
    for (const c of this.colonies.values()) if (c.state.status === 'active') out = c;
    return out;
  }

  private stepTailRaids(dt: number): void {
    for (const r of [...this.tailRaids]) {
      r.t -= dt;
      if (r.t > 0) continue;
      const c = this.get(r.colony);
      if (!c || c.state.status !== 'active') {
        this.tailRaids.splice(this.tailRaids.indexOf(r), 1);
        continue;
      }
      // Busy with another raid: try again shortly.
      if (!c.warnRaid('pirates', 45)) {
        r.t = 15;
        continue;
      }
      this.tailRaids.splice(this.tailRaids.indexOf(r), 1);
      bus.emit('starmap:colonyWarning', { colony: c.id, warning: { kind: 'raid', text: 'Pirates followed your ship here. Raid in 45 s' } });
    }
  }

  /** Colony site at the landing zone, with its core. */
  found(planet: string, name?: string): Colony {
    const id = `colony.${planet.replace(/^planet\./, '')}`;
    const c = new Colony(id, planet, name ?? `${PLANET_NAMES[planet] ?? planet} Landing`);
    this.colonies.set(id, c);
    bus.emit('building:colonyFounded', { colony: id, planet, name: c.state.name });
    this.dirty = true;
    return c;
  }

  get(id: string): Colony | undefined {
    return this.colonies.get(id);
  }

  byPlanet(planet: string): Colony | undefined {
    for (const c of this.colonies.values()) if (c.state.planet === planet) return c;
    return undefined;
  }

  /** Active colonies with a beacon (for beacon fast travel on the star map). */
  beacons(): Colony[] {
    return [...this.colonies.values()].filter((c) => c.hasBeacon);
  }

  /** Tell colonies where the crew is, so turrets defend alone elsewhere. */
  setCrewPlanet(planet: string | null): void {
    for (const c of this.colonies.values()) c.state.crewHere = c.state.planet === planet;
  }

  /** Host: simulate every colony. Only runs while the host's world is running. */
  update(dt: number): void {
    if (!net.isAuthority) return;
    for (const c of this.colonies.values()) c.update(dt);
    this.stepTailRaids(dt);
    this.syncT -= dt;
    if (this.dirty && this.syncT <= 0) {
      this.syncT = 1;
      this.dirty = false;
      if (net.peerList?.length) {
        try {
          net.broadcast('building:state', this.getState() as unknown as Json);
        } catch {
          /* offline */
        }
      }
    }
  }

  /** Build from any client. */
  async request(colony: string, kind: PieceKind, cell: [number, number], rot = 0): Promise<boolean> {
    if (net.isAuthority) return !!this.get(colony)?.place(kind, cell, rot);
    const r = (await net.hostCall('building:place', { colony, kind, cell, rot })) as { ok?: boolean } | null;
    return !!r?.ok;
  }

  /** Remove a piece from any client (the host checks it). */
  async removeRequest(colony: string, piece: string): Promise<boolean> {
    if (net.isAuthority) return !!this.get(colony)?.remove(piece);
    const r = (await net.hostCall('building:remove', { colony, piece })) as { ok?: boolean } | null;
    return !!r?.ok;
  }

  /** Move this player's backpack materials into colony storage, from any client. */
  async depositRequest(colony: string): Promise<Record<string, number>> {
    const r = (await net.hostCall('building:deposit', { colony })) as { stored?: Record<string, number> } | null;
    return r?.stored ?? {};
  }

  attachNet(): () => void {
    const offs = [
      net.handle('building:place', (args) => {
        const a = (args ?? {}) as { colony?: string; kind?: PieceKind; cell?: [number, number]; rot?: number };
        const c = a.colony ? this.get(a.colony) : undefined;
        return { ok: !!(c && a.kind && a.cell && c.place(a.kind, a.cell, a.rot ?? 0)) };
      }),
      net.handle('building:remove', (args) => {
        const a = (args ?? {}) as { colony?: string; piece?: string };
        return { ok: !!(a.colony && a.piece && this.get(a.colony)?.remove(a.piece)) };
      }),
      net.handle('building:deposit', (args, from) => {
        const a = (args ?? {}) as { colony?: string };
        const c = a.colony ? this.get(a.colony) : undefined;
        if (!c || c.state.status !== 'active' || !this.takeMaterials) return { ok: false, stored: {} };
        const stored = this.takeMaterials(from || 'local');
        if (Object.keys(stored).length) c.deposit(stored);
        return { ok: true, stored };
      }),
      net.onEvent('building:state', (s) => {
        if (!net.isAuthority) this.setState(s);
      }),
    ];
    this.offs.push(...offs);
    return () => offs.forEach((o) => o());
  }

  getState(): { v: 1; colonies: Array<ColonyState & { reputation: number }> } {
    return { v: 1, colonies: [...this.colonies.values()].map((c) => ({ ...JSON.parse(JSON.stringify(c.state)), reputation: c.reputation })) };
  }

  setState(s: unknown): void {
    const v = s as ReturnType<ColonyManager['getState']> | null;
    if (!v || v.v !== 1) return;
    // Update colonies in place, so views holding a Colony keep seeing the live one.
    const keep = new Set<string>();
    for (const st of v.colonies) {
      const { reputation, ...state } = st;
      keep.add(state.id);
      const have = this.colonies.get(state.id);
      if (have) have.state = state as ColonyState;
      else this.colonies.set(state.id, new Colony(state.id, state.planet, state.name, state as ColonyState));
      this.colonies.get(state.id)!.reputation = reputation ?? 0;
    }
    for (const id of [...this.colonies.keys()]) if (!keep.has(id)) this.colonies.delete(id);
    bus.emit('building:synced', { colonies: [...keep] });
  }

  dispose(): void {
    this.offs.forEach((o) => o());
  }
}
