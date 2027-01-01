# src/game/plugins — extra surface systems

Each `<name>.ts` here exports `install(ctx: GamePluginContext)`, called on every machine each time the crew lands (ctx: `scene`, `net`, `session`, `surface`, `planetId`). Return `{ update(dt), frame(alpha, dt), dispose() }` as needed; `dispose` runs on takeoff. Use only exported APIs. Combat, enemies, bosses, goons, villages, loot and the colony are already in `Surface.ts`; plugins are for what comes next (weather and world events once src/ambient/ lands, extra HUD, test tools).
