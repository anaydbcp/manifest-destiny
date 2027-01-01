import { bus } from '../core/EventBus';
import { GRID, PIECES, type ColonyState, type Piece, type PieceKind, type Raid, type RaidSource } from './types';

let nextId = 1;
const pid = (k: string) => `${k}-${Date.now().toString(36)}-${nextId++}`;

/**
 * One colony on a conquered planet: a grid of pieces around a core, storage, power, production,
 * stability and raids. Host-only simulation: `update(dt)` runs only while the host's world is
 * running, so nothing is produced while the world is offline.
 */
export class Colony {
  state: ColonyState;
  /** Native standing with the people of this planet, -100..100 (src/factions/ sets it). */
  reputation = 0;
  /** 0..100 pressure from pirates nearby (space encounters, tails). Decays over time. */
  piratePressure = 0;
  /** 0..100, spikes after a goon attack here. Decays over time. */
  goonHeat = 0;
  /** Recently destroyed defenses lower stability until rebuilt. */
  private brokenDefenses = 0;
  private accum: Record<string, number> = {};

  constructor(id: string, planet: string, name: string, state?: ColonyState) {
    this.state = state ?? {
      id, planet, name, status: 'active', pieces: [], storage: { 'mat.alloy': 20, 'mat.fiber': 10, 'mat.crystal': 6 },
      stability: 70, raid: null, crewHere: true, nextRaidIn: 360,
    };
    if (!state) this.addCore();
  }

  get id(): string {
    return this.state.id;
  }

  private addCore(): void {
    const c = Math.floor(GRID.cells / 2) - 1;
    this.state.pieces.push({ id: pid('core'), kind: 'core', cell: [c, c], rot: 0, hp: PIECES.core.hp });
  }

  core(): Piece | undefined {
    return this.state.pieces.find((p) => p.kind === 'core');
  }

  count(kind: PieceKind): number {
    return this.state.pieces.filter((p) => p.kind === kind).length;
  }

  get hasBeacon(): boolean {
    return this.state.status === 'active' && this.count('beacon') > 0;
  }

  // ---- power ----

  powerMade(): number {
    return this.state.pieces.reduce((a, p) => a + Math.max(0, PIECES[p.kind].power), 0);
  }
  powerUsed(): number {
    return this.state.pieces.reduce((a, p) => a + Math.max(0, -PIECES[p.kind].power), 0);
  }
  /** Share of demand that is met, 0..1. Production and turrets run at this fraction. */
  poweredFraction(): number {
    const used = this.powerUsed();
    return used <= 0 ? 1 : Math.min(1, this.powerMade() / used);
  }

  // ---- building ----

  /** Cells a piece would cover (rotation swaps the footprint). */
  footprint(kind: PieceKind, cell: [number, number], rot = 0): Array<[number, number]> {
    const [w, d] = PIECES[kind].size;
    const [sw, sd] = rot % 2 ? [d, w] : [w, d];
    const out: Array<[number, number]> = [];
    for (let x = 0; x < sw; x++) for (let z = 0; z < sd; z++) out.push([cell[0] + x, cell[1] + z]);
    return out;
  }

  occupied(): Set<string> {
    const s = new Set<string>();
    for (const p of this.state.pieces) for (const [x, z] of this.footprint(p.kind, p.cell, p.rot)) s.add(`${x},${z}`);
    return s;
  }

  canPlace(kind: PieceKind, cell: [number, number], rot = 0): string | null {
    if (this.state.status !== 'active') return 'colony has fallen';
    if (kind === 'core') return 'one core per colony';
    const occ = this.occupied();
    for (const [x, z] of this.footprint(kind, cell, rot)) {
      if (x < 0 || z < 0 || x >= GRID.cells || z >= GRID.cells) return 'outside the colony grid';
      if (occ.has(`${x},${z}`)) return 'space taken';
    }
    const def = PIECES[kind];
    if (def.power < 0 && this.powerMade() < this.powerUsed() - def.power) return 'not enough power (build a generator)';
    for (const [item, n] of Object.entries(def.cost)) if ((this.state.storage[item] ?? 0) < n) return `needs ${n} ${item}`;
    return null;
  }

  /** Pay from colony storage and place. Returns the piece, or null with a `building:refused` event. */
  place(kind: PieceKind, cell: [number, number], rot = 0): Piece | null {
    const why = this.canPlace(kind, cell, rot);
    if (why) {
      bus.emit('building:refused', { colony: this.id, reason: why });
      return null;
    }
    const def = PIECES[kind];
    for (const [item, n] of Object.entries(def.cost)) this.state.storage[item] -= n;
    const piece: Piece = { id: pid(kind), kind, cell, rot: rot % 4, hp: def.hp };
    this.state.pieces.push(piece);
    if (kind === 'turret' || kind === 'wall') this.brokenDefenses = Math.max(0, this.brokenDefenses - 1);
    bus.emit('building:placed', { colony: this.id, piece });
    bus.emit('building:goonPressure', { colony: this.id, amount: def.pressure });
    bus.emit('building:storage', { colony: this.id, storage: { ...this.state.storage } });
    if (kind === 'beacon' && this.count('beacon') === 1) bus.emit('building:beaconChanged', { colony: this.id, planet: this.state.planet, beacon: true });
    return piece;
  }

  /** Take a piece down and get half its cost back. */
  remove(pieceId: string): boolean {
    const i = this.state.pieces.findIndex((p) => p.id === pieceId);
    if (i < 0 || this.state.pieces[i].kind === 'core') return false;
    const [p] = this.state.pieces.splice(i, 1);
    for (const [item, n] of Object.entries(PIECES[p.kind].cost)) this.state.storage[item] = (this.state.storage[item] ?? 0) + Math.floor(n / 2);
    bus.emit('building:removed', { colony: this.id, pieceId });
    if (p.kind === 'beacon' && !this.count('beacon')) bus.emit('building:beaconChanged', { colony: this.id, planet: this.state.planet, beacon: false });
    return true;
  }

  deposit(items: Record<string, number>): void {
    for (const [k, n] of Object.entries(items)) this.state.storage[k] = (this.state.storage[k] ?? 0) + n;
    bus.emit('building:storage', { colony: this.id, storage: { ...this.state.storage } });
  }

  /** Take what you can of `items` out of storage (raids, the crew loading up). Returns what was taken. */
  withdraw(items: Record<string, number>): Record<string, number> {
    const got: Record<string, number> = {};
    for (const [k, n] of Object.entries(items)) {
      const take = Math.min(n, this.state.storage[k] ?? 0);
      if (take > 0) {
        this.state.storage[k] -= take;
        got[k] = take;
      }
    }
    bus.emit('building:storage', { colony: this.id, storage: { ...this.state.storage } });
    return got;
  }

  // ---- stability ----

  stabilityTarget(): number {
    const turrets = Math.min(4, this.count('turret'));
    const walls = Math.min(6, this.count('wall'));
    const rep = Math.max(-100, Math.min(100, this.reputation));
    const t = 60 + turrets * 5 + walls * 2 + this.count('habitat') * 2 + rep * 0.2 - this.piratePressure * 0.3 - this.goonHeat * 0.3 - this.brokenDefenses * 6 - (this.poweredFraction() < 1 ? 10 : 0);
    return Math.max(0, Math.min(100, t));
  }

  // ---- raids ----

  /** Start a raid warning now (the star map shows it). `eta` seconds until it hits. */
  warnRaid(source?: RaidSource, eta = 30): Raid | null {
    if (this.state.status !== 'active' || this.state.raid) return null;
    const src: RaidSource = source ?? (this.goonHeat > 40 ? 'goons' : this.reputation < -20 ? 'natives' : 'pirates');
    const size = this.state.pieces.length;
    const strength = Math.round(300 + size * 30 * (1.4 - this.state.stability / 100));
    const raid: Raid = { id: pid('raid'), source: src, strength, maxStrength: strength, dps: src === 'goons' ? 35 : src === 'natives' ? 22 : 28, eta };
    this.state.raid = raid;
    bus.emit('building:raidWarning', { colony: this.id, planet: this.state.planet, source: src, eta });
    return raid;
  }

  /** Damage one piece (raiders' shots in a PvP raid, explosions). Destroying the core makes the colony fall. */
  damagePiece(pieceId: string, amount: number): void {
    if (this.state.status !== 'active' || amount <= 0) return;
    const t = this.state.pieces.find((p) => p.id === pieceId);
    if (!t) return;
    t.hp -= amount;
    if (t.hp > 0) return;
    if (t.kind === 'core') return this.fall();
    this.state.pieces = this.state.pieces.filter((p) => p !== t);
    if (t.kind === 'turret' || t.kind === 'wall') this.brokenDefenses++;
    bus.emit('building:pieceDestroyed', { colony: this.id, pieceId: t.id, kind: t.kind });
    if (t.kind === 'beacon' && !this.count('beacon')) bus.emit('building:beaconChanged', { colony: this.id, planet: this.state.planet, beacon: false });
  }

  /** Crew damage to the raid (from real combat when the crew is here). */
  damageRaid(amount: number): void {
    const r = this.state.raid;
    if (r && r.eta <= 0) r.strength = Math.max(0, r.strength - amount);
  }

  /** Pieces raiders hit first: walls, then turrets, then the rest, the core last. */
  private raidTarget(): Piece | undefined {
    const order: PieceKind[] = ['wall', 'turret', 'generator', 'habitat', 'refinery', 'greenhouse', 'workbench', 'beacon', 'shipyard', 'core'];
    for (const k of order) {
      const p = this.state.pieces.find((x) => x.kind === k);
      if (p) return p;
    }
    return undefined;
  }

  private runRaid(dt: number): void {
    const r = this.state.raid!;
    if (r.eta > 0) {
      r.eta -= dt;
      if (r.eta <= 0) bus.emit('building:raidStarted', { colony: this.id, raid: { ...r } });
      return;
    }
    const pf = this.poweredFraction();
    const turretDps = this.state.pieces.filter((p) => p.kind === 'turret').length * (PIECES.turret.dps ?? 0) * pf;
    // While the crew is here, the fight itself (src/enemies/ raiders vs the crew) also calls damageRaid().
    r.strength = Math.max(0, r.strength - turretDps * dt);
    if (r.strength <= 0) return this.endRaid(true);
    // Raiders lose punch as they lose numbers.
    let dmg = r.dps * (0.4 + 0.6 * (r.strength / r.maxStrength)) * dt;
    while (dmg > 0) {
      const t = this.raidTarget();
      if (!t) break;
      const hit = Math.min(dmg, t.hp);
      t.hp -= hit;
      dmg -= hit;
      if (t.hp <= 0) {
        if (t.kind === 'core') return this.fall();
        this.state.pieces = this.state.pieces.filter((p) => p !== t);
        if (t.kind === 'turret' || t.kind === 'wall') this.brokenDefenses++;
        bus.emit('building:pieceDestroyed', { colony: this.id, pieceId: t.id, kind: t.kind });
        if (t.kind === 'beacon' && !this.count('beacon')) bus.emit('building:beaconChanged', { colony: this.id, planet: this.state.planet, beacon: false });
      }
    }
  }

  private endRaid(defended: boolean): void {
    const src = this.state.raid?.source ?? 'pirates';
    this.state.raid = null;
    this.state.nextRaidIn = this.raidInterval();
    if (defended) this.state.stability = Math.min(100, this.state.stability + 5);
    bus.emit('building:raidEnded', { colony: this.id, source: src, defended });
  }

  raidInterval(): number {
    return 180 + this.state.stability * 5;
  }

  /** Core destroyed: the colony falls and the planet returns to native control. */
  fall(): void {
    const s = this.state;
    const hadBeacon = this.count('beacon') > 0;
    const src = s.raid?.source ?? 'pirates';
    s.status = 'fallen';
    s.pieces = [];
    s.raid = null;
    for (const k of Object.keys(s.storage)) s.storage[k] = Math.floor(s.storage[k] / 2);
    if (hadBeacon) bus.emit('building:beaconChanged', { colony: this.id, planet: s.planet, beacon: false });
    bus.emit('building:raidEnded', { colony: this.id, source: src, defended: false });
    bus.emit('building:colonyFallen', { colony: this.id, planet: s.planet });
    bus.emit('building:retakeAvailable', { colony: this.id, planet: s.planet, minutes: 10 });
  }

  /** The retake chain is done: a fresh core, half stability, storage kept. */
  retake(): void {
    const s = this.state;
    if (s.status !== 'fallen') return;
    s.status = 'active';
    s.stability = 50;
    s.nextRaidIn = this.raidInterval();
    this.brokenDefenses = 0;
    this.addCore();
    bus.emit('building:colonyRetaken', { colony: this.id, planet: s.planet });
  }

  // ---- tick ----

  update(dt: number): void {
    const s = this.state;
    if (s.status !== 'active') return;
    // Production while powered.
    const pf = this.poweredFraction();
    let produced = false;
    for (const p of s.pieces) {
      const out = PIECES[p.kind].produces;
      if (!out) continue;
      for (const [item, perMin] of Object.entries(out)) {
        this.accum[item] = (this.accum[item] ?? 0) + (perMin / 60) * dt * pf;
        const whole = Math.floor(this.accum[item]);
        if (whole > 0) {
          this.accum[item] -= whole;
          s.storage[item] = (s.storage[item] ?? 0) + whole;
          produced = true;
        }
      }
    }
    if (produced) bus.emit('building:storage', { colony: this.id, storage: { ...s.storage } });
    // Stability drifts toward its target, 3 points a minute.
    const target = this.stabilityTarget();
    const before = Math.round(s.stability);
    s.stability += Math.sign(target - s.stability) * Math.min(Math.abs(target - s.stability), (3 / 60) * dt);
    if (Math.round(s.stability) !== before) bus.emit('building:stability', { colony: this.id, stability: Math.round(s.stability) });
    this.piratePressure = Math.max(0, this.piratePressure - dt * 0.05);
    this.goonHeat = Math.max(0, this.goonHeat - dt * 0.1);
    // Raids.
    if (s.raid) this.runRaid(dt);
    else {
      s.nextRaidIn -= dt;
      if (s.nextRaidIn <= 0) this.warnRaid();
    }
  }
}
