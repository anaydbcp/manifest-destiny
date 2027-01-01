import * as THREE from 'three';
import { mulberry32 } from '../../core';
import { Puzzle, type Zone } from '../Puzzle';
import type { MazeGrid, MazeSource, PuzzleOptions, PuzzlePlayer, PuzzleStateBase } from '../types';
import { box, setColor } from '../visuals';

interface S extends PuzzleStateBase {
  hintT: number;
  hintUsed: boolean;
}

const CELL = 2;
const TOWER: Zone = { x: -22, z: 0, r: 1.4 };
const HINT_TIME = 6;

let mazeSource: MazeSource | null = null;
/** dungeons/ can hand the map tower its own maze (e.g. a maze level that shifts on re-entry). */
export function setMazeSource(src: MazeSource | null): void {
  mazeSource = src;
}

/** Seeded recursive-backtracker maze on an odd grid (cells at odd coordinates). */
export function generateMaze(seed: number, cells = 7): MazeGrid {
  const rng = mulberry32(seed);
  const n = cells * 2 + 1;
  const walls = Array.from({ length: n }, () => Array<boolean>(n).fill(true));
  const stack: Array<[number, number]> = [[1, 1]];
  walls[1]![1] = false;
  while (stack.length) {
    const [r, c] = stack[stack.length - 1]!;
    const opts = ([[0, 2], [0, -2], [2, 0], [-2, 0]] as const).filter(([dr, dc]) => {
      const nr = r + dr, nc = c + dc;
      return nr > 0 && nr < n - 1 && nc > 0 && nc < n - 1 && walls[nr]![nc];
    });
    if (!opts.length) {
      stack.pop();
      continue;
    }
    const [dr, dc] = opts[Math.floor(rng() * opts.length)]!;
    walls[r + dr / 2]![c + dc / 2] = false;
    walls[r + dr]![c + dc] = false;
    stack.push([r + dr, c + dc]);
  }
  return { walls, start: [n - 2, 1], goal: [1, n - 2] };
}

function solvePath(m: MazeGrid): Array<[number, number]> {
  const n = m.walls.length;
  const prev = new Map<string, [number, number] | null>();
  const q: Array<[number, number]> = [m.start];
  prev.set(m.start.join(), null);
  while (q.length) {
    const cur = q.shift()!;
    if (cur[0] === m.goal[0] && cur[1] === m.goal[1]) break;
    for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const nr = cur[0] + dr!, nc = cur[1] + dc!;
      if (nr < 0 || nc < 0 || nr >= n || nc >= n || m.walls[nr]![nc] || prev.has(`${nr},${nc}`)) continue;
      prev.set(`${nr},${nc}`, cur);
      q.push([nr, nc]);
    }
  }
  const out: Array<[number, number]> = [];
  let k: [number, number] | null | undefined = m.goal;
  while (k) {
    out.unshift(k);
    k = prev.get(k.join());
  }
  return out;
}

/** Map tower. The runner is inside a maze with tall walls; the player on the tower pad gets a
 *  top-down map with everyone's position and calls the turns. Solo route: the tower's lever
 *  lights the path on the floor for 6 s, then you walk back up to light it again. */
export class MapTower extends Puzzle<S> {
  readonly type = 'mapTower' as const;
  readonly maze: MazeGrid;
  private path: Array<[number, number]>;
  private half: number;
  private towerPad: THREE.Mesh;
  private crumbs: THREE.Mesh[] = [];
  private wallBoxes: THREE.Box3[] = [];
  private goal: Zone;
  private map: HTMLCanvasElement | null = null;

  constructor(opts: PuzzleOptions) {
    super(opts, { solved: false, solo: false, hintT: 0, hintUsed: false });
    this.maze = mazeSource?.(opts.seed) ?? generateMaze(opts.seed);
    this.path = solvePath(this.maze);
    const n = this.maze.walls.length;
    this.half = (n * CELL) / 2;
    const wallGeo = new THREE.BoxGeometry(CELL, 3, CELL);
    const wallMat = (box(1, 1, 1, '#5a5070').material as THREE.Material);
    const count = this.maze.walls.flat().filter(Boolean).length;
    const inst = new THREE.InstancedMesh(wallGeo, wallMat, count);
    const mtx = new THREE.Matrix4();
    let k = 0;
    this.maze.walls.forEach((row, r) =>
      row.forEach((w, c) => {
        if (!w) return;
        const p = this.cellPos(r, c);
        mtx.makeTranslation(p.x, 1.5, p.z);
        inst.setMatrixAt(k++, mtx);
        const o = this.group.position;
        this.wallBoxes.push(new THREE.Box3(new THREE.Vector3(o.x + p.x - 1, o.y, o.z + p.z - 1), new THREE.Vector3(o.x + p.x + 1, o.y + 3, o.z + p.z + 1)));
      }),
    );
    inst.castShadow = inst.receiveShadow = true;
    this.group.add(inst);
    for (const [r, c] of this.path) {
      const p = this.cellPos(r, c);
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.35, 10), new THREE.MeshBasicMaterial({ color: '#ffe680' }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(p.x, 0.05, p.z);
      m.visible = false;
      this.group.add(m);
      this.crumbs.push(m);
    }
    const gp = this.cellPos(...this.maze.goal);
    this.goal = { x: gp.x, z: gp.z, r: 1 };
    const goalPad = this.addPad(this.goal, '#8be08b');
    setColor(goalPad, '#8be08b', true);
    this.towerPad = this.addPad(TOWER, '#4a4a66');
    const tower = box(2.5, 5, 2.5, '#3a3a52');
    tower.position.set(TOWER.x - 2.5, 2.5, TOWER.z);
    this.group.add(tower);
    const lever = box(0.3, 1.4, 0.3, '#ffd34f');
    lever.position.set(TOWER.x, 0.7, TOWER.z + 2);
    this.group.add(lever);
    this.interactables.push({ key: 'hint', x: TOWER.x, z: TOWER.z + 2, r: 1.3, label: 'Light the path (solo)' });
  }

  private cellPos(r: number, c: number): { x: number; z: number } {
    return { x: c * CELL - this.half + CELL / 2, z: r * CELL - this.half + CELL / 2 };
  }

  hostUpdate(dt: number, players: PuzzlePlayer[]): void {
    if (this.s.solved) return;
    this.s.hintT = this.round(Math.max(0, this.s.hintT - dt));
    if (players.some((p) => this.inZone(p, this.goal))) this.solve(players, this.s.hintUsed);
  }

  hostInteract(_id: string, key: string): boolean {
    if (this.s.solved || key !== 'hint') return false;
    this.s.hintT = HINT_TIME;
    this.s.hintUsed = true;
    return true;
  }

  render(localId: string, players: PuzzlePlayer[]): void {
    const me = this.find(players, localId);
    const onTower = !this.s.solved && !!me && this.inZone(me, TOWER);
    this.glow(this.towerPad, this.countIn(players, TOWER) > 0, '#4fd1ff', '#4a4a66');
    for (const c of this.crumbs) c.visible = this.s.hintT > 0;
    if (onTower) this.drawMap(players, localId);
    else if (this.map) {
      this.map.remove();
      this.map = null;
    }
    this.setTitle(onTower ? 'Call the turns' : 'Map tower maze');
  }

  private drawMap(players: PuzzlePlayer[], localId: string): void {
    const n = this.maze.walls.length;
    const px = 14;
    if (!this.map) {
      this.map = document.createElement('canvas');
      this.map.width = this.map.height = n * px;
      Object.assign(this.map.style, { position: 'fixed', right: '16px', top: '16px', border: '2px solid #4fd1ff', background: '#0a0e18', zIndex: '20', pointerEvents: 'none' });
      (document.getElementById('ui') ?? document.body).appendChild(this.map);
    }
    const g = this.map.getContext('2d');
    if (!g) return;
    g.fillStyle = '#0a0e18';
    g.fillRect(0, 0, n * px, n * px);
    g.fillStyle = '#5a5070';
    this.maze.walls.forEach((row, r) => row.forEach((w, c) => w && g.fillRect(c * px, r * px, px, px)));
    g.fillStyle = '#8be08b';
    g.fillRect(this.maze.goal[1] * px, this.maze.goal[0] * px, px, px);
    for (const p of players) {
      if (p.id === localId) continue;
      const l = this.toLocal(p);
      g.fillStyle = '#ffd34f';
      g.beginPath();
      g.arc(((l.x + this.half) / CELL) * px, ((l.z + this.half) / CELL) * px, px * 0.4, 0, Math.PI * 2);
      g.fill();
    }
  }

  blockers(): THREE.Box3[] {
    return this.wallBoxes;
  }

  dispose(): void {
    this.map?.remove();
    super.dispose();
  }
}
