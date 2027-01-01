import type { SectorNode, SectorRoute, ZoneInfo, ZoneKind } from './types';

/** The Meridian sector: the three native worlds, the Authority relay and points in space. */
export const SECTOR_NODES: SectorNode[] = [
  { id: 'relay', name: 'Meridian Relay', kind: 'station', pos: [12, 52], beacon: true, blurb: 'Meridian Expansion Authority relay. Refuel and resupply. Home beacon.' },
  { id: 'thessa', name: 'Thessa', kind: 'planet', planet: 'planet.thessa', pos: [34, 30], difficulty: 1, blurb: 'Verdant world of the Veyari beast riders.' },
  { id: 'obrun', name: 'Obrun', kind: 'planet', planet: 'planet.obrun', pos: [62, 66], difficulty: 2, blurb: 'Cavern world. The Kolm dig deep and guard their vaults.' },
  { id: 'kessrel', name: 'Kessrel', kind: 'planet', planet: 'planet.kessrel', pos: [88, 34], difficulty: 3, blurb: 'Foundry world of the Aurek. Heavy defenses.' },
  { id: 'hauler', name: 'Derelict hauler', kind: 'point', pos: [50, 18], blurb: 'A dead ore hauler drifting in the belt. Salvage, maybe company.' },
  { id: 'den', name: 'Rustline den', kind: 'point', pos: [78, 82], blurb: 'Pirate anchorage. Lawless space all around it.' },
  { id: 'veil', name: 'The Veil', kind: 'point', pos: [70, 44], blurb: 'Nebula pocket. Radar goes dark inside.' },
];

export const SECTOR_ROUTES: SectorRoute[] = [
  { a: 'relay', b: 'thessa', zone: 'safe', distance: 28 },
  { a: 'relay', b: 'obrun', zone: 'safe', distance: 52 },
  { a: 'thessa', b: 'hauler', zone: 'asteroid', distance: 20 },
  { a: 'hauler', b: 'kessrel', zone: 'asteroid', distance: 40 },
  { a: 'thessa', b: 'veil', zone: 'nebula', distance: 38 },
  { a: 'veil', b: 'kessrel', zone: 'nebula', distance: 20 },
  { a: 'veil', b: 'obrun', zone: 'safe', distance: 24 },
  { a: 'thessa', b: 'obrun', zone: 'asteroid', distance: 44 },
  { a: 'obrun', b: 'den', zone: 'pirate', distance: 22 },
  { a: 'den', b: 'kessrel', zone: 'pirate', distance: 48 },
];

export const ZONES: Record<ZoneKind, ZoneInfo> = {
  safe: { name: 'Safe lane', color: '#6fd3a8', fuelPerUnit: 0.5, risk: 0, radarJammed: false, encounterChance: 0.25, encounterWeights: { derelict: 2, distress: 1, pirates: 1 } },
  asteroid: { name: 'Asteroid belt', color: '#c9a66b', fuelPerUnit: 0.6, risk: 8, radarJammed: false, encounterChance: 0.6, encounterWeights: { asteroids: 5, derelict: 2, pirates: 1 } },
  nebula: { name: 'Nebula (radar jammed)', color: '#b07cff', fuelPerUnit: 0.45, risk: 12, radarJammed: true, encounterChance: 0.55, encounterWeights: { goonSwarm: 2, pirates: 2, distress: 1 } },
  pirate: { name: 'Pirate space', color: '#ff6b5e', fuelPerUnit: 0.55, risk: 20, radarJammed: false, encounterChance: 0.8, encounterWeights: { pirates: 6, derelict: 1 } },
};

/** Fast travel between two beacons costs this fraction of the cheapest route's fuel. */
export const BEACON_FUEL_FRACTION = 0.35;
