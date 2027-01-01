export type RoomType = 'entrance' | 'combat' | 'trap' | 'puzzle' | 'maze' | 'secret' | 'rest' | 'checkpoint' | 'miniboss' | 'vault';
export type TrapKind = 'spikes' | 'blades' | 'darts' | 'collapse' | 'flood' | 'gas';
export type Modifier = 'darkness' | 'lowGravity' | 'elite' | 'timer' | 'cursed';

export interface TrapDef { id: string; kind: TrapKind; x: number; z: number; w: number; d: number; damage: number; alwaysGoons: boolean }
export interface RoomDef {
  id: string;
  type: RoomType;
  /** Room center (world, y=0 floor). Rooms run along -Z from the entrance. */
  x: number;
  z: number;
  size: number;
  traps: TrapDef[];
  /** Combat/miniboss: enemies to clear before the doors open. */
  enemies: number;
  elite: boolean;
  /** Maze rooms: grid walls (1 = wall), re-rolled on each entry. */
  mazeSeed?: number;
  /** A hidden side room hangs off this room. */
  secret?: boolean;
}

export interface DungeonDef {
  id: string;
  seed: number;
  rooms: RoomDef[];
  modifiers: Modifier[];
  /** Seconds for the timer modifier. */
  timeLimit?: number;
}

declare module '../core/EventBus' {
  interface GameEvents {
    'dungeons:entered': { dungeonId: string; modifiers: Modifier[] };
    'dungeons:roomEntered': { dungeonId: string; roomId: string; type: RoomType };
    /** Combat rooms: enemies/ spawns `count` enemies at these points and reports deaths with `dungeon.enemyDied(roomId)`. */
    'dungeons:spawnEnemies': { dungeonId: string; roomId: string; count: number; elite: boolean; points: [number, number, number][] };
    'dungeons:roomLocked': { roomId: string };
    'dungeons:roomCleared': { roomId: string };
    'dungeons:checkpoint': { dungeonId: string; roomId: string; point: [number, number, number] };
    'dungeons:trapSpotted': { trapId: string; kind: TrapKind; by: string };
    'dungeons:trapDisarmed': { trapId: string; by: string };
    'dungeons:trapTriggered': { trapId: string; kind: TrapKind; targetId: string; damage: number };
    /** Raises goon pressure (goons/ decides when an attack starts). */
    'dungeons:goonPressure': { amount: number; reason: string };
    /** Always start a goon attack now (some traps, the vault). */
    'dungeons:goonAttack': { reason: string; point: [number, number, number] };
    /** A puzzle room slot is ready; puzzles/ places its piece and calls `dungeon.solvePuzzle(roomId)`. */
    'dungeons:puzzleSlot': { dungeonId: string; roomId: string; anchor: [number, number, number] };
    'dungeons:puzzleSolved': { roomId: string };
    'dungeons:secretFound': { roomId: string; by: string };
    'dungeons:vaultOpened': { dungeonId: string; lootTable: string; rolls: number; extra: string[]; point: [number, number, number] };
    'dungeons:timerExpired': { dungeonId: string };
  }
}
