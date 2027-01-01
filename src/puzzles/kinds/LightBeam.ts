import * as THREE from 'three';
import { mulberry32 } from '../../core';
import { Puzzle, type Zone } from '../Puzzle';
import type { PuzzleOptions, PuzzlePlayer, PuzzleStateBase } from '../types';
import { box, setColor } from '../visuals';

interface S extends PuzzleStateBase {
  /** 0 = '/', 1 = '\\' per mirror. */
  mirrors: number[];
  /** Seconds until an unattended mirror slips back to where it started. */
  drift: number[];
  litT: number;
}

const CELL = 2.5;
const N = 7;
/** Mirrors (col,row) and the orientation that routes the beam. The last one is a decoy. */
const MIRRORS: Array<{ c: number; r: number; good: number }> = [
  { c: 4, r: 1, good: 1 },
  { c: 4, r: 5, good: 0 },
  { c: 1, r: 5, good: 1 },
  { c: 6, r: 3, good: 0 },
];
const EMIT = { c: -1, r: 1, dc: 1, dr: 0 };
const RECV = { c: 1, r: 3 };
const DRIFT = 15;

const cellPos = (c: number, r: number) => ({ x: (c - (N - 1) / 2) * CELL, z: (r - (N - 1) / 2) * CELL });

/** Light-beam routing. Each mirror sits on its own pad; press E there to turn it. A mirror with
 *  nobody on its pad slips back after 15 s, so a crew holds them while one player checks the
 *  beam. Solo route: turn all three within 15 s. */
export class LightBeam extends Puzzle<S> {
  readonly type = 'lightBeam' as const;
  private start: number[];
  private zones: Zone[];
  private pads: THREE.Mesh[] = [];
  private mirrorMeshes: THREE.Mesh[] = [];
  private receiver: THREE.Mesh;
  private beam: THREE.Line;

  constructor(opts: PuzzleOptions) {
    const rng = mulberry32(opts.seed);
    const start: number[] = MIRRORS.map(() => (rng() < 0.5 ? 0 : 1));
    if (MIRRORS.slice(0, 3).every((m, i) => start[i] === m.good)) start[0] = 1 - start[0]!;
    super(opts, { solved: false, solo: false, mirrors: [...start], drift: MIRRORS.map(() => 0), litT: 0 });
    this.start = start;
    this.zones = MIRRORS.map((m) => {
      const p = cellPos(m.c, m.r);
      return { x: p.x, z: p.z + 1.6, r: 1 };
    });
    MIRRORS.forEach((m, i) => {
      const p = cellPos(m.c, m.r);
      const mesh = box(2, 1.6, 0.15, '#c8d8ff');
      mesh.position.set(p.x, 1.2, p.z);
      this.group.add(mesh);
      this.mirrorMeshes.push(mesh);
      this.pads.push(this.addPad(this.zones[i]!, '#4a4a66'));
      this.interactables.push({ key: `mirror:${i}`, x: this.zones[i]!.x, z: this.zones[i]!.z, r: 1.3, label: 'Turn the mirror' });
    });
    const e = cellPos(EMIT.c, EMIT.r);
    const emitter = box(1, 1, 1, '#ffd34f');
    emitter.position.set(e.x, 1.2, e.z);
    this.group.add(emitter);
    const rp = cellPos(RECV.c, RECV.r);
    this.receiver = box(1.2, 1.2, 1.2, '#55607a');
    this.receiver.position.set(rp.x, 1.2, rp.z);
    this.group.add(this.receiver);
    this.beam = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffe680' }));
    this.group.add(this.beam);
  }

  /** Trace the beam through the grid. Returns the cell path and whether it hits the receiver. */
  private trace(): { pts: Array<[number, number]>; hit: boolean } {
    let { c, r, dc, dr } = EMIT;
    const pts: Array<[number, number]> = [[c, r]];
    for (let step = 0; step < 60; step++) {
      c += dc;
      r += dr;
      if (c < -1 || c > N || r < -1 || r > N) break;
      if (c === RECV.c && r === RECV.r) {
        pts.push([c, r]);
        return { pts, hit: true };
      }
      const mi = MIRRORS.findIndex((m) => m.c === c && m.r === r);
      if (mi >= 0) {
        pts.push([c, r]);
        const o = this.s.mirrors[mi];
        [dc, dr] = o === 0 ? [-dr, -dc] : [dr, dc];
      }
    }
    pts.push([c, r]);
    return { pts, hit: false };
  }

  hostUpdate(dt: number, players: PuzzlePlayer[]): void {
    if (this.s.solved) return;
    this.s.drift = this.s.drift.map((d, i) => {
      const changed = this.s.mirrors[i] !== this.start[i];
      if (this.countIn(players, this.zones[i]!) > 0) return changed ? DRIFT : 0;
      if (d <= 0) return 0;
      const left = this.round(d - dt);
      if (left <= 0) this.s.mirrors[i] = this.start[i]!;
      return Math.max(0, left);
    });
    if (this.trace().hit) {
      this.s.litT = this.round(this.s.litT + dt);
      if (this.s.litT >= 1.5) this.solve(players);
    } else this.s.litT = 0;
  }

  hostInteract(_id: string, key: string): boolean {
    if (this.s.solved || !key.startsWith('mirror:')) return false;
    const i = Number(key.slice(7));
    if (!(i in this.s.mirrors)) return false;
    this.s.mirrors[i] = 1 - this.s.mirrors[i]!;
    this.s.drift[i] = DRIFT;
    return true;
  }

  render(_l: string, players: PuzzlePlayer[]): void {
    this.mirrorMeshes.forEach((m, i) => (m.rotation.y = this.s.mirrors[i] === 0 ? Math.PI / 4 : -Math.PI / 4));
    this.pads.forEach((p, i) => this.glow(p, this.countIn(players, this.zones[i]!) > 0, '#4fd1ff', (this.s.drift[i] ?? 0) > 0 ? '#ff9a3c' : '#4a4a66'));
    const { pts, hit } = this.trace();
    this.beam.geometry.setFromPoints(pts.map(([c, r]) => {
      const p = cellPos(c, r);
      return new THREE.Vector3(p.x, 1.2, p.z);
    }));
    setColor(this.receiver, hit || this.s.solved ? '#ffe680' : '#55607a', hit || this.s.solved);
    this.setTitle('Route the light');
  }
}
