import type { StationId } from '../ship/stations';
import type { LandingOutcome, SeatResult, SequenceKind } from './types';

/** Empty seats get an easier automatic result. */
export const AUTO_SCORE: Record<StationId, number> = {
  pilot: 0.75, engineer: 0.8, navigator: 0.85, topGunner: 0.8, rearGunner: 0.8, damageControl: 0.8,
};
export const PERFECT_AT = 0.8;
export const ROUGH_AT = 0.5;

export function outcomeFor(kind: SequenceKind, combined: number): LandingOutcome {
  if (combined >= PERFECT_AT) return 'perfect';
  if (combined >= ROUGH_AT) return 'rough';
  return kind === 'landing' ? 'crash' : 'failedTakeoff';
}

/** Player seats count twice as much as autopilot seats, so a crew that plays badly can crash. */
export const PLAYER_WEIGHT = 2;

export function combine(seats: SeatResult[]): number {
  let sum = 0, w = 0;
  for (const s of seats) {
    const k = s.auto ? 1 : PLAYER_WEIGHT;
    sum += Math.max(0, Math.min(1, s.score)) * k;
    w += k;
  }
  return w ? sum / w : 0;
}

/** Ship effects per outcome: fuel delta (fraction of max fuel) and hull damage. */
export const EFFECTS: Record<LandingOutcome, { fuel: number; hull: number }> = {
  perfect: { fuel: 0.12, hull: 0 },
  rough: { fuel: 0, hull: 40 },
  crash: { fuel: -0.25, hull: 140 },
  failedTakeoff: { fuel: -0.15, hull: 20 },
};
