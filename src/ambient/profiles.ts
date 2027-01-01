import { registerEnemyDefs, getEnemyDef } from '../enemies';

export type WeatherKind = 'clear' | 'rain' | 'swampFog' | 'dust' | 'caveIns' | 'heatStorm';
export type Particles = 'rain' | 'dust' | 'embers' | null;

export interface WeatherProfile {
  kind: WeatherKind;
  label: string;
  weight: number;
  /** Seconds it lasts (min, max). */
  duration: [number, number];
  /** Fog distance multiplier (smaller = thicker). */
  fog: number;
  particles: Particles;
  /** Health-draining zones that appear during this weather. */
  hazard?: { label: string; dps: number; radius: number; count: number; color: string };
}

export interface AmbientProfile {
  planet: string;
  /** Seconds for a full day and night. */
  dayLength: number;
  weather: WeatherProfile[];
  dayHerds: Array<{ enemy: string; count: number }>;
  predators: Array<{ enemy: string; count: number }>;
  nightCreatures: Array<{ enemy: string; count: number }>;
  patrol: { enemy: string; count: number };
  natives: string;
  /** Night light colour. */
  night: string;
}

export const NIGHT_GLIDER = 'ambient.night-glider';
export const NIGHT_CRAWLER = 'ambient.night-crawler';

const CLEAR: WeatherProfile = { kind: 'clear', label: 'Clear', weight: 3, duration: [60, 120], fog: 1, particles: null };

export const PROFILES: Record<string, AmbientProfile> = {
  'planet.thessa': {
    planet: 'planet.thessa', dayLength: 480, night: '#27325e', natives: 'veyari_tamed_beast',
    weather: [
      CLEAR,
      { kind: 'rain', label: 'Rain', weight: 3, duration: [50, 90], fog: 0.6, particles: 'rain' },
      { kind: 'swampFog', label: 'Swamp fog', weight: 2, duration: [40, 70], fog: 0.25, particles: null, hazard: { label: 'Toxic fog', dps: 4, radius: 9, count: 3, color: '#7fc24a' } },
    ],
    dayHerds: [{ enemy: 'wildlife_grazer', count: 5 }],
    predators: [{ enemy: 'wildlife_stalker', count: 1 }],
    nightCreatures: [{ enemy: NIGHT_GLIDER, count: 3 }],
    patrol: { enemy: 'pirate_gunner', count: 3 },
  },
  'planet.obrun': {
    planet: 'planet.obrun', dayLength: 420, night: '#1a1626', natives: 'veyari_tamed_beast',
    weather: [
      { ...CLEAR, weight: 2 },
      { kind: 'dust', label: 'Dust storm', weight: 3, duration: [40, 80], fog: 0.35, particles: 'dust' },
      { kind: 'caveIns', label: 'Tremors', weight: 2, duration: [30, 50], fog: 0.8, particles: 'dust', hazard: { label: 'Cave-in', dps: 12, radius: 5, count: 4, color: '#a08a6a' } },
    ],
    dayHerds: [{ enemy: 'wildlife_grazer', count: 3 }],
    predators: [{ enemy: 'wildlife_stalker', count: 2 }],
    nightCreatures: [{ enemy: NIGHT_CRAWLER, count: 4 }],
    patrol: { enemy: 'pirate_gunner', count: 3 },
  },
  'planet.kessrel': {
    planet: 'planet.kessrel', dayLength: 360, night: '#3a1a1a', natives: 'veyari_tamed_beast',
    weather: [
      CLEAR,
      { kind: 'heatStorm', label: 'Heat storm', weight: 3, duration: [40, 70], fog: 0.5, particles: 'embers', hazard: { label: 'Heat bloom', dps: 7, radius: 8, count: 4, color: '#ff6a2a' } },
    ],
    dayHerds: [{ enemy: 'wildlife_grazer', count: 2 }],
    predators: [{ enemy: 'wildlife_stalker', count: 1 }],
    nightCreatures: [{ enemy: NIGHT_CRAWLER, count: 3 }],
    patrol: { enemy: 'pirate_gunner', count: 4 },
  },
};

export function profileFor(planet: string): AmbientProfile {
  return PROFILES[planet] ?? PROFILES['planet.thessa']!;
}

let done = false;
/** Night-only creatures (wildlife behaviour from src/enemies; defs here until content/ moves them). */
export function registerAmbientDefs(): void {
  if (done) return;
  done = true;
  registerEnemyDefs([
    { id: NIGHT_GLIDER, name: 'Night Glider', faction: 'wildlife', model: 'quaternius-ultimate-monsters.flying.ghost', hp: 50, speed: 7, damage: 8, behavior: 'predator', sightRange: 26, lootTable: 'loot.thessa.common', color: '#9ad8ff' },
    { id: NIGHT_CRAWLER, name: 'Dusk Crawler', faction: 'wildlife', model: 'quaternius-ultimate-monsters.blob.mushnub', hp: 70, speed: 5.5, damage: 10, behavior: 'predator', sightRange: 20, lootTable: 'loot.thessa.common', color: '#5a6a8a' },
  ].filter((d) => !getEnemyDef(d.id)));
}
