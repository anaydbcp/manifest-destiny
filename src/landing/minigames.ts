import type { StationId } from '../ship/stations';
import { CODE_SYMBOLS, type SequenceKind } from './types';

/** One frame of local input for a seat minigame. */
export interface MiniInput {
  /** -1 (A held), +1 (D held) or 0. */
  steer: number;
  /** Space pressed this frame. */
  action: boolean;
  /** Lane key pressed this frame: 0 (J), 1 (K), 2 (L). */
  lane: number | null;
  /** Code key pressed this frame: 0..3 (keys 1..4). */
  digit: number | null;
}
export const NO_MINI_INPUT: MiniInput = { steer: 0, action: false, lane: null, digit: null };

/** What the panel draws. Every field is optional; the panel shows what's there. */
export interface MiniView {
  title: string;
  hint: string;
  /** Sweeping marker with a green zone (0..1). */
  bar?: { pos: number; zoneStart: number; zoneWidth: number };
  /** Needle that must stay inside a band (0..1). */
  band?: { needle: number; center: number; width: number };
  /** Reaction lanes: which lane has a live target. */
  lanes?: boolean[];
  /** Code shown to the navigator, or typed so far by the top gunner. */
  code?: string;
  entry?: string;
  status?: string;
}

export interface Minigame {
  readonly station: StationId;
  update(dt: number, input: MiniInput): void;
  /** 0..1 so far (final when done). */
  readonly score: number;
  readonly done: boolean;
  view(): MiniView;
  /** Top gunner only: code typed, ready to send to the host. */
  takeCodeEntry?(): number[] | null;
  /** Top gunner only: the host's answer to the code. */
  codeResult?(ok: boolean): void;
  /** Navigator / top gunner: the code from the host. */
  setCode?(code: number[]): void;
}

type Rng = () => number;

/** Stop a sweeping marker in the green zone `need` times. Misses cost a little. */
export class TimingGame implements Minigame {
  private t = 0;
  hits = 0;
  misses = 0;
  private zoneStart: number;
  constructor(readonly station: StationId, private title: string, private hint: string, private rng: Rng,
    private need = 3, private speed = 0.9, private zoneWidth = 0.18, private maxPresses = 7) {
    this.zoneStart = this.newZone();
  }
  private newZone(): number { return 0.1 + this.rng() * (0.8 - this.zoneWidth); }
  get pos(): number { const x = this.t % 2; return x < 1 ? x : 2 - x; }
  get done(): boolean { return this.hits >= this.need || this.hits + this.misses >= this.maxPresses; }
  get score(): number { return Math.max(0, Math.min(1, this.hits / this.need - this.misses * 0.1)); }
  update(dt: number, i: MiniInput): void {
    if (this.done) return;
    this.t += dt * this.speed * (1 + this.hits * 0.25);
    if (!i.action) return;
    const p = this.pos;
    if (p >= this.zoneStart && p <= this.zoneStart + this.zoneWidth) { this.hits++; this.zoneStart = this.newZone(); }
    else this.misses++;
  }
  view(): MiniView {
    return { title: this.title, hint: this.hint, bar: { pos: this.pos, zoneStart: this.zoneStart, zoneWidth: this.zoneWidth }, status: `${this.hits}/${this.need} · misses ${this.misses}` };
  }
}

/** Keep a drifting needle inside a moving band with A/D. Score = fraction of time inside. */
export class BalanceGame implements Minigame {
  private t = 0;
  private inside = 0;
  needle = 0.5;
  private drift = 0;
  constructor(readonly station: StationId, private title: string, private hint: string, private rng: Rng,
    readonly length = 14, private width = 0.22, private bandSpeed = 0.5) {}
  get center(): number { return 0.5 + Math.sin(this.t * this.bandSpeed * 2) * 0.28; }
  get done(): boolean { return this.t >= this.length; }
  get score(): number { return this.t > 0 ? Math.min(1, (this.inside / Math.min(this.t, this.length)) * 1.1) : 0; }
  update(dt: number, i: MiniInput): void {
    if (this.done) return;
    this.t += dt;
    this.drift += (this.rng() - 0.5) * dt * 2.4;
    this.drift *= Math.exp(-dt * 0.8);
    this.needle = Math.max(0, Math.min(1, this.needle + (this.drift + i.steer * 0.55) * dt));
    if (Math.abs(this.needle - this.center) <= this.width / 2) this.inside += dt;
  }
  view(): MiniView {
    return { title: this.title, hint: this.hint, band: { needle: this.needle, center: this.center, width: this.width }, status: `${Math.round(this.score * 100)}%` };
  }
}

/** Targets pop up in one of three lanes; press that lane's key before it closes. */
export class LanesGame implements Minigame {
  private t = 0;
  private next = 0.8;
  private live: Array<number | null> = [null, null, null];
  spawned = 0;
  hits = 0;
  private wrong = 0;
  constructor(readonly station: StationId, private title: string, private hint: string, private rng: Rng,
    readonly length = 14, private window = 1.3, private every = 1.1) {}
  get done(): boolean { return this.t >= this.length && this.live.every((l) => l === null); }
  get score(): number {
    if (this.spawned === 0) return this.t >= this.length ? 1 : 0;
    return Math.max(0, Math.min(1, this.hits / this.spawned - this.wrong * 0.05));
  }
  update(dt: number, i: MiniInput): void {
    if (this.done) return;
    this.t += dt;
    for (let k = 0; k < 3; k++) {
      const v = this.live[k];
      if (v !== null && v !== undefined) this.live[k] = v - dt > 0 ? v - dt : null;
    }
    this.next -= dt;
    if (this.next <= 0 && this.t < this.length) {
      this.next = this.every * (0.7 + this.rng() * 0.6);
      const free = [0, 1, 2].filter((k) => this.live[k] === null);
      if (free.length) { this.live[free[Math.floor(this.rng() * free.length)]!] = this.window; this.spawned++; }
    }
    if (i.lane !== null) {
      if (this.live[i.lane] !== null) { this.live[i.lane] = null; this.hits++; }
      else this.wrong++;
    }
  }
  view(): MiniView {
    return { title: this.title, hint: this.hint, lanes: this.live.map((l) => l !== null), status: `${this.hits}/${this.spawned}` };
  }
}

/** Navigator: shows the pad code. Their score is decided by the host from the top gunner's entry. */
export class ReadCodeGame implements Minigame {
  code: number[] | null = null;
  private t = 0;
  constructor(readonly station: StationId, private title: string, private hint: string, readonly length = 14) {}
  setCode(code: number[]): void { this.code = code; }
  get done(): boolean { return this.t >= this.length; }
  get score(): number { return 1; }
  update(dt: number): void { this.t += dt; }
  view(): MiniView {
    return { title: this.title, hint: this.hint, code: this.code ? this.code.map((c) => CODE_SYMBOLS[c]).join(' ') : 'Waiting for the pad…' };
  }
}

/** Top gunner: type the code the navigator reads out (keys 1..4), then shoot debris (lanes). */
export class EnterCodeGame implements Minigame {
  entry: number[] = [];
  private sent = false;
  codeOk: boolean | null = null;
  shown: number[] | null = null;
  private tries = 0;
  readonly debris: LanesGame;
  constructor(readonly station: StationId, rng: Rng, readonly codeLength = 4, length = 14) {
    this.debris = new LanesGame(station, 'Debris', 'J / K / L shoot debris in each lane', rng, length, 1.2, 1.3);
  }
  /** When the navigator seat is empty the code is sent straight to this seat. */
  setCode(code: number[]): void { this.shown = code; }
  get done(): boolean { return this.codeOk !== null && this.debris.done; }
  /** The code share is added by the host; this is the debris part only. */
  get score(): number { return this.debris.score; }
  update(dt: number, i: MiniInput): void {
    if (this.codeOk === null && i.digit !== null && !this.sent && this.entry.length < this.codeLength) this.entry.push(i.digit);
    if (this.codeOk !== null) this.debris.update(dt, i);
  }
  takeCodeEntry(): number[] | null {
    if (this.sent || this.entry.length < this.codeLength) return null;
    this.sent = true;
    this.tries++;
    return [...this.entry];
  }
  codeResult(ok: boolean): void {
    this.sent = false;
    this.entry = [];
    // One retry, then move on to the debris.
    this.codeOk = ok ? true : this.tries >= 2 ? false : null;
  }
  view(): MiniView {
    if (this.codeOk === null) {
      return {
        title: 'Pad code', hint: this.shown ? 'Type the code with 1 ▲ · 2 ● · 3 ■ · 4 ◆' : 'Listen to the navigator, type it with 1 ▲ · 2 ● · 3 ■ · 4 ◆',
        code: this.shown ? this.shown.map((c) => CODE_SYMBOLS[c]).join(' ') : undefined,
        entry: this.entry.map((c) => CODE_SYMBOLS[c]).join(' ') || '_', status: this.tries ? 'Wrong code, one more try' : undefined,
      };
    }
    const v = this.debris.view();
    return { ...v, status: `${this.codeOk ? 'Code OK' : 'Code failed'} · ${v.status}` };
  }
}

/** Builds the seat's minigame for a landing or takeoff. */
export function makeMinigame(station: StationId, kind: SequenceKind, rng: Rng, length: number): Minigame {
  const L = kind === 'landing';
  switch (station) {
    case 'pilot':
      return L ? new TimingGame(station, 'Alignment', 'Space: stop the marker in the green zone 3 times', rng, 3, 0.9)
        : new TimingGame(station, 'Launch timing', 'Space: launch when the marker is in the green', rng, 1, 1.4, 0.14, 3);
    case 'engineer':
      return L ? new BalanceGame(station, 'Thrust balance', 'A / D: keep the needle in the moving band', rng, length)
        : new TimingGame(station, 'Pressure release', 'Space: vent when pressure is in the green', rng, 2, 1.1, 0.16, 4);
    case 'navigator':
      return L ? new ReadCodeGame(station, 'Pad code', 'Read this code out to your top gunner', length)
        : new TimingGame(station, 'Exit window', 'Space: call the exit window twice', rng, 2, 1.0, 0.18, 5);
    case 'topGunner':
      return L ? new EnterCodeGame(station, rng, 4, length)
        : new LanesGame(station, 'Ground cover', 'J / K / L: shoot ground enemies in each lane', rng, length);
    case 'rearGunner':
      return new LanesGame(station, L ? 'Anti-air' : 'Ground cover', L ? 'J / K / L: shoot turrets and native gliders' : 'J / K / L: shoot ground enemies', rng, length);
    case 'damageControl':
      return L ? new BalanceGame(station, 'Heat shield', 'A / D: hold the shield angle steady', rng, length, 0.2, 0.35)
        : new LanesGame(station, 'Seal breaches', 'J / K / L: seal breaches as they open', rng, length, 1.5, 1.4);
  }
}
