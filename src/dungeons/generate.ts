import { mulberry32 } from '../core/TestScene';
import type { DungeonDef, Modifier, RoomDef, RoomType, TrapDef, TrapKind } from './types';

export const ROOM_SIZE = 20;
export const CORRIDOR = 8;
const TRAPS: TrapKind[] = ['spikes', 'blades', 'darts', 'collapse', 'flood', 'gas'];
const MODS: Modifier[] = ['darkness', 'lowGravity', 'elite', 'timer', 'cursed'];

/** Seeded dungeon: entrance, 4-8 rooms with a midpoint checkpoint, a mini-boss or puzzle gate, and the vault. */
export function generateDungeon(id: string, seed: number, opts: { rooms?: number; modifiers?: Modifier[] } = {}): DungeonDef {
  const rng = mulberry32(seed);
  const n = opts.rooms ?? 4 + Math.floor(rng() * 5);
  const middle: RoomType[] = [];
  const pool: RoomType[] = ['combat', 'trap', 'combat', 'maze', 'rest', 'trap', 'combat', 'puzzle'];
  for (let i = 0; i < n; i++) middle.push(pool[Math.floor(rng() * pool.length)]!);
  middle[0] = 'combat';
  if (!middle.includes('trap')) middle[Math.min(1, n - 1)] = 'trap';
  middle.splice(Math.floor(middle.length / 2), 0, 'checkpoint');
  const gate: RoomType = rng() < 0.5 ? 'miniboss' : 'puzzle';
  const types: RoomType[] = ['entrance', ...middle, gate, 'vault'];
  const modifiers = opts.modifiers ?? (rng() < 0.7 ? [MODS[Math.floor(rng() * MODS.length)]!] : []);
  const elite = modifiers.includes('elite');
  const secretAt = 1 + Math.floor(rng() * (types.length - 3));
  const rooms: RoomDef[] = types.map((type, i) => {
    const z = -i * (ROOM_SIZE + CORRIDOR);
    const traps: TrapDef[] = [];
    if (type === 'trap') {
      const k = 2 + Math.floor(rng() * 3);
      for (let t = 0; t < k; t++) {
        const kind = TRAPS[Math.floor(rng() * TRAPS.length)]!;
        traps.push({ id: `r${i}t${t}`, kind, x: (rng() - 0.5) * 10, z: z + (t / Math.max(1, k - 1) - 0.5) * 12, w: kind === 'darts' ? 14 : 4, d: 3, damage: kind === 'collapse' ? 35 : kind === 'blades' ? 25 : 15, alwaysGoons: kind === 'gas' || kind === 'collapse' });
      }
    }
    return {
      id: `room:${i}`, type, x: 0, z, size: ROOM_SIZE, traps,
      enemies: type === 'combat' ? 3 + Math.floor(rng() * 4) : type === 'miniboss' ? 1 : 0,
      elite: elite || type === 'miniboss',
      mazeSeed: type === 'maze' ? Math.floor(rng() * 1e6) : undefined,
      secret: i === secretAt,
    };
  });
  return { id, seed, rooms, modifiers, timeLimit: modifiers.includes('timer') ? 60 * 8 : undefined };
}

/** Maze grid (cells x cells), recursive backtracker. 1 = wall. */
export function mazeGrid(seed: number, cells = 6): number[][] {
  const rng = mulberry32(seed);
  const N = cells * 2 + 1;
  const g = Array.from({ length: N }, () => Array<number>(N).fill(1));
  const stack: [number, number][] = [[0, 0]];
  g[1]![1] = 0;
  const seen = new Set(['0,0']);
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1]!;
    const nb = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dy]) => [cx + dx, cy + dy] as [number, number]).filter(([x, y]) => x >= 0 && y >= 0 && x < cells && y < cells && !seen.has(`${x},${y}`));
    if (!nb.length) { stack.pop(); continue; }
    const [nx, ny] = nb[Math.floor(rng() * nb.length)]!;
    g[cy + ny + 1]![cx + nx + 1] = 0;
    g[ny * 2 + 1]![nx * 2 + 1] = 0;
    seen.add(`${nx},${ny}`);
    stack.push([nx, ny]);
  }
  // Openings at the middle of the entry and exit walls.
  const mid = Math.floor(cells / 2) * 2 + 1;
  g[0]![mid] = 0;
  g[N - 1]![mid] = 0;
  g[1]![mid] = 0;
  g[N - 2]![mid] = 0;
  return g;
}
