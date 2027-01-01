import type { ZoneKind } from '../starmap/types';

/** Encounters the space director runs. The first five map onto the star map's encounter kinds. */
export type SpaceEncounterKind = 'ambush' | 'tail' | 'distress' | 'derelict' | 'asteroidStorm' | 'trader' | 'goonNest' | 'rival';
export type SpaceOutcome = 'won' | 'fled' | 'avoided' | 'lost';

declare module '../core/EventBus' {
  interface GameEvents {
    /** Every machine. */
    'space:encounterStarted': { id: string; kind: SpaceEncounterKind; zone: ZoneKind | null; text: string };
    /** Every machine. */
    'space:encounterEnded': { id: string; kind: SpaceEncounterKind; outcome: SpaceOutcome };
    /** Host: a tail wasn't dealt with; it will raid the crew's colony later (building/ listens). */
    'space:tailEscaped': { zone: ZoneKind | null; at: number };
    /** Host: the crew docked with a derelict and restored its power. Boarding interiors hook in here. */
    'space:derelictBoarded': { encounterId: string; lootTable: string };
    /** Host: an Authority trader is alongside. */
    'space:traderOffer': { encounterId: string; offers: Array<{ item: string; amount: number; text: string }> };
    /** Every machine: goon pods clinging to the hull (0 = clear). */
    'space:podsLatched': { count: number };
  }
}

export {};
