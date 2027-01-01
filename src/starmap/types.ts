/** Sector map data and the events src/starmap emits. */

export type NodeKind = 'planet' | 'station' | 'point' | 'colony';
export type ZoneKind = 'safe' | 'asteroid' | 'nebula' | 'pirate';
export type EncounterKind = 'none' | 'pirates' | 'asteroids' | 'derelict' | 'distress' | 'goonSwarm';

export interface SectorNode {
  id: string;
  name: string;
  kind: NodeKind;
  /** Position on the 2D map, in map units (about 0..100). */
  pos: [number, number];
  /** Planet def id in src/data (planets only). */
  planet?: string;
  /** 1..3, shown as skulls. */
  difficulty?: number;
  /** Stations have a beacon from the start. */
  beacon?: boolean;
  blurb: string;
}

export interface SectorRoute {
  a: string;
  b: string;
  zone: ZoneKind;
  /** Map units. Fuel cost is distance times the zone's fuel factor. */
  distance: number;
}

export interface ZoneInfo {
  name: string;
  color: string;
  /** Fuel per map unit. */
  fuelPerUnit: number;
  /** Extra weight when planning the safest route. */
  risk: number;
  /** Radar is jammed (the ship's scanner shows nothing; the encounter director hides blips). */
  radarJammed: boolean;
  /** Weights the src/space/ encounter director uses on this zone. */
  encounterWeights: Partial<Record<EncounterKind, number>>;
  /** Chance per leg that an encounter happens at all. */
  encounterChance: number;
}

export type ColonyWarning = { kind: 'raid' | 'request'; text: string; at: number };

export interface ColonyInfo {
  id: string;
  /** The planet node the colony sits on. */
  node: string;
  name: string;
  beacon: boolean;
  warnings: ColonyWarning[];
}

export type RouteMode = 'cheapest' | 'safest';

export interface TravelLeg {
  from: string;
  to: string;
  zone: ZoneKind;
  fuel: number;
  encounter: EncounterKind;
}

export interface TripPlan {
  from: string;
  to: string;
  mode: RouteMode | 'beacon';
  legs: TravelLeg[];
  fuel: number;
}

export type TravelPhase = 'idle' | 'takeoff' | 'flight' | 'encounter' | 'arrival' | 'landing' | 'loading' | 'done' | 'failed';

export interface StarMapSave {
  v: 1;
  at: string;
  visited: string[];
  conquered: string[];
  colonies: ColonyInfo[];
  seed: number;
}

declare module '../core/EventBus' {
  interface GameEvents {
    /** Map state changed (position, conquest, colonies, warnings). */
    'starmap:changed': { at: string };
    /** A trip was planned and started. */
    'starmap:travelStarted': { trip: TripPlan };
    'starmap:phase': { phase: TravelPhase; trip: TripPlan | null; leg: number };
    /** Tells the src/space/ encounter director which zone the ship is in and how to weight encounters. */
    'starmap:zoneEntered': { zone: ZoneKind; weights: Partial<Record<EncounterKind, number>>; radarJammed: boolean; leg: TravelLeg };
    'starmap:encounter': { kind: EncounterKind; zone: ZoneKind; leg: TravelLeg };
    'starmap:encounterResolved': { kind: EncounterKind; outcome: 'won' | 'fled' | 'avoided' | 'lost' };
    'starmap:arrived': { node: string; planet?: string };
    /** Ask whoever loads planets (src/planets/) to load this planet. */
    'starmap:loadPlanet': { node: string; planet: string; seed: number };
    'starmap:fastTravel': { from: string; to: string; fuel: number };
    'starmap:travelFailed': { reason: string };
    /** Other systems can emit these to update the map. */
    'starmap:conquered': { planet: string };
    'starmap:colonyFounded': { colony: ColonyInfo };
    'starmap:colonyWarning': { colony: string; warning: Omit<ColonyWarning, 'at'> };
  }
}
