export type StationId = 'pilot' | 'rearGunner' | 'topGunner' | 'engineer' | 'navigator' | 'damageControl';
export const STATIONS: StationId[] = ['pilot', 'rearGunner', 'topGunner', 'engineer', 'navigator', 'damageControl'];
export const STATION_LABEL: Record<StationId, string> = {
  pilot: 'Pilot', rearGunner: 'Rear gunner', topGunner: 'Top gunner', engineer: 'Engineer', navigator: 'Navigator', damageControl: 'Damage control',
};
/** Hotspot positions on the ship model (ship-local, faces -Z). */
export const HOTSPOTS: Record<StationId, [number, number, number]> = {
  pilot: [0, 1.2, -1.6], topGunner: [0, 1.5, 0.6], rearGunner: [0, 0.3, 4.3],
  engineer: [1.8, 0.2, 2.2], navigator: [-1.8, 0.2, 2.2], damageControl: [0, -0.6, 1.2],
};
export const HOP_TIME = 1.5;

/** Something turrets can shoot and the navigator can see (space/ and enemies register these). */
export interface SpaceTarget {
  id: string;
  name: string;
  kind: 'fighter' | 'missile' | 'pirate' | 'goon' | 'drone' | 'rival';
  radius: number;
  position(): { x: number; y: number; z: number };
  /** Host: apply turret damage; `weak` when the navigator marked it. */
  damage(amount: number, weak: boolean): void;
  alive(): boolean;
}

export interface Seats {
  [station: string]: string | null;
}

declare module '../../core/EventBus' {
  interface GameEvents {
    /** Seat map changed (peer id or '' offline per station, null = empty/autopilot). */
    'stations:seats': { seats: Seats; locked: boolean };
    /** A player started/finished moving to a seat. */
    'stations:hop': { player: string; to: StationId; done: boolean };
    'stations:turretFire': { station: StationId; from: [number, number, number]; dir: [number, number, number]; hit: string | null; auto: boolean };
    'stations:marked': { targetId: string; by: string; until: number };
    'stations:countermeasure': { at: number };
    'stations:callout': { text: string; level: 'info' | 'warn' | 'danger' };
    'stations:breach': { id: string; part: 'hull' | 'engine' | 'turret' | 'comms'; severity: number };
    'stations:patched': { id: string; by: string };
  }
}
