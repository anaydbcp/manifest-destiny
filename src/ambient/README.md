# src/ambient — Weather, day and night, wildlife and world events (W11).

Host-authoritative; the host keeps clients in step with `net.broadcast`.

```ts
import { AmbientSystem, AmbientFx } from '../ambient';
const ambient = new AmbientSystem({ planet: 'planet.thessa', combat, crew: () => livingPlayers() }); // every machine
const fx = new AmbientFx(scene, camera, ambient);  // every machine; call after the scene's lights exist
if (net.isAuthority) ambient.start();
// update(dt): ambient.update(dt)   frame(_, dt): fx.frame(dt)
```

- **Day and night:** `t` runs 0..1 (0 midnight, 0.5 noon) over the planet's `dayLength` (Thessa 8 min, Obrun 7, Kessrel 6). `AmbientFx` dims and tints the scene's own lights, sky and fog (dusk glow, night colour per planet). Events: `ambient:time` (1 Hz), `ambient:nightfall`, `ambient:daybreak`.
- **Weather** per planet (`profiles.ts`): Thessa clear / rain / swamp fog (toxic zones), Obrun dust storms / tremors (cave-in zones), Kessrel heat storms (heat-bloom zones). Fog thickens, rain / dust / ember particles follow the camera. Hazard zones drain health through `combat.applyHit` while you stand in them. Event: `ambient:weather { kind, zones }`.
- **Wildlife** (behaviour from src/enemies): day herds of grazers, predators that patrol the herd and bring animals down, night-only creatures (Night Glider, Dusk Crawler, defined here) that fade at dawn.
- **World events** every 1.5 to 3 min, or `startEvent(kind)`: `meteorShower` (8 impacts that hurt, drop `loot.parts` via `loot:roll`, and add goon pressure), `migration` (a grazer herd crosses the area), `supplyDrop` (pirates and natives fight over a crate; touch it for `loot.vault`), `piratePatrol` (pirates walk a loop between points). Event: `ambient:worldEvent { kind, phase }`, `ambient:meteorImpact`.
- Save: registers `ambient` (planet, time of day, day number).

## Test

- `?scene=ambient&planet=thessa` (obrun, kessrel), `&speed=10` for a fast day. Host keys: H next weather, M meteors, G migration, U supply drop, Y patrol, J +3 hours. Multiplayer: `?scene=lobby&start=ambient`.
- Headless: `npx vite build --ssr src/ambient/test/sim.ts --outDir node_modules/.cache/ambient-sim --emptyOutDir && node node_modules/.cache/ambient-sim/sim.js`

## Not done yet

- Hooking it into the real planet scene (planets/ would create it on `planets:loaded`). Pirates and natives don't target each other in the enemy AI, so the supply-drop fight is simulated damage between them.
