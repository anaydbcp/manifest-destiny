import type { Json } from '../net';

/** Every puzzle type in this folder. */
export type PuzzleType =
  | 'splitDoor' // one player sees symbols, others press the matching buttons
  | 'mapTower' // one player has the top-down map and calls turns for the runner
  | 'pressurePlates' // plates held at once while enemies spawn
  | 'lightBeam' // mirrors, each on its own platform, route a beam to the receiver
  | 'powerRouting' // each switch flips part of the circuit (Kessrel)
  | 'memorySequence' // a colour sequence split across consoles
  | 'balanceBridge' // equal weight on two platforms lowers the bridge
  | 'relayRun'; // a door stays open only while a teammate holds a far lever

export const PUZZLE_TYPES: PuzzleType[] = ['splitDoor', 'mapTower', 'pressurePlates', 'lightBeam', 'powerRouting', 'memorySequence', 'balanceBridge', 'relayRun'];

/** A player as puzzles see them: an id (stable for the session) and a world position. */
export interface PuzzlePlayer {
  id: string;
  x: number;
  y: number;
  z: number;
}

/** What a maze looks like to the map-tower puzzle. dungeons/ can supply one (see `setMazeSource`). */
export interface MazeGrid {
  /** `walls[row][col]` true = wall. Row 0 is the far (north, -z) edge. */
  walls: boolean[][];
  start: [number, number];
  goal: [number, number];
}
export type MazeSource = (seed: number) => MazeGrid;

export interface PuzzleOptions {
  /** Same on every machine (used as the net entity id). */
  id: string;
  seed: number;
  /** World position of the puzzle's centre (floor level). */
  origin: [number, number, number];
  /** How many players are in the crew (1-6). Scales plates, consoles and so on. */
  crew: number;
  /** Tag for content, e.g. 'kessrel'. */
  tag?: string;
}

/** Reward for solving. The co-op route pays more than the solo route. */
export interface PuzzleReward {
  /** Loot rolls for loot/ (co-op 2, solo 1). */
  lootRolls: number;
  /** Materials for building/ (co-op 30, solo 12). */
  materials: number;
}

/** Fields every puzzle state has. */
export interface PuzzleStateBase {
  [k: string]: Json;
  solved: boolean;
  /** True when it was solved by one player or through the solo route. */
  solo: boolean;
}

declare module '../core/EventBus' {
  interface GameEvents {
    /** Fires on every machine when a puzzle is solved. dungeons/ and planets/ listen for their slot's id. */
    'puzzles:solved': { id: string; type: PuzzleType; solo: boolean; reward: PuzzleReward; tag?: string };
    /** Host: a puzzle wants enemies (pressure plates). enemies/ or dungeons/ spawn `count` near `point`. */
    'puzzles:spawnEnemies': { id: string; point: [number, number, number]; count: number };
    /** Host: a wrong answer (useful for goon pressure or a sound). */
    'puzzles:mistake': { id: string; type: PuzzleType };
  }
}
