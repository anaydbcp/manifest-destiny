# src/game/plugins — extra surface systems

Each `<name>.ts` here exports `install(ctx: GamePluginContext)`, called on every machine each time the crew lands (ctx: `scene`, `net`, `session`, `surface`, `planetId`). Return `{ update(dt), frame(alpha, dt), dispose() }` as needed; `dispose` runs on takeoff. Use only exported APIs. Combat, enemies, bosses, goons, villages, loot and the colony are already in `Surface.ts`; plugins are for what comes next (weather and world events once src/ambient/ lands, extra HUD, test tools).

A plugin can also export `installSession(ctx: GameSessionContext)` (ctx: `scene`, `net`, `session`): called once when the game scene starts, stepped in every phase (orbit, trips, surface), disposed when the scene exits. Use it for systems that run off the planet, like `space.ts` (encounters on star map trips). `ambient.ts` uses `install` (per landing).
