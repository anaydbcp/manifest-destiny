# src/building — Colonies and building after conquest

Owned by the W9 colonies card (`feat/w9-colonies`). Host-authoritative. Raids between hosts (W12) go in `src/building/raids/`.

## Use it

```ts
import { colonies, ColonyView } from '../building';

colonies.attachNet();                                    // host answers build requests, clients mirror state
bus.emit('building:siteUnlocked', { planet: 'planet.thessa' }); // a site with a core; `objectives:planetConquered` does the same on the host
const c = colonies.byPlanet('planet.thessa')!;
await colonies.request(c.id, 'turret', [3, 4]);          // any client; the host pays from colony storage
colonies.setCrewPlanet('planet.obrun');                  // turrets defend alone elsewhere
colonies.update(dt);                                     // host, every fixed step while the world runs
const view = new ColonyView(c); scene.add(view.root); view.sync();
```

## Pieces

16 by 16 grid of 3 m cells around the colony core. Kenney Space Kit models, with toon boxes until they load.

| Piece | Cost | Power | Does |
| --- | --- | --- | --- |
| Colony core | free, placed at the site | +4 | if destroyed, the colony falls |
| Habitat | 6 alloy, 4 fiber | -1 | +2 stability |
| Generator | 5 alloy, 2 crystal | +6 | power |
| Wall | 2 alloy | 0 | soaks raids first, +2 stability (up to 6 walls) |
| Turret | 6 alloy, 3 crystal | -2 | 18 damage per second to raids, +5 stability (up to 4) |
| Refinery | 8 alloy, 2 crystal | -3 | 6 fuel a minute |
| Greenhouse | 8 fiber, 2 alloy | -2 | 3 fiber and 1 heal pack a minute |
| Workbench | 4 alloy, 2 fiber | -1 | 1 alloy a minute |
| Shipyard | 14 alloy, 4 crystal | -3 | 1 hull plate a minute |
| Beacon | 6 alloy, 4 crystal | -2 | beacon fast travel to this colony |

- A piece that uses power can't be built without enough generator capacity. If power falls short later (a generator destroyed), production and turrets run at the powered share.
- Every piece adds goon pressure (`building:goonPressure`).
- Production only happens while the host's world runs `update()`.
- `item.heal-pack` is registered in src/data from here.

## Stability and raids

- **Stability** drifts 3 points a minute toward a target: 60 plus defenses and habitats, plus a fifth of native reputation (`colony.reputation`, set by src/factions/), minus pirate pressure (`colony.piratePressure`, e.g. from a space tail), goon heat (`colony.goonHeat`, after goon attacks), broken defenses and a power shortfall.
- **Raids** come every 3 to 11 minutes (sooner at low stability): goons when goon heat is high, natives when reputation is below -20, pirates otherwise. `building:raidWarning` comes 30 seconds ahead (the star map shows it). Raiders hit walls, then turrets, then other pieces, the core last. Turrets grind the raid down while the crew is away. When the crew is there, the real fight calls `colony.damageRaid(amount)`.
- **Tails:** when the crew ignores a ship tailing them in space (`space:tailEscaped`), their newest standing colony gets a pirate raid 60 to 120 s later, with `building:raidWarning` 45 s ahead and `starmap:colonyWarning { kind: 'raid' }`.
- **Losing a colony:** when the core falls, `building:colonyFallen` fires, the planet is back under native control, pieces are gone and half the storage is lost. `building:retakeAvailable { minutes: 10 }` lets objectives/ start the short retake chain, and `colony.retake()` puts a fresh core back.
- **Beacons:** `colonies.beacons()` lists active colonies with a beacon, and `building:beaconChanged` fires when one appears or is lost. The star map (W10) uses it for fast travel.

## Save

Registered with `src/save/` as `colonies`: every colony's pieces, storage, stability, raid and reputation.

## Test

- `npm run dev`, open `?scene=colony`. 1 to 9 pick a piece, click to build, Q rotates, X removes, G adds materials, [ and ] change time speed (up to x120), T sends the crew away, R starts a raid, and after a fall, Y finishes the retake chain.
- Headless (tested): built 9 pieces (power 16 of 13, with the right refusals), 10 minutes of production gave 59 fuel, 10 heal packs and more fiber, a pirate raid on 3 turrets was defended with no losses, a large goon raid with no turrets made the colony fall, retake brought the core back, and save and restore kept everything.
