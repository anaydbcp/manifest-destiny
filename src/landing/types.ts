import type { StationId } from '../ship/stations';

export type SequenceKind = 'landing' | 'takeoff';
export type LandingOutcome = 'perfect' | 'rough' | 'crash' | 'failedTakeoff';

/** Code symbols the navigator reads out and the top gunner types (keys 1..4). */
export const CODE_SYMBOLS = ['▲', '●', '■', '◆'] as const;
export const CODE_NAMES = ['triangle', 'circle', 'square', 'diamond'] as const;

export interface SeatResult {
  station: StationId;
  /** Peer id (or 'local'), or null when the seat was empty and ran on autopilot. */
  player: string | null;
  score: number;
  auto: boolean;
}

export interface SequenceResult {
  id: number;
  kind: SequenceKind;
  outcome: LandingOutcome;
  /** 0..1 average of the six seat scores. */
  combined: number;
  seats: SeatResult[];
  /** Fuel added (+) or lost (−) and hull damage applied by the host. */
  fuelDelta: number;
  hullDamage: number;
}

export interface RecoveryPartView {
  id: string;
  name: string;
  state: 'ground' | 'camp' | 'carried' | 'installed';
  carrier: string | null;
  pos: [number, number, number];
}

export interface RecoveryView {
  active: boolean;
  done: boolean;
  parts: RecoveryPartView[];
  installed: number;
  total: number;
  camp: [number, number, number] | null;
}

declare module '../core/EventBus' {
  interface GameEvents {
    /** A landing or takeoff sequence started (seats are locked). */
    'landing:start': { id: number; kind: SequenceKind; duration: number; seed: number };
    /** The sequence ended. Save/ autosaves on this; ship stats are already applied by the host. */
    'landing:result': SequenceResult;
    /** Goon pressure source for src/goons/. `forceAttack` means start an attack (crash landings). */
    'landing:goonPressure': { amount: number; reason: 'crash' | 'failedTakeoff' | 'rough'; forceAttack: boolean; at: [number, number, number] };
    /** Crash recovery checklist (HUD and objectives can read it). */
    'landing:recovery': RecoveryView;
    /** All parts are back and installed: the ship can take off again. */
    'landing:recoveryComplete': { at: number };
    /** A player picked a part up from the natives' camp (npcs/ can react). */
    'landing:campVisit': { player: string; partId: string };
  }
}

export {};
