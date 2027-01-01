import type { PlanetDef } from '../types';

export const PLANETS: PlanetDef[] = [
  {
    id: 'planet.thessa', name: 'Thessa', type: 'verdant', difficulty: 1,
    palette: { ground: '#4d7a4a', rock: '#7d7466', foliage: '#2f8f5b', accent: '#e8c15a', fog: '#8fb8a0', sun: '#fff1d0' },
    skybox: 'skybox.green', gravity: 9.0, hazards: ['toxicSwamp'], nativeFaction: 'veyari', chain: 'chain.thessa',
    kits: ['kenney-nature-kit'],
    seedRules: { villages: 2, poiMin: 3, poiMax: 4, dungeonsMin: 1, dungeonsMax: 2, resourceNodes: 24, beacons: 3, radius: 220 },
  },
  {
    id: 'planet.obrun', name: 'Obrun', type: 'cavern', difficulty: 2,
    palette: { ground: '#5a4e44', rock: '#3b3540', foliage: '#6b8f7a', accent: '#5fd3ff', fog: '#2a2633', sun: '#c9d4ff' },
    skybox: 'skybox.purple', gravity: 11.5, hazards: ['caveIn', 'darkness'], nativeFaction: 'kolm', chain: 'chain.obrun',
    kits: ['kenney-modular-cave-kit', 'kenney-nature-kit'],
    seedRules: { villages: 1, poiMin: 3, poiMax: 4, dungeonsMin: 2, dungeonsMax: 2, resourceNodes: 30, beacons: 3, radius: 200 },
  },
  {
    id: 'planet.kessrel', name: 'Kessrel', type: 'foundry', difficulty: 3,
    palette: { ground: '#3d3a3a', rock: '#5c4a3c', foliage: '#7a5a3a', accent: '#ff7a30', fog: '#5a3426', sun: '#ffb27a' },
    skybox: 'skybox.red', gravity: 8.5, hazards: ['heatVent', 'liveWire'], nativeFaction: 'aurek', chain: 'chain.kessrel',
    kits: ['kenney-space-kit', 'kenney-space-station-kit', 'kenney-modular-space-kit'],
    seedRules: { villages: 1, poiMin: 4, poiMax: 4, dungeonsMin: 1, dungeonsMax: 2, resourceNodes: 20, beacons: 4, radius: 240 },
  },
];
