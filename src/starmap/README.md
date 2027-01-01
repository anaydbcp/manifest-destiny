# src/starmap — Sector star map and travel between planets

Owned by the W10 star map card (`feat/w10-starmap`). Host-authoritative.

## Use it

```ts
import { starmap, MapScreen } from '../starmap';

starmap.attachNet();                 // host answers travel requests, clients mirror state
starmap.handlers = {                 // wire the real systems (defaults are timers)
  takeoff: (trip) => landing.takeoff(...),           // resolve false on a failed takeoff
  flyLeg: (leg, i, trip) => flyUntilArrived(leg),     // src/ship flight for one leg
  encounter: (kind, leg) => space.runEncounter(kind), // 'won' | 'fled' | 'avoided' | 'lost'
  land: (node) => landing.land(...),
  loadPlanet: (node, seed) => loadPlanet(node.planet!, seed),
  fuel: () => ship.stats.fuel,
  spendFuel: (n) => ship.addFuel(-n),
};
const map = new MapScreen(starmap);  // map.toggle() on M
await starmap.request('obrun', 'safest'); // clients too (goes through hostCall)
```

## Sector

- **Nodes** (`sector.ts`): Meridian Relay (Authority station, home beacon), Thessa (difficulty 1), Obrun (2), Kessrel (3), and three points in space: Derelict hauler, Rustline den, The Veil.
- **Zones** on each route: safe lane, asteroid belt, nebula (radar jammed), pirate space. Each zone has fuel per map unit, a risk weight for the safest route, the chance of an encounter per leg and encounter weights.
- **Planning:** `plan(to, 'cheapest' | 'safest')` (Dijkstra). Fuel cost is distance times the zone's fuel factor. `planBeacon(to)` needs a beacon at both ends (the relay, or a colony with a beacon), has no encounters and costs 35% of the cheapest route's fuel.
- **Map screen:** coloured routes by zone, conquered planets in green, beacons as dashed rings, the crew's position as a yellow marker, and a side panel with difficulty, conquest, colony and warnings, fuel cost, route zones, route mode, Travel and Beacon fast travel.

## Travel flow

`travel(to, mode)` runs: takeoff (when leaving a planet or colony) → for each leg: `starmap:zoneEntered` (tells the src/space/ encounter director the zone weights and whether radar is jammed), fuel spent, `flyLeg`, then an encounter if one was rolled (seeded, so every client sees the same) → arrival → landing → `starmap:loadPlanet` and `loadPlanet`. A failed takeoff or landing, a lost ship or too little fuel ends the trip with `starmap:travelFailed`.

## Events

| Event | When |
| --- | --- |
| `starmap:travelStarted` | a trip starts, with its legs and fuel |
| `starmap:phase` | takeoff, flight, encounter, arrival, landing, loading, done, failed |
| `starmap:zoneEntered` | each leg, with `weights` and `radarJammed` for src/space/ |
| `starmap:encounter` / `starmap:encounterResolved` | an encounter on a leg |
| `starmap:arrived`, `starmap:loadPlanet` | at the destination |
| `starmap:fastTravel` | beacon fast travel |
| `starmap:changed` | any map state change |

Other systems update the map by emitting `starmap:conquered { planet }` (it also marks conquest on `objectives:planetConquered`, when a chain ends), `starmap:colonyFounded { colony }` and `starmap:colonyWarning { colony, warning: { kind: 'raid' | 'request', text } }` (colonies, NPCs).

## Save

Registered with `src/save/` as `starmap`: position, visited nodes, conquered planets, colonies with beacons and warnings, and the encounter seed.

## Test

- `npm run dev`, open `?scene=starmap`. Click a planet, then Travel. K conquers the planet you're on and founds a colony with a beacon there, R refuels, M toggles the map. Go to Thessa, press K, fly to the relay, then use Beacon fast travel back to Thessa.
- The dev scene uses `stubHandlers` (timers), because src/landing, src/space and src/planets don't export takeoff, encounter or planet-load functions on main yet.
