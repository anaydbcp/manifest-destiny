import * as THREE from 'three';
import { Puzzle, type Zone } from '../Puzzle';
import type { PuzzleOptions, PuzzlePlayer, PuzzleStateBase } from '../types';
import { Label, box } from '../visuals';

interface S extends PuzzleStateBase {
  left: number;
  right: number;
  counter: boolean;
  holdT: number;
}

const L: Zone = { x: -6, z: 0, r: 2.2 };
const R: Zone = { x: 6, z: 0, r: 2.2 };
const HOLD = 3;

/** Balance bridge: equal weight (at least one each) on both platforms for 3 s lowers the bridge.
 *  Solo route: a lever drops a counterweight crate on the left platform. */
export class BalanceBridge extends Puzzle<S> {
  readonly type = 'balanceBridge' as const;
  private lp: THREE.Mesh;
  private rp: THREE.Mesh;
  private bridge: THREE.Mesh;
  private crate: THREE.Mesh;
  private readout = new Label('', 0.9);

  constructor(opts: PuzzleOptions) {
    super(opts, { solved: false, solo: false, left: 0, right: 0, counter: false, holdT: 0 });
    this.lp = this.addPad(L, '#4a4a66');
    this.rp = this.addPad(R, '#4a4a66');
    this.bridge = box(2.5, 0.3, 14, '#8b7d6b');
    this.bridge.position.set(0, 5, -9);
    this.group.add(this.bridge);
    this.crate = box(1.2, 1.2, 1.2, '#6e5a3a');
    this.crate.position.set(L.x, 0.7, L.z + 1);
    this.group.add(this.crate);
    const lever = box(0.3, 1.4, 0.3, '#ffd34f');
    lever.position.set(-10, 0.7, 0);
    this.group.add(lever);
    this.interactables.push({ key: 'counter', x: -10, z: 0, r: 1.4, label: 'Toggle counterweight (solo)' });
    this.readout.sprite.position.set(0, 2.5, 0);
    this.group.add(this.readout.sprite);
  }

  hostUpdate(dt: number, players: PuzzlePlayer[]): void {
    if (this.s.solved) return;
    this.s.left = this.countIn(players, L) + (this.s.counter ? 1 : 0);
    this.s.right = this.countIn(players, R);
    if (this.s.left >= 1 && this.s.left === this.s.right) {
      this.s.holdT = this.round(this.s.holdT + dt);
      if (this.s.holdT >= HOLD) this.solve(players, this.s.counter);
    } else this.s.holdT = 0;
  }

  hostInteract(_id: string, key: string): boolean {
    if (this.s.solved || key !== 'counter') return false;
    this.s.counter = !this.s.counter;
    return true;
  }

  render(_l: string, _p: PuzzlePlayer[], dt: number): void {
    const bal = this.s.left >= 1 && this.s.left === this.s.right;
    this.glow(this.lp, bal || this.s.solved, '#8be08b', this.s.left > this.s.right ? '#ff9a3c' : '#4a4a66');
    this.glow(this.rp, bal || this.s.solved, '#8be08b', this.s.right > this.s.left ? '#ff9a3c' : '#4a4a66');
    this.crate.visible = this.s.counter;
    const tilt = THREE.MathUtils.clamp((this.s.right - this.s.left) * 0.08, -0.3, 0.3);
    this.lp.position.y = 0.06 + tilt;
    this.rp.position.y = 0.06 - tilt;
    const targetY = this.s.solved ? 0.15 : 5;
    this.bridge.position.y += (targetY - this.bridge.position.y) * Math.min(1, dt * 2);
    this.readout.set(this.s.solved ? '' : `${this.s.left} : ${this.s.right}`);
    this.setTitle('Balance the bridge');
  }
}
