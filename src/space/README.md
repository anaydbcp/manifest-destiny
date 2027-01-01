# src/space — Space encounters and enemy ships (W10).

Host-run. Enemy ships, missiles and goon pods join the stations' `targets`, so gunners, the navigator's radar and marks, and damage control's countermeasures all work on them. They hurt the crew ship only through `ShipSim.damage()`.

```ts
import { SpaceDirector } from '../space';
const space = new SpaceDirector(stations);   // every machine; actors sync through net.entities ('space')
scene.add(space.root);
// update(dt): space.update(dt) (AI on the host)   frame(_, dt): space.frame(dt)
await space.run('ambush', 'pirate');         // host; resolves 'won' | 'fled' | 'avoided' | 'lost'
new StarMap({ ...handlers, encounter: space.encounterHandler() });  // plugs into the star map
```

## Encounters

| Kind | What happens | Ends |
| --- | --- | --- |
| `ambush` | 3-4 fighters, an interceptor (missiles), a gunship; a carrier launching fighters in pirate space | all dead = won, 1200 m away or 4 min = fled |
| `tail` | a ship shadows 300 m behind | shot down = won; after 60 s it leaves (`space:tailEscaped`, for building/'s colony raids) = avoided |
| `distress` | a beacon; half are real (fuel, hull, `loot:roll`), half are pirate traps that spring when you get close | won / fled / avoided |
| `derelict` | a station; dock within 60 m below 8 m/s, engineer routes ≥1.5 power to engines (or wait 20 s docked solo) | `space:derelictBoarded` + `loot:roll` = won |
| `asteroidStorm` | 40 s of rocks streaming at the ship (ship obstacles, so normal impacts and breaches) | won |
| `trader` | Authority trader: `space:traderOffer`, +20 fuel, 40 hull | won |
| `goonNest` | a nest launches goon pods that latch onto the hull (3 hull/s each, `space:podsLatched`) until shot off | nest dead = won |
| `rival` | slot for the PvP card: `setRivalHandler(fn)` | the handler's outcome; avoided if empty |

Star map kinds map in `pick()`: pirates → ambush (25% tail, some rival once set), asteroids → storm, derelict, distress (40% trader in safe lanes), goonSwarm → goon nest. Every encounter emits `space:encounterStarted` and `space:encounterEnded` on every machine. Ship loss (`ship:destroyed`) ends it as lost.

## Test

- `?scene=space`: the ship with six stations (Tab to pick a seat). Host: Shift+1..8 start each encounter, Shift+0 stops. Multiplayer: `?scene=lobby&start=space`.
- Headless: `npx vite build --ssr src/space/test/sim.ts --outDir node_modules/.cache/space-sim --emptyOutDir && node node_modules/.cache/space-sim/sim.js`

## Not done yet

- Derelict interiors you board on foot (Space Station Kit) and the power-up puzzle inside: boarding is docking + engineer power for now; `space:derelictBoarded` is the hook.
- Trader shop screen: `space:traderOffer` lists offers; the trade is automatic for now.
