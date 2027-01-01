import type { Vec3Like } from '../enemies/events';
import type { WeatherKind } from './profiles';

export type WorldEventKind = 'meteorShower' | 'migration' | 'supplyDrop' | 'piratePatrol';

export interface HazardZone {
  [k: string]: string | number;
  id: string;
  label: string;
  x: number;
  z: number;
  radius: number;
  dps: number;
  color: string;
}

declare module '../core/EventBus' {
  interface GameEvents {
    /** Every machine, about once a second. `t` is 0..1 (0 = midnight, 0.25 dawn, 0.5 noon, 0.75 dusk). */
    'ambient:time': { t: number; day: number; night: boolean };
    'ambient:nightfall': { day: number };
    'ambient:daybreak': { day: number };
    'ambient:weather': { kind: WeatherKind; label: string; zones: HazardZone[] };
    'ambient:worldEvent': { kind: WorldEventKind; phase: 'start' | 'end'; at: Vec3Like; text: string };
    /** Every machine: a meteor landed (visual crater, loot on the host). */
    'ambient:meteorImpact': { at: Vec3Like; radius: number };
  }
}

export {};
