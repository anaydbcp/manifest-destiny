# src/content — tuned content for Thessa, Obrun and Kessrel (W12)

`import '../content'` registers everything on top of data/'s starter defs (same ids override) and logs any dangling references. `registerContent()` returns them.

- **Chains** (`chains.ts`): the full 5-stage conquest chains from the Game plan. Thessa: drone parts, split-symbol door, ruin dungeon with the Ruin Warden, the Veyari Beastlord, defend the claim beacon. Obrun: survey ship signal, light-beam lock, two parallel dungeons (east and west key halves), twin Kolm wardens, hold the shaft. Kessrel: sneak into the factory, power routing, Hammer and Lance mechs, the Aurek Titan, then the final choice (`interact` target `story.choice`). Two finale chains start after the choice: `chain.finale.authority` and `chain.finale.defiance` (`FINALE_CHAINS`).
- **Enemies** (`enemies.ts`): Veyari riders, Kolm miners and trappers, crystal crawlers, Aurek engineers, drones and patrol mechs, Authority troopers and enforcers, and all bosses. enemies/ looks these up in data/ first, so `spawnEnemy('boss.kessrel.titan', …)` works.
- **Loot** (`loot.ts`): common tables for Obrun and Kessrel, mini-boss and boss tables, and bigger chain rewards per planet.
- **Goon waves**: `goonwave.thessa`, `goonwave.obrun`, `goonwave.kessrel`, bigger on later planets (goons/ adds poppers and the Goon Mother itself). `PLANET_GOON_WAVE` maps planet to wave def for the GoonDirector's `waveDef` option.
- `PLANET_ENEMY_MIX`: weighted enemy ids per planet for spawners. `PLANET_ORDER` and `nextPlanet()`.
- Mission items: `item.drone-part`, `item.kolm-key-half`.

## Campaign: running a planet

```ts
import { Campaign } from '../content';
const runner = new ObjectiveRunner({ chain: Campaign.chainFor(planet.def.id), crew });
runner.linkUi();                                    // every machine
const campaign = new Campaign({ runner, planet, crew, puzzles, story });
scene.add(campaign.placeholders.root);
if (net.isAuthority) runner.start();
// update(dt): runner.update(dt); campaign.update(dt)   frame(dt): campaign.frame(dt)
```

- Objective zones from the planet's slots: claim beacons and the finale landers at the hub, the Aurek archive at a shrine POI, bosses at the boss arena, the Ruin Warden at the dungeon entrance, reach targets on tagged POIs (`wreck` on Obrun, `relay` on Kessrel).
- Places the chain's puzzle (split door, light beam, power routing) from puzzles/ on the planet's puzzle slot with the stage's target id, and forwards `puzzles:solved` to objectives/.
- Drone parts on Thessa as `ObjectivePlaceholders` pickups near POIs; dungeon stages count any vault (`dungeon.any`).
- Spawns stage enemies (the Ruin Warden, both twin wardens, both guardian mechs). The twin wardens only count when both die within 10 s; a lone dead warden rises again.
- Reach checks for POI targets, the final choice (`story:ending` credits `story.choice`), and after Kessrel it starts the finale chain the crew voted for.

Playtest checklist: `PLAYTEST.md`.
