import * as THREE from 'three';
import { Puzzle, type Zone } from '../Puzzle';
import type { PuzzleOptions, PuzzlePlayer, PuzzleStateBase } from '../types';
import { Label, box } from '../visuals';

interface S extends PuzzleStateBase {
  open: boolean;
  timerT: number;
  passed: string[];
  passedSolo: string[];
}

const LEVER: Zone = { x: -14, z: 0, r: 1.3 };
const GATE: Zone = { x: 8, z: 0, r: 1.6 };
const GOAL: Zone = { x: 14, z: 0, r: 1.5 };
const TIMER = 6;

/** Relay run: the door stays open only while a teammate stands on the far lever pad.
 *  Solo route: pull the lever's timer (door open for 6 s) and sprint 22 m. */
export class RelayRun extends Puzzle<S> {
  readonly type = 'relayRun' as const;
  private leverPad: THREE.Mesh;
  private goalPad: THREE.Mesh;
  private door: THREE.Mesh;
  private timer = new Label('', 0.8);

  constructor(opts: PuzzleOptions) {
    super(opts, { solved: false, solo: false, open: false, timerT: 0, passed: [], passedSolo: [] });
    this.leverPad = this.addPad(LEVER, '#4a4a66');
    this.goalPad = this.addPad(GOAL, '#4a4a66');
    this.door = box(0.5, 4, 4, '#6e6a80');
    this.door.position.set(GATE.x, 2, GATE.z);
    this.group.add(this.door);
    for (const side of [-1, 1]) {
      const wall = box(0.5, 4, 6, '#3a3a52');
      wall.position.set(GATE.x, 2, side * 5);
      this.group.add(wall);
    }
    this.interactables.push({ key: 'timer', x: LEVER.x, z: LEVER.z, r: 1.6, label: 'Pull the timed lever (solo)' });
    this.timer.sprite.position.set(GATE.x, 4.8, 0);
    this.group.add(this.timer.sprite);
  }

  hostUpdate(dt: number, players: PuzzlePlayer[]): void {
    if (this.s.solved) return;
    this.s.timerT = this.round(Math.max(0, this.s.timerT - dt));
    const held = this.countIn(players, LEVER) > 0;
    this.s.open = held || this.s.timerT > 0;
    for (const p of players) {
      if (!this.inZone(p, GATE)) continue;
      if (this.s.open) {
        if (!this.s.passed.includes(p.id)) this.s.passed.push(p.id);
        if (!held && !this.s.passedSolo.includes(p.id)) this.s.passedSolo.push(p.id);
      } else {
        this.s.passed = this.s.passed.filter((id) => id !== p.id); // caught by the door
        this.s.passedSolo = this.s.passedSolo.filter((id) => id !== p.id);
      }
    }
    const runner = players.find((p) => this.inZone(p, GOAL) && this.s.passed.includes(p.id));
    if (runner) this.solve(players, this.s.passedSolo.includes(runner.id));
  }

  hostInteract(_id: string, key: string): boolean {
    if (this.s.solved || key !== 'timer' || this.s.timerT > 0) return false;
    this.s.timerT = TIMER;
    return true;
  }

  render(_l: string, players: PuzzlePlayer[], dt: number): void {
    this.glow(this.leverPad, this.countIn(players, LEVER) > 0 || this.s.timerT > 0, '#ffd34f', '#4a4a66');
    this.glow(this.goalPad, this.s.solved, '#8be08b', '#4a4a66');
    const targetY = this.s.open || this.s.solved ? -2.2 : 2;
    this.door.position.y += (targetY - this.door.position.y) * Math.min(1, dt * 8);
    this.timer.set(this.s.timerT > 0 ? `${this.s.timerT.toFixed(1)}s` : '');
    this.setTitle('Relay run: hold the lever');
  }

  blockers(): THREE.Box3[] {
    return this.s.open || this.s.solved ? [] : [new THREE.Box3().setFromObject(this.door)];
  }
}
