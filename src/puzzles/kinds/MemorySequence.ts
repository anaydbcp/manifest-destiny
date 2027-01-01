import * as THREE from 'three';
import { mulberry32 } from '../../core';
import { Puzzle, type Zone } from '../Puzzle';
import type { PuzzleOptions, PuzzlePlayer, PuzzleStateBase } from '../types';
import { COLORS, Label, box, setColor } from '../visuals';

interface S extends PuzzleStateBase {
  seq: number[];
  entered: number[];
  archiveUsed: boolean;
  wrongT: number;
}

const NAMES = ['RED', 'BLUE', 'GREEN', 'GOLD'];
const ARCHIVE: Zone = { x: 0, z: 13, r: 1.2 };

/** Memory sequence split across players. Each console (2 to 4, by crew size) shows only its own
 *  positions of the colour sequence; enter the whole sequence on the keypad in the middle.
 *  Solo route: the archive console plays the whole sequence slowly, one colour every 1.5 s. */
export class MemorySequence extends Puzzle<S> {
  readonly type = 'memorySequence' as const;
  private consoles: Zone[];
  private consolePads: THREE.Mesh[] = [];
  private consoleLabels: Label[] = [];
  private archiveLabel = new Label('', 0.8);
  private keys: THREE.Mesh[] = [];
  private entry = new Label('', 0.7);
  private clock = 0;

  constructor(opts: PuzzleOptions) {
    const rng = mulberry32(opts.seed);
    const count = Math.max(2, Math.min(4, Math.round(opts.crew)));
    const len = 4 + count;
    super(opts, { solved: false, solo: false, seq: Array.from({ length: len }, () => Math.floor(rng() * 4)), entered: [], archiveUsed: false, wrongT: 0 });
    this.consoles = Array.from({ length: count }, (_, i) => {
      const a = Math.PI + (i / Math.max(1, count - 1)) * Math.PI;
      return { x: Math.cos(a) * 11, z: Math.sin(a) * 9 + (count === 1 ? -9 : 0), r: 1.2 };
    });
    this.consoles.forEach((z) => {
      this.consolePads.push(this.addPad(z, '#4a4a66'));
      const l = new Label('', 0.9);
      l.sprite.position.set(z.x, 2.4, z.z);
      this.group.add(l.sprite);
      this.consoleLabels.push(l);
    });
    this.addPad(ARCHIVE, '#3a3a52');
    this.archiveLabel.sprite.position.set(ARCHIVE.x, 2.4, ARCHIVE.z);
    this.group.add(this.archiveLabel.sprite);
    for (let i = 0; i < 4; i++) {
      const x = -3 + i * 2;
      const k = box(1.2, 0.8, 1.2, COLORS[i]!);
      k.position.set(x, 0.9, 0);
      this.group.add(k);
      this.keys.push(k);
      this.interactables.push({ key: `key:${i}`, x, z: 1.3, r: 1.1, label: `Enter ${NAMES[i]}` });
    }
    this.interactables.push({ key: 'archive', x: ARCHIVE.x, z: ARCHIVE.z, r: 1.4, label: 'Play the archive (solo)' });
    this.entry.sprite.position.set(0, 2.6, 0);
    this.group.add(this.entry.sprite);
  }

  hostUpdate(dt: number): void {
    if (this.s.wrongT > 0) this.s.wrongT = this.round(Math.max(0, this.s.wrongT - dt));
  }

  hostInteract(_id: string, key: string, players: PuzzlePlayer[]): boolean {
    if (this.s.solved) return false;
    if (key === 'archive') {
      this.s.archiveUsed = true;
      return true;
    }
    if (!key.startsWith('key:')) return false;
    const c = Number(key.slice(4));
    this.s.entered.push(c);
    if (this.s.seq[this.s.entered.length - 1] !== c) {
      this.s.entered = [];
      this.s.wrongT = 1;
      this.onMistake?.();
    } else if (this.s.entered.length === this.s.seq.length) this.solve(players, this.s.archiveUsed);
    return true;
  }

  render(localId: string, players: PuzzlePlayer[], dt: number): void {
    this.clock += dt;
    const me = this.find(players, localId);
    const n = this.consoles.length;
    this.consoles.forEach((z, ci) => {
      const here = !!me && this.inZone(me, z);
      this.glow(this.consolePads[ci]!, this.countIn(players, z) > 0, '#4fd1ff', '#4a4a66');
      if (!here || this.s.solved) return this.consoleLabels[ci]!.set(`Console ${ci + 1}`);
      // Show this console's positions one at a time: "#3 GOLD".
      const mine = this.s.seq.map((v, i) => ({ v, i })).filter((e) => e.i % n === ci);
      const e = mine[Math.floor(this.clock / 1.2) % mine.length]!;
      this.consoleLabels[ci]!.set(`#${e.i + 1} ${NAMES[e.v]}`);
    });
    const atArchive = !!me && this.inZone(me, ARCHIVE) && this.s.archiveUsed && !this.s.solved;
    if (atArchive) {
      const i = Math.floor(this.clock / 1.5) % this.s.seq.length;
      this.archiveLabel.set(`#${i + 1} ${NAMES[this.s.seq[i]!]}`);
    } else this.archiveLabel.set(this.s.solved ? '' : 'Archive');
    this.keys.forEach((k, i) => setColor(k, this.s.wrongT > 0 ? '#ff5a5a' : COLORS[i]!, this.s.wrongT > 0));
    this.entry.set(this.s.solved ? '' : `${this.s.entered.length}/${this.s.seq.length}`);
    this.setTitle('Split memory sequence');
  }
}
