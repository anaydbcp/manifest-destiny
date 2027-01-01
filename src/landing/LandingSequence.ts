import * as THREE from 'three';
import { bus, mulberry32 } from '../core';
import { net, type Json } from '../net';
import { registerSaveable } from '../save';
import type {} from '../goons/events';
import type { ShipEntity } from '../ship';
import { STATIONS, type Seats, type StationId, type StationSystem } from '../ship/stations';
import { makeMinigame, NO_MINI_INPUT, type MiniInput, type Minigame } from './minigames';
import { RecoveryMission } from './RecoveryMission';
import { AUTO_SCORE, combine, EFFECTS, outcomeFor } from './scoring';
import type { SeatResult, SequenceKind, SequenceResult } from './types';

export const SEQUENCE_LENGTH = 16;
const GRACE = 3;
const CODE_LENGTH = 4;
const HOVER_HEIGHT = 40;
const ORBIT_HEIGHT = 90;

interface HostRun {
  id: number;
  kind: SequenceKind;
  seed: number;
  t: number;
  seats: Seats;
  code: number[];
  codeOk: boolean;
  submitted: Map<StationId, number>;
  from: THREE.Vector3;
}

interface LocalRun {
  id: number;
  kind: SequenceKind;
  station: StationId;
  game: Minigame;
  t: number;
  submitted: boolean;
}

export interface LandingState {
  landed: boolean;
  crashSite: [number, number, number] | null;
  recovery: ReturnType<RecoveryMission['getState']>;
}

export interface LandingOptions {
  /** Landing pad position on the planet surface (from planets/). */
  pad?: THREE.Vector3;
  /** Start landed (true) or hovering above the pad (false). */
  landed?: boolean;
}

/**
 * Landing and takeoff sequences. The host locks the six seats, every seated player plays their
 * seat's minigame at the same time, and the host combines the scores into Perfect, Rough,
 * Crash (landing) or Failed takeoff. A crash starts the recovery mission.
 */
export class LandingSequence {
  readonly recovery: RecoveryMission;
  readonly pad: THREE.Vector3;
  landed: boolean;
  crashSite: THREE.Vector3 | null = null;
  lastResult: SequenceResult | null = null;
  private host: HostRun | null = null;
  private rest = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
  local: LocalRun | null = null;
  private seq = 0;
  /** Multiplies autopilot seat scores (dev scene's hard mode uses 0.4 to test crashes solo). */
  autoScale = 1;
  private offs: Array<() => void> = [];

  constructor(readonly ship: ShipEntity, readonly stations: StationSystem, opts: LandingOptions = {}) {
    this.pad = opts.pad?.clone() ?? new THREE.Vector3(0, 0, 0);
    this.landed = false;
    this.recovery = new RecoveryMission(ship.sim);
    if (opts.landed) this.placeOnPad();
    this.offs.push(
      registerSaveable('landing', () => this.getState(), (st) => this.setState(st as LandingState)),
      bus.on('landing:recoveryComplete', () => { if (net.isAuthority) bus.emit('save:request', { reason: 'recovery complete' }); }),
      net.handle('landing:request', (a, from) => {
        const isHostItself = from === (net.selfId ?? '');
        if (!isHostItself && this.stations.seats.pilot !== from) throw new Error('Only the pilot or host can start this');
        const err = this.start((a as { kind: SequenceKind }).kind);
        if (err) throw new Error(err);
        return { ok: true };
      }),
      net.handle('landing:submit', (a, from) => {
        const h = this.host;
        const { id, station, score } = a as { id: number; station: StationId; score: number };
        if (!h || h.id !== id || h.seats[station] !== (from || 'local')) return null;
        h.submitted.set(station, Math.max(0, Math.min(1, Number(score) || 0)));
        return { ok: true };
      }),
      net.handle('landing:getCode', (a, from) => {
        const h = this.host;
        const who = from || 'local';
        if (!h || h.id !== (a as { id: number }).id || h.kind !== 'landing') return null;
        const navHere = h.seats.navigator === who;
        const gunnerAlone = h.seats.navigator === null && h.seats.topGunner === who;
        return navHere || gunnerAlone ? h.code : null;
      }),
      net.handle('landing:enterCode', (a, from) => {
        const h = this.host;
        const { id, entry } = a as { id: number; entry: number[] };
        if (!h || h.id !== id || h.seats.topGunner !== (from || 'local')) return { ok: false };
        const ok = Array.isArray(entry) && entry.length === h.code.length && entry.every((c, i) => c === h.code[i]);
        if (ok) h.codeOk = true;
        return { ok };
      }),
      net.onEvent('landing:start', (p) => this.onStart(p as { id: number; kind: SequenceKind; duration: number; seed: number; seats: Seats })),
      net.onEvent('landing:result', (p) => {
        const r = p as unknown as SequenceResult & { landed: boolean; crashSite: [number, number, number] | null };
        this.local = null;
        this.lastResult = r;
        this.landed = r.landed;
        this.crashSite = r.crashSite ? new THREE.Vector3(...r.crashSite) : null;
        const { landed: _l, crashSite: _c, ...result } = r;
        bus.emit('landing:result', result);
      }),
    );
  }

  get active(): boolean { return this.host !== null || this.local !== null; }
  /** Why takeoff isn't possible right now, or null. */
  takeoffBlocker(): string | null {
    if (!this.landed) return 'The ship is not on the ground';
    if (this.recovery.active) return 'Repair the ship first: recover every part';
    return null;
  }

  /** Pilot or host: ask the host to start a sequence. */
  request(kind: SequenceKind): Promise<Json> {
    return net.hostCall('landing:request', { kind });
  }

  /** Host: start a landing or takeoff. Returns an error message, or null when started. */
  start(kind: SequenceKind): string | null {
    if (!net.isAuthority) return 'Only the host can start this';
    if (this.host) return 'A sequence is already running';
    if (kind === 'landing' && this.landed) return 'Already landed';
    if (kind === 'takeoff') { const b = this.takeoffBlocker(); if (b) return b; }
    const seed = (Math.random() * 2 ** 31) >>> 0;
    const rng = mulberry32(seed ^ 0x5eed);
    const seats = structuredClone(this.stations.seats);
    this.host = {
      id: ++this.seq + Math.floor(Math.random() * 1000) * 1000, kind, seed, t: 0, seats,
      code: Array.from({ length: CODE_LENGTH }, () => Math.floor(rng() * 4)),
      // With no top gunner the code is entered automatically.
      codeOk: seats.topGunner === null,
      submitted: new Map(),
      from: this.ship.sim.pos.clone(),
    };
    this.stations.lockSeats();
    net.broadcast('landing:start', { id: this.host.id, kind, duration: SEQUENCE_LENGTH, seed, seats: seats as Json });
    return null;
  }

  /** Call every fixed step with this machine's minigame input. */
  update(dt: number, input: MiniInput = NO_MINI_INPUT): void {
    this.updateLocal(dt, input);
    if (net.isAuthority) this.updateHost(dt);
  }

  // ---- client ----------------------------------------------------------------------------
  private onStart(p: { id: number; kind: SequenceKind; duration: number; seed: number; seats: Seats }): void {
    bus.emit('landing:start', { id: p.id, kind: p.kind, duration: p.duration, seed: p.seed });
    const me = this.stations.me;
    const station = (STATIONS.find((s) => p.seats[s] === me) as StationId | undefined) ?? null;
    if (!station) { this.local = null; return; }
    const game = makeMinigame(station, p.kind, mulberry32(p.seed ^ STATIONS.indexOf(station) * 7919), p.duration);
    this.local = { id: p.id, kind: p.kind, station, game, t: 0, submitted: false };
    if (game.setCode) {
      void net.hostCall<number[] | null>('landing:getCode', { id: p.id }).then((code) => {
        if (code && this.local?.id === p.id) game.setCode?.(code as number[]);
      }).catch(() => undefined);
    }
  }

  private updateLocal(dt: number, input: MiniInput): void {
    const l = this.local;
    if (!l || l.submitted) return;
    l.t += dt;
    l.game.update(dt, input);
    const entry = l.game.takeCodeEntry?.();
    if (entry) {
      void net.hostCall<{ ok: boolean }>('landing:enterCode', { id: l.id, entry }).then((r) => {
        if (this.local?.id === l.id) l.game.codeResult?.(!!(r as { ok: boolean } | null)?.ok);
      }).catch(() => l.game.codeResult?.(false));
    }
    if (l.game.done || l.t >= SEQUENCE_LENGTH) {
      l.submitted = true;
      void net.hostCall('landing:submit', { id: l.id, station: l.station, score: l.game.score }).catch(() => undefined);
    }
  }

  // ---- host ------------------------------------------------------------------------------
  private updateHost(dt: number): void {
    const h = this.host;
    if (!h) {
      // On the ground the ship stays put whatever the pilot does.
      if (this.landed) this.pinTo(this.rest.pos, this.rest.quat);
      return;
    }
    h.t += dt;
    const k = Math.min(1, h.t / SEQUENCE_LENGTH);
    const sim = this.ship.sim;
    sim.vel.set(0, 0, 0);
    sim.ang.set(0, 0, 0);
    if (h.kind === 'landing') {
      // Descend from where the ship was to just above the pad.
      const target = this.pad.clone().add(new THREE.Vector3(0, 2, 0));
      sim.pos.copy(h.from).lerp(target, easeInOut(k));
      sim.quat.slerp(new THREE.Quaternion(), Math.min(1, dt * 2));
    } else {
      sim.pos.copy(this.pad).add(new THREE.Vector3(0, 2 + Math.sin(h.t * 30) * 0.05 * k, 0));
    }
    const occupied = STATIONS.filter((s) => h.seats[s] !== null);
    const allIn = occupied.every((s) => h.submitted.has(s));
    if (h.t >= SEQUENCE_LENGTH + GRACE || (allIn && h.t > 1)) this.finish();
  }

  private finish(): void {
    const h = this.host!;
    this.host = null;
    const seats: SeatResult[] = STATIONS.map((s) => {
      const player = h.seats[s] ?? null;
      if (player === null) return { station: s, player, score: AUTO_SCORE[s] * this.autoScale, auto: true };
      let score = h.submitted.get(s) ?? 0.2;
      if (h.kind === 'landing' && s === 'navigator') score = h.codeOk ? 1 : 0.25;
      if (h.kind === 'landing' && s === 'topGunner') score = 0.5 * (h.codeOk ? 1 : 0) + 0.5 * score;
      return { station: s, player, score: Math.round(score * 100) / 100, auto: false };
    });
    const combined = Math.round(combine(seats) * 100) / 100;
    const outcome = outcomeFor(h.kind, combined);
    const sim = this.ship.sim;
    const fx = EFFECTS[outcome];
    const fuelDelta = fx.fuel >= 0 ? fx.fuel * sim.stats.maxFuel : -Math.min(sim.stats.fuel, -fx.fuel * sim.stats.maxFuel);
    if (fuelDelta) sim.addFuel(fuelDelta);
    if (fx.hull) sim.damage(fx.hull, outcome === 'crash' ? 'engine' : undefined);

    const rng = mulberry32(h.seed);
    let crashSite: THREE.Vector3 | null = null;
    if (outcome === 'crash') {
      const a = rng() * Math.PI * 2;
      crashSite = this.pad.clone().add(new THREE.Vector3(Math.cos(a) * 30, 0, Math.sin(a) * 30));
      sim.pos.copy(crashSite).add(new THREE.Vector3(0, 1, 0));
      sim.quat.setFromEuler(new THREE.Euler(0.35, rng() * Math.PI * 2, 0.25));
      this.landed = true;
      this.recovery.start(crashSite, h.seed);
      bus.emit('goons:force', { trigger: 'crash', at: vec(crashSite) });
    } else if (h.kind === 'landing') {
      sim.pos.copy(this.pad).add(new THREE.Vector3(0, 2, 0));
      sim.quat.identity();
      this.landed = true;
      bus.emit('goons:landed', {});
      if (outcome === 'rough') bus.emit('goons:pressure', { amount: 10, reason: 'loud', at: vec(this.pad) });
    } else if (outcome === 'failedTakeoff') {
      sim.pos.copy(this.pad).add(new THREE.Vector3(0, 2, 0));
      this.landed = true;
      bus.emit('goons:pressure', { amount: 25, reason: 'loud', at: vec(this.pad) });
    } else {
      sim.pos.copy(this.pad).add(new THREE.Vector3(0, ORBIT_HEIGHT, 0));
      sim.quat.identity();
      this.landed = false;
      this.crashSite = null;
    }
    if (crashSite) this.crashSite = crashSite;
    this.rest.pos.copy(sim.pos);
    this.rest.quat.copy(sim.quat);
    this.stations.unlockSeats();
    const result: SequenceResult = { id: h.id, kind: h.kind, outcome, combined, seats, fuelDelta: Math.round(fuelDelta * 10) / 10, hullDamage: fx.hull };
    net.broadcast('landing:result', { ...result, landed: this.landed, crashSite: this.crashSite ? round(this.crashSite) : null } as unknown as Json);
    // save/ autosaves after landing and takeoff (host only).
    bus.emit('save:request', { reason: `${h.kind} ${outcome}` });
  }

  private pinTo(pos: THREE.Vector3, quat: THREE.Quaternion): void {
    const sim = this.ship.sim;
    sim.pos.copy(pos);
    sim.quat.copy(quat);
    sim.vel.set(0, 0, 0);
    sim.ang.set(0, 0, 0);
  }

  /** Host: put the ship on the pad (starting a planet landed, or after loading a save). */
  placeOnPad(): void {
    if (!net.isAuthority) return;
    this.rest.pos.copy(this.pad).add(new THREE.Vector3(0, 2, 0));
    this.rest.quat.identity();
    this.pinTo(this.rest.pos, this.rest.quat);
    this.landed = true;
  }

  /** Put the ship back above the pad (dev scene and starmap arrival). */
  hover(): void {
    if (!net.isAuthority || this.host) return;
    this.ship.sim.pos.copy(this.pad).add(new THREE.Vector3(0, HOVER_HEIGHT, 0));
    this.ship.sim.quat.identity();
    this.landed = false;
  }

  /** Save hook, registered with save/ as `landing`. */
  getState(): LandingState {
    return { landed: this.landed, crashSite: this.crashSite ? round(this.crashSite) : null, recovery: this.recovery.getState() };
  }
  setState(s: LandingState | null | undefined): void {
    if (!s) { this.crashSite = null; this.recovery.setState({ active: false, done: false, camp: null, parts: [] }); return; }
    this.landed = s.landed;
    this.crashSite = s.crashSite ? new THREE.Vector3(...s.crashSite) : null;
    this.rest.pos.copy(this.crashSite ?? this.pad).add(new THREE.Vector3(0, this.crashSite ? 1 : 2, 0));
    this.rest.quat.copy(this.ship.sim.quat);
    this.recovery.setState(s.recovery);
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.recovery.dispose();
  }
}

function easeInOut(t: number): number { return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; }
function vec(v: THREE.Vector3): { x: number; y: number; z: number } { return { x: v.x, y: v.y, z: v.z }; }
function round(v: THREE.Vector3): [number, number, number] {
  return [Math.round(v.x * 100) / 100, Math.round(v.y * 100) / 100, Math.round(v.z * 100) / 100];
}
