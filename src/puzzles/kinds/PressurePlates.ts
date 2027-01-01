import type * as THREE from 'three';
import { Puzzle, type Zone } from '../Puzzle';
import type { PuzzleOptions, PuzzlePlayer, PuzzleStateBase } from '../types';
import { Label, box } from '../visuals';

interface S extends PuzzleStateBase {
  weights: number[];
  pressed: boolean[];
  holdT: number;
  spawnT: number;
  weightUsed: boolean;
}

const HOLD = 5;
const WEIGHT_TIME = 10;

/** Plates (2 to 4, by crew size) held at once for 5 s while enemies keep spawning.
 *  Solo route: drop a weight on a plate (holds it 10 s, one weight at a time). */
export class PressurePlates extends Puzzle<S> {
  readonly type = 'pressurePlates' as const;
  private zones: Zone[];
  private pads: THREE.Mesh[] = [];
  private crates: THREE.Mesh[] = [];
  private timer = new Label('', 0.9);

  constructor(opts: PuzzleOptions) {
    const n = Math.max(2, Math.min(4, Math.round(opts.crew)));
    super(opts, { solved: false, solo: false, weights: Array(n).fill(0), pressed: Array(n).fill(false), holdT: 0, spawnT: 4, weightUsed: false });
    this.zones = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + Math.PI / 4;
      return { x: Math.cos(a) * 8, z: Math.sin(a) * 8, r: 1.4 };
    });
    this.zones.forEach((z, i) => {
      this.pads.push(this.addPad(z, '#4a4a66'));
      const c = box(0.9, 0.9, 0.9, '#8b7d6b');
      c.position.set(z.x, 0.55, z.z);
      c.visible = false;
      this.group.add(c);
      this.crates.push(c);
      this.interactables.push({ key: `weight:${i}`, x: z.x, z: z.z, r: 1.6, label: 'Drop a weight (solo)' });
    });
    this.timer.sprite.position.set(0, 2.5, 0);
    this.group.add(this.timer.sprite);
  }

  hostUpdate(dt: number, players: PuzzlePlayer[]): void {
    if (this.s.solved) return;
    this.s.weights = this.s.weights.map((w) => this.round(Math.max(0, w - dt)));
    this.s.pressed = this.zones.map((z, i) => this.countIn(players, z) > 0 || this.s.weights[i]! > 0);
    const any = this.s.pressed.some(Boolean);
    if (any) {
      this.s.spawnT -= dt;
      if (this.s.spawnT <= 0) {
        this.s.spawnT = 4;
        const o = this.group.position;
        this.emitSpawn?.([o.x, o.y, o.z], 1 + Math.floor(this.zones.length / 2));
      }
    }
    if (this.s.pressed.every(Boolean)) {
      this.s.holdT = this.round(this.s.holdT + dt);
      if (this.s.weights.some((w) => w > 0)) this.s.weightUsed = true;
      if (this.s.holdT >= HOLD) this.solve(players, this.s.weightUsed);
    } else {
      this.s.holdT = 0;
      this.s.weightUsed = false;
    }
    this.s.spawnT = this.round(this.s.spawnT);
  }

  hostInteract(_playerId: string, key: string): boolean {
    if (this.s.solved || !key.startsWith('weight:')) return false;
    if (this.s.weights.some((w) => w > 0)) return false; // one weight at a time
    const i = Number(key.slice(7));
    if (!(i in this.s.weights)) return false;
    this.s.weights[i] = WEIGHT_TIME;
    return true;
  }

  render(): void {
    this.pads.forEach((p, i) => this.glow(p, !!this.s.pressed[i] || this.s.solved, '#8be08b', '#4a4a66'));
    this.crates.forEach((c, i) => (c.visible = (this.s.weights[i] ?? 0) > 0));
    this.timer.set(this.s.solved ? '' : this.s.holdT > 0 ? `${(HOLD - this.s.holdT).toFixed(1)}s` : `${this.s.pressed.filter(Boolean).length}/${this.zones.length}`);
    this.setTitle('Hold every plate');
  }
}
