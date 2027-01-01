import * as THREE from 'three';
import type { NetEntity } from '../net';
import { Label, pad, setColor } from './visuals';
import type { PuzzleOptions, PuzzlePlayer, PuzzleReward, PuzzleStateBase, PuzzleType } from './types';

/** Something a player can press E on. Local coordinates (relative to the puzzle origin). */
export interface Interactable {
  key: string;
  x: number;
  z: number;
  r: number;
  label: string;
}

/** A standing zone, drawn as a pad. Local coordinates. */
export interface Zone {
  x: number;
  z: number;
  r: number;
}

export const REWARD_COOP: PuzzleReward = { lootRolls: 2, materials: 30 };
export const REWARD_SOLO: PuzzleReward = { lootRolls: 1, materials: 12 };

/**
 * Base for every puzzle. It is a registered `NetEntity` (same id everywhere): the host runs
 * `hostUpdate` / `hostInteract` and the state syncs to clients, who only call `render`.
 * A puzzle never moves players: hosts (dungeon rooms, planet slots, the test scene) feed it
 * player positions every step.
 */
export abstract class Puzzle<S extends PuzzleStateBase = PuzzleStateBase> implements NetEntity<S> {
  abstract readonly type: PuzzleType;
  readonly id: string;
  readonly group = new THREE.Group();
  readonly opts: PuzzleOptions;
  readonly crew: number;
  protected s: S;
  protected interactables: Interactable[] = [];
  protected title = new Label('', 1.1, '#ffd34f');
  private solvedFired = false;
  /** Host: called once when solved (the manager wires events here). */
  onSolved?: (p: Puzzle) => void;
  /** Host: the puzzle wants enemies near `point` (the manager turns it into an event). */
  emitSpawn?: (point: [number, number, number], count: number) => void;
  /** Host: a wrong answer. */
  onMistake?: () => void;

  constructor(opts: PuzzleOptions, initial: S) {
    this.opts = opts;
    this.id = opts.id;
    this.crew = Math.max(1, Math.min(6, Math.round(opts.crew)));
    this.s = initial;
    this.group.position.set(...opts.origin);
    this.title.sprite.position.set(0, 4.5, 0);
    this.group.add(this.title.sprite);
  }

  get kind(): string {
    return `puzzle:${this.type}`;
  }
  get solved(): boolean {
    return this.s.solved;
  }
  get soloSolve(): boolean {
    return this.s.solo;
  }
  get reward(): PuzzleReward {
    return this.s.solo ? REWARD_SOLO : REWARD_COOP;
  }

  getState(): S {
    return JSON.parse(JSON.stringify(this.s)) as S;
  }
  setState(state: S): void {
    this.s = state;
  }
  /** Puzzle state is discrete: snap instead of blending. */
  lerp(_a: S, b: S): S {
    return b;
  }
  dispose(): void {
    this.group.removeFromParent();
  }

  /** Host, every fixed step. */
  abstract hostUpdate(dt: number, players: PuzzlePlayer[]): void;
  /** Host, when a player presses E on `key`. Return false if nothing happened. */
  abstract hostInteract(playerId: string, key: string, players: PuzzlePlayer[]): boolean;
  /** Everyone, every frame. `localId` is this machine's player (for per-player views). */
  abstract render(localId: string, players: PuzzlePlayer[], dt: number): void;

  /** Boxes (world space) a physics host should treat as solid right now: closed doors, walls. */
  blockers(): THREE.Box3[] {
    return [];
  }

  /** Interactables near a world point (for prompts). */
  nearest(p: PuzzlePlayer): Interactable | null {
    if (this.s.solved) return null;
    let best: Interactable | null = null;
    let bestD = Infinity;
    const l = this.toLocal(p);
    for (const it of this.interactables) {
      const d = Math.hypot(l.x - it.x, l.z - it.z);
      if (d <= it.r && d < bestD) {
        best = it;
        bestD = d;
      }
    }
    return best;
  }

  /** Whether `key` is in reach for this player (the host checks every interact). */
  inReach(p: PuzzlePlayer, key: string): boolean {
    const it = this.interactables.find((i) => i.key === key);
    if (!it) return false;
    const l = this.toLocal(p);
    return Math.hypot(l.x - it.x, l.z - it.z) <= it.r + 0.5;
  }

  /** Host: call once the puzzle is done. `soloRoute` marks a solve through the solo route. */
  protected solve(players: PuzzlePlayer[], soloRoute = false): void {
    if (this.s.solved) return;
    this.s.solved = true;
    this.s.solo = soloRoute || players.length <= 1;
    if (!this.solvedFired) {
      this.solvedFired = true;
      this.onSolved?.(this as unknown as Puzzle);
    }
  }

  protected toLocal(p: { x: number; z: number }): { x: number; z: number } {
    return { x: p.x - this.group.position.x, z: p.z - this.group.position.z };
  }
  protected inZone(p: PuzzlePlayer, z: Zone): boolean {
    const l = this.toLocal(p);
    return Math.hypot(l.x - z.x, l.z - z.z) <= z.r && Math.abs(p.y - this.group.position.y) < 3;
  }
  protected countIn(players: PuzzlePlayer[], z: Zone): number {
    return players.filter((p) => this.inZone(p, z)).length;
  }
  protected find(players: PuzzlePlayer[], id: string): PuzzlePlayer | undefined {
    return players.find((p) => p.id === id);
  }

  /** Draw a zone pad and return it so render() can recolour it. */
  protected addPad(z: Zone, color: string): THREE.Mesh {
    const m = pad(z.r, color);
    m.position.x = z.x;
    m.position.z = z.z;
    this.group.add(m);
    return m;
  }
  protected glow(m: THREE.Mesh, on: boolean, onColor: string, offColor: string): void {
    setColor(m, on ? onColor : offColor, on);
  }
  protected round(n: number): number {
    return Math.round(n * 1000) / 1000;
  }
  protected setTitle(text: string): void {
    this.title.set(this.s.solved ? (this.s.solo ? 'SOLVED (solo)' : 'SOLVED') : text);
  }
}
