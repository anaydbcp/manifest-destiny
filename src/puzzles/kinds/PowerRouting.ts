import * as THREE from 'three';
import { mulberry32 } from '../../core';
import { Puzzle, type Zone } from '../Puzzle';
import type { PuzzleOptions, PuzzlePlayer, PuzzleStateBase } from '../types';
import { Label, box, setColor } from '../visuals';

interface S extends PuzzleStateBase {
  nodes: boolean[];
  start: boolean[];
  presses: number;
}

const NODES = 6;
const MAX_PRESSES = 14;
const MONITOR: Zone = { x: 0, z: 10, r: 1.3 };

/** Power routing (used on Kessrel). Each of six switches flips its own node and the next ones in
 *  the circuit. Only the player on the monitor pad sees which nodes are live; light them all.
 *  More than 14 presses overloads the circuit and it resets. Solo route: walk back and forth. */
export class PowerRouting extends Puzzle<S> {
  readonly type = 'powerRouting' as const;
  /** Which nodes each switch flips. */
  private wiring: number[][];
  private lamps: THREE.Mesh[] = [];
  private monitorPad: THREE.Mesh;
  private counter = new Label('', 0.7);

  constructor(opts: PuzzleOptions) {
    const rng = mulberry32(opts.seed);
    const wiring = Array.from({ length: NODES }, (_, i) => {
      const set = new Set([i, (i + 1) % NODES]);
      if (rng() < 0.5) set.add((i + 3) % NODES);
      return [...set];
    });
    // Start from all-on and press a random set of switches, so it is always solvable.
    const nodes: boolean[] = Array(NODES).fill(true);
    let pressed = 0;
    for (let i = 0; i < NODES; i++) {
      if (rng() < 0.5 || (i === NODES - 1 && pressed < 2)) {
        pressed++;
        for (const n of wiring[i]!) nodes[n] = !nodes[n];
      }
    }
    if (nodes.every(Boolean)) for (const n of wiring[0]!) nodes[n] = !nodes[n];
    super(opts, { solved: false, solo: false, nodes: [...nodes], start: [...nodes], presses: 0 });
    this.wiring = wiring;
    this.monitorPad = this.addPad(MONITOR, '#4a4a66');
    const board = box(7, 2, 0.2, '#22263a');
    board.position.set(0, 2, 11.5);
    this.group.add(board);
    for (let i = 0; i < NODES; i++) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 8), new THREE.MeshToonMaterial({ color: '#333' }));
      lamp.position.set(-3 + i * 1.2, 2, 11.3);
      this.group.add(lamp);
      this.lamps.push(lamp);
      const a = Math.PI * (0.15 + (0.7 * i) / (NODES - 1));
      const x = Math.cos(a) * 11;
      const z = -Math.sin(a) * 9;
      const sw = box(0.6, 1.3, 0.6, '#ffd34f');
      sw.position.set(x, 0.65, z);
      this.group.add(sw);
      const l = new Label(`S${i + 1}`, 0.5);
      l.sprite.position.set(x, 1.8, z);
      this.group.add(l.sprite);
      this.interactables.push({ key: `switch:${i}`, x, z, r: 1.3, label: `Flip switch ${i + 1}` });
    }
    this.counter.sprite.position.set(0, 3.6, 11.5);
    this.group.add(this.counter.sprite);
  }

  hostUpdate(): void {}

  hostInteract(_id: string, key: string, players: PuzzlePlayer[]): boolean {
    if (this.s.solved || !key.startsWith('switch:')) return false;
    const w = this.wiring[Number(key.slice(7))];
    if (!w) return false;
    for (const n of w) this.s.nodes[n] = !this.s.nodes[n];
    this.s.presses++;
    if (this.s.nodes.every(Boolean)) this.solve(players);
    else if (this.s.presses >= MAX_PRESSES) {
      this.s.nodes = [...this.s.start];
      this.s.presses = 0;
      this.onMistake?.();
    }
    return true;
  }

  render(localId: string, players: PuzzlePlayer[]): void {
    const me = this.find(players, localId);
    const seeing = this.s.solved || (!!me && this.inZone(me, MONITOR));
    this.lamps.forEach((l, i) => setColor(l, seeing ? (this.s.nodes[i] ? '#8be08b' : '#ff5a5a') : '#333340', seeing && !!this.s.nodes[i]));
    this.glow(this.monitorPad, this.countIn(players, MONITOR) > 0, '#4fd1ff', '#4a4a66');
    this.counter.set(this.s.solved ? '' : `${MAX_PRESSES - this.s.presses} presses left`);
    this.setTitle(seeing ? 'Call out the dead nodes' : 'Power routing');
  }
}
