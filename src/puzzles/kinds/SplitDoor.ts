import * as THREE from 'three';
import { mulberry32 } from '../../core';
import { Puzzle, type Zone } from '../Puzzle';
import type { PuzzleOptions, PuzzlePlayer, PuzzleStateBase } from '../types';
import { Label, SYMBOLS, box, setColor } from '../visuals';

interface S extends PuzzleStateBase {
  code: number[];
  entered: number[];
  wrongT: number;
}

const SEER: Zone = { x: 0, z: 9, r: 1.3 };

/** Split-information door. Only the player standing on the seer pad sees the four symbols; the
 *  others press the matching buttons by the door, 14 m away. Solo route: walk back and forth. */
export class SplitDoor extends Puzzle<S> {
  readonly type = 'splitDoor' as const;
  private seerPad: THREE.Mesh;
  private codeLabels: Label[] = [];
  private buttons: THREE.Mesh[] = [];
  private door: THREE.Mesh;
  private progress = new Label('', 0.8);

  constructor(opts: PuzzleOptions) {
    const rng = mulberry32(opts.seed);
    const code = Array.from({ length: 4 }, () => Math.floor(rng() * SYMBOLS.length));
    super(opts, { solved: false, solo: false, code, entered: [], wrongT: 0 });
    this.seerPad = this.addPad(SEER, '#4a4a66');
    for (let i = 0; i < 4; i++) {
      const l = new Label('', 0.7);
      l.sprite.position.set(-1.8 + i * 1.2, 2.2, 10.5);
      this.codeLabels.push(l);
      this.group.add(l.sprite);
    }
    const panel = box(5.5, 1.6, 0.2, '#22263a');
    panel.position.set(0, 2.2, 10.7);
    this.group.add(panel);
    for (let i = 0; i < SYMBOLS.length; i++) {
      const x = -5 + i * 2;
      const b = box(1, 1, 0.4, '#55607a');
      b.position.set(x, 1.2, -6);
      this.group.add(b);
      this.buttons.push(b);
      const l = new Label(SYMBOLS[i], 0.6);
      l.sprite.position.set(x, 2.1, -6);
      this.group.add(l.sprite);
      this.interactables.push({ key: `btn:${i}`, x, z: -5.2, r: 1.2, label: `Press ${SYMBOLS[i]}` });
    }
    this.door = box(6, 4, 0.5, '#6e6a80');
    this.door.position.set(0, 2, -8.5);
    this.group.add(this.door);
    this.progress.sprite.position.set(0, 3.4, -6);
    this.group.add(this.progress.sprite);
  }

  hostUpdate(dt: number): void {
    if (this.s.wrongT > 0) this.s.wrongT = this.round(Math.max(0, this.s.wrongT - dt));
  }

  hostInteract(playerId: string, key: string, players: PuzzlePlayer[]): boolean {
    if (this.s.solved || !key.startsWith('btn:')) return false;
    const presser = this.find(players, playerId);
    // With a crew in the room the door needs someone reading the symbols.
    if (players.length > 1 && this.countIn(players, SEER) === 0) return false;
    if (presser && this.inZone(presser, SEER)) return false;
    const sym = Number(key.slice(4));
    this.s.entered.push(sym);
    const i = this.s.entered.length - 1;
    if (this.s.code[i] !== sym) {
      this.s.entered = [];
      this.s.wrongT = 1;
      this.onMistake?.();
      return true;
    }
    if (this.s.entered.length === this.s.code.length) this.solve(players);
    return true;
  }

  render(localId: string, players: PuzzlePlayer[], dt: number): void {
    const me = this.find(players, localId);
    const seeing = !!me && this.inZone(me, SEER);
    this.glow(this.seerPad, this.countIn(players, SEER) > 0, '#4fd1ff', '#4a4a66');
    this.codeLabels.forEach((l, i) => l.set(seeing || this.s.solved ? SYMBOLS[this.s.code[i]!]! : '?'));
    this.buttons.forEach((b) => setColor(b, this.s.wrongT > 0 ? '#ff5a5a' : '#55607a', this.s.wrongT > 0));
    this.progress.set(this.s.entered.map((n) => SYMBOLS[n]).join(' ') || '_ _ _ _');
    const targetY = this.s.solved ? -2.2 : 2;
    this.door.position.y += (targetY - this.door.position.y) * Math.min(1, dt * 3);
    this.setTitle(seeing ? 'Call out the symbols' : 'Split-information door');
  }

  blockers(): THREE.Box3[] {
    return this.s.solved ? [] : [new THREE.Box3().setFromObject(this.door)];
  }
}
