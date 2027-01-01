/** Colony pieces, costs and the events src/building emits. */

export type PieceKind = 'core' | 'habitat' | 'generator' | 'wall' | 'turret' | 'refinery' | 'greenhouse' | 'workbench' | 'shipyard' | 'beacon';

export interface PieceDef {
  kind: PieceKind;
  name: string;
  /** Item id -> count, paid from colony storage (then the crew's hold). */
  cost: Record<string, number>;
  /** Positive makes power, negative uses it. */
  power: number;
  hp: number;
  /** Footprint in grid cells. */
  size: [number, number];
  /** Item id -> amount per minute while powered. */
  produces?: Record<string, number>;
  /** Damage per second against raiders (turrets, walls soak). */
  dps?: number;
  /** Goon pressure added when built. */
  pressure: number;
  /** Kenney Space Kit model id. */
  model: string;
  color: string;
}

export const PIECES: Record<PieceKind, PieceDef> = {
  core: { kind: 'core', name: 'Colony core', cost: {}, power: 4, hp: 1500, size: [2, 2], pressure: 0, model: 'kenney-space-kit.structure_detailed', color: '#4fd1ff' },
  habitat: { kind: 'habitat', name: 'Habitat', cost: { 'mat.alloy': 6, 'mat.fiber': 4 }, power: -1, hp: 400, size: [2, 2], pressure: 6, model: 'kenney-space-kit.hangar_smalla', color: '#d8d2c4' },
  generator: { kind: 'generator', name: 'Generator', cost: { 'mat.alloy': 5, 'mat.crystal': 2 }, power: 6, hp: 300, size: [1, 1], pressure: 8, model: 'kenney-space-kit.machine_generator', color: '#ffd23f' },
  wall: { kind: 'wall', name: 'Wall', cost: { 'mat.alloy': 2 }, power: 0, hp: 600, size: [1, 1], pressure: 2, model: 'kenney-space-kit.corridor_wall', color: '#8a8fa0' },
  turret: { kind: 'turret', name: 'Turret', cost: { 'mat.alloy': 6, 'mat.crystal': 3 }, power: -2, hp: 350, size: [1, 1], dps: 18, pressure: 6, model: 'kenney-space-kit.turret_double', color: '#ff6b5e' },
  refinery: { kind: 'refinery', name: 'Refinery', cost: { 'mat.alloy': 8, 'mat.crystal': 2 }, power: -3, hp: 350, size: [2, 1], produces: { 'res.fuel': 6 }, pressure: 10, model: 'kenney-space-kit.machine_barrellarge', color: '#c98b4a' },
  greenhouse: { kind: 'greenhouse', name: 'Greenhouse', cost: { 'mat.fiber': 8, 'mat.alloy': 2 }, power: -2, hp: 250, size: [2, 2], produces: { 'mat.fiber': 3, 'item.heal-pack': 1 }, pressure: 4, model: 'kenney-space-kit.hangar_roundglass', color: '#6fd3a8' },
  workbench: { kind: 'workbench', name: 'Workbench', cost: { 'mat.alloy': 4, 'mat.fiber': 2 }, power: -1, hp: 200, size: [1, 1], produces: { 'mat.alloy': 1 }, pressure: 3, model: 'kenney-space-kit.desk_computer', color: '#b0a8ff' },
  shipyard: { kind: 'shipyard', name: 'Shipyard', cost: { 'mat.alloy': 14, 'mat.crystal': 4 }, power: -3, hp: 500, size: [3, 3], produces: { 'res.hull-plate': 1 }, pressure: 12, model: 'kenney-space-kit.platform_large', color: '#9fb4c8' },
  beacon: { kind: 'beacon', name: 'Beacon', cost: { 'mat.alloy': 6, 'mat.crystal': 4 }, power: -2, hp: 250, size: [1, 1], pressure: 5, model: 'kenney-space-kit.satellitedish_large', color: '#4fd1ff' },
};

export const GRID = { cells: 16, cellSize: 3 };

export interface Piece {
  id: string;
  kind: PieceKind;
  cell: [number, number];
  /** 0..3 quarter turns. */
  rot: number;
  hp: number;
}

/** 'crew' is another host's crew (W12 PvP raids, src/building/raids/). */
export type RaidSource = 'pirates' | 'natives' | 'goons' | 'crew';

export interface Raid {
  id: string;
  source: RaidSource;
  /** Total raider HP left; turrets grind it down. */
  strength: number;
  maxStrength: number;
  /** Raider damage per second to pieces, core last. */
  dps: number;
  /** Seconds until it arrives. */
  eta: number;
}

export interface ColonyState {
  id: string;
  planet: string;
  name: string;
  status: 'active' | 'fallen';
  pieces: Piece[];
  storage: Record<string, number>;
  stability: number;
  raid: Raid | null;
  /** Crew is on this planet (turrets alone defend when false). */
  crewHere: boolean;
  nextRaidIn: number;
}

declare module '../core/EventBus' {
  interface GameEvents {
    /** A conquered planet's landing zone is ready for a colony (objectives/ emits this on conquest). */
    'building:siteUnlocked': { planet: string; name?: string };
    'building:colonyFounded': { colony: string; planet: string; name: string };
    'building:placed': { colony: string; piece: Piece };
    'building:removed': { colony: string; pieceId: string };
    'building:refused': { colony: string; reason: string };
    /** Building raises goon pressure (src/goons/ listens). */
    'building:goonPressure': { colony: string; amount: number };
    'building:storage': { colony: string; storage: Record<string, number> };
    'building:stability': { colony: string; stability: number };
    'building:beaconChanged': { colony: string; planet: string; beacon: boolean };
    /** Every machine: colony state was replaced from a save or the host's broadcast; redraw views. */
    'building:synced': { colonies: string[] };
    'building:raidWarning': { colony: string; planet: string; source: RaidSource; eta: number };
    'building:raidStarted': { colony: string; raid: Raid };
    'building:raidEnded': { colony: string; source: RaidSource; defended: boolean };
    'building:pieceDestroyed': { colony: string; pieceId: string; kind: PieceKind };
    /** Core destroyed: the planet is back under native control. */
    'building:colonyFallen': { colony: string; planet: string };
    /** objectives/ can start the 10-minute retake chain on this. */
    'building:retakeAvailable': { colony: string; planet: string; minutes: number };
    'building:colonyRetaken': { colony: string; planet: string };
  }
}
