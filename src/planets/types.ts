import type { Hazard } from '../data/types';

export type SlotKind = 'hub' | 'village' | 'poi' | 'dungeon' | 'bossArena' | 'resource' | 'beacon' | 'puzzle';

/** A placed slot. Other folders fill slots (npcs/ fills villages, dungeons/ fills entrances, ...). */
export interface PlanetSlot {
  id: string;
  kind: SlotKind;
  x: number;
  y: number;
  z: number;
  radius: number;
  /** For resources: which material. For POIs: a flavor tag. */
  tag?: string;
}

export interface HazardZone {
  id: string;
  kind: Hazard;
  x: number;
  z: number;
  radius: number;
  /** Damage per second while inside (toxicSwamp, heatVent pulses, liveWire). */
  dps: number;
}

export interface PlanetLayout {
  planetId: string;
  seed: number;
  size: number;
  /** Terrain resolution (segments per side). */
  res: number;
  heights: Float32Array;
  slots: PlanetSlot[];
  hazards: HazardZone[];
}

declare module '../core/EventBus' {
  interface GameEvents {
    'planets:loaded': { planetId: string; seed: number; slots: number };
    'planets:hazard': { targetId: string; kind: Hazard; damage: number };
    'planets:caveIn': { x: number; z: number; radius: number };
    'planets:beaconActivated': { beaconId: string; by: string };
    'planets:fastTravel': { targetId: string; beaconId: string; point: [number, number, number] };
  }
}
