# src/content — tuned content for Thessa, Obrun and Kessrel (W12)

`import '../content'` registers everything on top of data/'s starter defs (same ids override) and logs any dangling references. `registerContent()` returns them.

- **Chains** (`chains.ts`): the full 5-stage conquest chains from the Game plan. Thessa: drone parts, split-symbol door, ruin dungeon with the Ruin Warden, the Veyari Beastlord, defend the claim beacon. Obrun: survey ship signal, light-beam lock, two parallel dungeons (east and west key halves), twin Kolm wardens, hold the shaft. Kessrel: sneak into the factory, power routing, Hammer and Lance mechs, the Aurek Titan, then the final choice (`interact` target `story.choice`). Two finale chains start after the choice: `chain.finale.authority` and `chain.finale.defiance` (`FINALE_CHAINS`).
- **Enemies** (`enemies.ts`): Veyari riders, Kolm miners and trappers, crystal crawlers, Aurek engineers, drones and patrol mechs, Authority troopers and enforcers, all bosses, and the popper goon and Goon Mother that src/goons/ names.
- **Loot** (`loot.ts`): common tables for Obrun and Kessrel, mini-boss and boss tables, and bigger chain rewards per planet.
- **Goon waves**: `goonwave.thessa`, `goonwave.obrun`, `goonwave.kessrel` (later planets add poppers and the Goon Mother). `PLANET_GOON_WAVE` maps planet to wave def for the GoonDirector's `waveDef` option.
- `PLANET_ENEMY_MIX`: weighted enemy ids per planet for spawners. `PLANET_ORDER` and `nextPlanet()`.
- Mission items: `item.drone-part`, `item.kolm-key-half`.

Playtest checklist: `PLAYTEST.md`.
