import { bus } from '../core/EventBus';
import { net, type Json } from '../net';
import { BEACON_FUEL_FRACTION, SECTOR_NODES, SECTOR_ROUTES, ZONES } from './sector';
import type { ColonyInfo, EncounterKind, RouteMode, SectorNode, SectorRoute, StarMapSave, TravelLeg, TravelPhase, TripPlan, ZoneKind } from './types';

/** What the travel flow calls at each step. The game wires these to src/landing, src/ship, src/space and src/planets. */
export interface TravelHandlers {
  /** Takeoff minigame from the current node. Resolve false on a failed takeoff (the trip stops). */
  takeoff(trip: TripPlan): Promise<boolean>;
  /** Fly one leg. Called with the encounter rolled for it ('none' for a quiet leg). */
  flyLeg(leg: TravelLeg, index: number, trip: TripPlan): Promise<void>;
  /** Run an encounter. Resolve 'lost' if the ship was destroyed (the trip stops). */
  encounter(kind: EncounterKind, leg: TravelLeg, trip: TripPlan): Promise<'won' | 'fled' | 'avoided' | 'lost'>;
  /** Landing minigame at the destination. */
  land(node: SectorNode, trip: TripPlan): Promise<boolean>;
  /** Load the planet scene (src/planets/). */
  loadPlanet(node: SectorNode, seed: number): Promise<void>;
  /** Fuel in the ship, and spending it. */
  fuel(): number;
  spendFuel(amount: number): void;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Stand-ins used until the real systems are wired: short timers, the encounter is "won". */
export function stubHandlers(opts: { ms?: number; fuel?: { value: number } } = {}): TravelHandlers {
  const ms = opts.ms ?? 1200;
  const tank = opts.fuel ?? { value: 100 };
  return {
    takeoff: () => wait(ms).then(() => true),
    flyLeg: () => wait(ms),
    encounter: () => wait(ms).then(() => 'won' as const),
    land: () => wait(ms).then(() => true),
    loadPlanet: () => wait(ms / 2),
    fuel: () => tank.value,
    spendFuel: (n) => {
      tank.value = Math.max(0, tank.value - n);
    },
  };
}

/** Small seeded RNG so every client rolls the same encounters from the host's seed. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rollEncounter(zone: ZoneKind, r: () => number): EncounterKind {
  const z = ZONES[zone];
  if (r() >= z.encounterChance) return 'none';
  const entries = Object.entries(z.encounterWeights) as Array<[EncounterKind, number]>;
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let x = r() * total;
  for (const [k, w] of entries) if ((x -= w) <= 0) return k;
  return entries[entries.length - 1]?.[0] ?? 'none';
}

/**
 * The sector map: where the crew is, what's conquered, colonies and beacons, route planning,
 * and the travel flow (takeoff → legs with encounters → arrival → landing → planet load).
 * Host-authoritative: clients ask with `request(...)`, the host runs the trip and broadcasts state.
 */
export class StarMap {
  readonly nodes = new Map<string, SectorNode>(SECTOR_NODES.map((n) => [n.id, n]));
  readonly routes: SectorRoute[] = SECTOR_ROUTES;
  at = 'relay';
  visited = new Set<string>(['relay']);
  conquered = new Set<string>();
  colonies: ColonyInfo[] = [];
  seed = 1;
  phase: TravelPhase = 'idle';
  trip: TripPlan | null = null;
  leg = 0;
  handlers: TravelHandlers = stubHandlers();
  private offs: Array<() => void> = [];

  constructor() {
    this.offs.push(
      bus.on('starmap:conquered', ({ planet }) => this.markConquered(planet)),
      // Finishing a planet's objective chain (objectives/ relays it to every machine).
      bus.on('objectives:planetConquered', ({ planet }) => this.markConquered(planet)),
      bus.on('starmap:colonyFounded', ({ colony }) => this.addColony(colony)),
      bus.on('starmap:colonyWarning', ({ colony, warning }) => this.warnColony(colony, warning.kind, warning.text)),
    );
  }

  /** Wire into the room: host answers travel requests, clients mirror state. Call once after net connects. */
  attachNet(): () => void {
    const offs = [
      net.handle('starmap:travel', async (args) => {
        const a = (args ?? {}) as { to?: string; mode?: RouteMode | 'beacon' };
        if (!a.to) return { ok: false, reason: 'no destination' };
        return (await this.travel(a.to, a.mode ?? 'cheapest')) as unknown as Json;
      }),
      net.onEvent('starmap:state', (p) => {
        if (!net.isAuthority) this.applyRemote(p as unknown as StarMapSave & { phase: TravelPhase; trip: TripPlan | null; leg: number });
      }),
    ];
    return () => offs.forEach((o) => o());
  }

  // ---- map state ----

  node(id: string): SectorNode {
    const n = this.nodes.get(id);
    if (!n) throw new Error(`[starmap] unknown node ${id}`);
    return n;
  }

  neighbors(id: string): Array<{ node: string; route: SectorRoute }> {
    return this.routes.filter((r) => r.a === id || r.b === id).map((r) => ({ node: r.a === id ? r.b : r.a, route: r }));
  }

  legFuel(r: SectorRoute): number {
    return Math.round(r.distance * ZONES[r.zone].fuelPerUnit * 10) / 10;
  }

  hasBeacon(id: string): boolean {
    return !!this.nodes.get(id)?.beacon || this.colonies.some((c) => c.node === id && c.beacon);
  }

  colonyAt(id: string): ColonyInfo | undefined {
    return this.colonies.find((c) => c.node === id);
  }

  markConquered(planet: string): void {
    const node = SECTOR_NODES.find((n) => n.planet === planet || n.id === planet);
    if (!node || this.conquered.has(node.id)) return;
    this.conquered.add(node.id);
    this.changed();
  }

  addColony(c: ColonyInfo): void {
    this.colonies = this.colonies.filter((x) => x.id !== c.id).concat({ ...c, warnings: [...(c.warnings ?? [])] });
    this.changed();
  }

  warnColony(colonyId: string, kind: 'raid' | 'request', text: string): void {
    const c = this.colonies.find((x) => x.id === colonyId || x.node === colonyId);
    if (!c) return;
    c.warnings.push({ kind, text, at: Date.now() });
    if (c.warnings.length > 5) c.warnings.shift();
    this.changed();
  }

  clearWarnings(colonyId: string): void {
    const c = this.colonies.find((x) => x.id === colonyId || x.node === colonyId);
    if (c && c.warnings.length) {
      c.warnings = [];
      this.changed();
    }
  }

  // ---- planning ----

  /** Dijkstra over the routes. 'cheapest' minimizes fuel, 'safest' adds each zone's risk. */
  plan(to: string, mode: RouteMode = 'cheapest', from = this.at): TripPlan | null {
    if (from === to || !this.nodes.has(to)) return null;
    const dist = new Map<string, number>([[from, 0]]);
    const prev = new Map<string, SectorRoute>();
    const open = new Set<string>([from]);
    while (open.size) {
      let cur = '';
      let best = Infinity;
      for (const id of open) if ((dist.get(id) ?? Infinity) < best) (best = dist.get(id)!), (cur = id);
      open.delete(cur);
      if (cur === to) break;
      for (const { node, route } of this.neighbors(cur)) {
        const cost = best + this.legFuel(route) + (mode === 'safest' ? ZONES[route.zone].risk : 0);
        if (cost < (dist.get(node) ?? Infinity)) {
          dist.set(node, cost);
          prev.set(node, route);
          open.add(node);
        }
      }
    }
    if (!prev.has(to)) return null;
    const legs: TravelLeg[] = [];
    let cur = to;
    while (cur !== from) {
      const r = prev.get(cur)!;
      const other = r.a === cur ? r.b : r.a;
      legs.unshift({ from: other, to: cur, zone: r.zone, fuel: this.legFuel(r), encounter: 'none' });
      cur = other;
    }
    return { from, to, mode, legs, fuel: Math.round(legs.reduce((a, l) => a + l.fuel, 0) * 10) / 10 };
  }

  /** Beacon fast travel: both ends need a beacon; no encounters; a fraction of the cheapest fuel. */
  planBeacon(to: string, from = this.at): TripPlan | null {
    if (!this.hasBeacon(from) || !this.hasBeacon(to)) return null;
    const base = this.plan(to, 'cheapest', from);
    if (!base) return null;
    const fuel = Math.round(base.fuel * BEACON_FUEL_FRACTION * 10) / 10;
    return { from, to, mode: 'beacon', legs: [{ from, to, zone: 'safe', fuel, encounter: 'none' }], fuel };
  }

  // ---- travel ----

  /** Ask the host to travel (works for clients and the host). */
  request(to: string, mode: RouteMode | 'beacon' = 'cheapest'): Promise<{ ok: boolean; reason?: string }> {
    if (net.isAuthority) return this.travel(to, mode);
    return net.hostCall('starmap:travel', { to, mode }) as Promise<{ ok: boolean; reason?: string }>;
  }

  /** Host: run a whole trip. Resolves when the planet is loaded or the trip fails. */
  async travel(to: string, mode: RouteMode | 'beacon' = 'cheapest'): Promise<{ ok: boolean; reason?: string }> {
    if (this.phase !== 'idle' && this.phase !== 'done' && this.phase !== 'failed') return this.fail('already travelling');
    const trip = mode === 'beacon' ? this.planBeacon(to) : this.plan(to, mode);
    if (!trip) return this.fail(mode === 'beacon' ? 'no beacon at one end' : 'no route');
    if (this.handlers.fuel() < trip.fuel) return this.fail(`needs ${trip.fuel} fuel`);
    const r = rng(this.seed++);
    for (const leg of trip.legs) leg.encounter = mode === 'beacon' ? 'none' : rollEncounter(leg.zone, r);
    this.trip = trip;
    this.leg = 0;
    bus.emit('starmap:travelStarted', { trip });
    const h = this.handlers;
    const from = this.node(trip.from);

    if (mode === 'beacon') {
      bus.emit('starmap:fastTravel', { from: trip.from, to: trip.to, fuel: trip.fuel });
      this.setPhase('flight');
      h.spendFuel(trip.fuel);
      await h.flyLeg(trip.legs[0], 0, trip);
    } else {
      if (from.kind === 'planet' || from.kind === 'colony') {
        this.setPhase('takeoff');
        if (!(await h.takeoff(trip))) return this.fail('takeoff failed');
      }
      for (let i = 0; i < trip.legs.length; i++) {
        const leg = trip.legs[i];
        this.leg = i;
        this.setPhase('flight');
        const z = ZONES[leg.zone];
        bus.emit('starmap:zoneEntered', { zone: leg.zone, weights: z.encounterWeights, radarJammed: z.radarJammed, leg });
        h.spendFuel(leg.fuel);
        await h.flyLeg(leg, i, trip);
        if (leg.encounter !== 'none') {
          this.setPhase('encounter');
          bus.emit('starmap:encounter', { kind: leg.encounter, zone: leg.zone, leg });
          const outcome = await h.encounter(leg.encounter, leg, trip);
          bus.emit('starmap:encounterResolved', { kind: leg.encounter, outcome });
          if (outcome === 'lost') return this.fail('ship lost');
        }
        this.visited.add(leg.to);
        this.at = leg.to;
      }
    }
    this.at = trip.to;
    this.visited.add(trip.to);
    const dest = this.node(trip.to);
    this.setPhase('arrival');
    bus.emit('starmap:arrived', { node: dest.id, planet: dest.planet });
    if (dest.planet) {
      this.setPhase('landing');
      if (!(await h.land(dest, trip))) return this.fail('landing failed');
      this.setPhase('loading');
      const seed = this.seed * 7919 + dest.id.length;
      bus.emit('starmap:loadPlanet', { node: dest.id, planet: dest.planet, seed });
      await h.loadPlanet(dest, seed);
    }
    this.setPhase('done');
    return { ok: true };
  }

  private fail(reason: string): { ok: false; reason: string } {
    if (this.trip) this.setPhase('failed');
    bus.emit('starmap:travelFailed', { reason });
    return { ok: false, reason };
  }

  private setPhase(p: TravelPhase): void {
    this.phase = p;
    bus.emit('starmap:phase', { phase: p, trip: this.trip, leg: this.leg });
    this.changed();
  }

  private changed(): void {
    bus.emit('starmap:changed', { at: this.at });
    if (net.isAuthority && net.peerList?.length) {
      try {
        net.broadcast('starmap:state', { ...this.getState(), phase: this.phase, trip: this.trip, leg: this.leg } as unknown as Json);
      } catch {
        /* offline */
      }
    }
  }

  private applyRemote(s: StarMapSave & { phase: TravelPhase; trip: TripPlan | null; leg: number }): void {
    this.setState(s);
    this.phase = s.phase;
    this.trip = s.trip;
    this.leg = s.leg;
    bus.emit('starmap:phase', { phase: s.phase, trip: s.trip, leg: s.leg });
  }

  // ---- save ----

  getState(): StarMapSave {
    return { v: 1, at: this.at, visited: [...this.visited], conquered: [...this.conquered], colonies: this.colonies.map((c) => ({ ...c, warnings: [...c.warnings] })), seed: this.seed };
  }

  setState(s: unknown): void {
    const v = s as Partial<StarMapSave> | null;
    if (!v || v.v !== 1) return;
    if (v.at && this.nodes.has(v.at)) this.at = v.at;
    this.visited = new Set(v.visited ?? [this.at]);
    this.conquered = new Set(v.conquered ?? []);
    this.colonies = (v.colonies ?? []).map((c) => ({ ...c, warnings: [...(c.warnings ?? [])] }));
    this.seed = v.seed ?? 1;
    bus.emit('starmap:changed', { at: this.at });
  }

  dispose(): void {
    this.offs.forEach((o) => o());
  }
}
