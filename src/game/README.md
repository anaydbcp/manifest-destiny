# src/game — the main game loop (W13)

The default entry: opening the game shows the lobby (host or join by code); the host's **Start** sends everyone to `?scene=game`. `?scene=game` on its own plays solo. Every `?scene=` test page still works.

- `GameSession` (no DOM, runs headless): the crew ship with the six stations waits in orbit over the target planet; a landing sequence (src/landing/) puts the crew on the surface; every machine builds the same planet layout from `(planet, seed)` and runs content/'s `Campaign` on an `ObjectiveRunner`, with story/'s `StoryDirector` and `LorePickups`. Taking off after a conquest heads for the next planet (story's current planet). The host owns the phase (`game:phase { phase, planet, seed }`), and clients ask for it on join. On-foot positions go to the host at 5 Hz (`game:pos`) for objectives, lore and pickups. Registered with save/ as `game`.
- `MainGameScene` (`scene.ts`): draws it. In orbit there's the chase camera, the station panel and the landing minigames; **N** takes the next free seat, the pilot flies, **G** lands. On the planet it builds a `Surface`: the real `Planet`, networked players with the W2 controller and shoulder camera, W3 combat (LMB fire, R reload, hold E to revive), content/'s enemy mix at the points of interest, boss fights, goon attacks, native villages, loot drops, and the colony once the planet is conquered. **G** picks up or installs crash parts, **B** gets out or back in, **T** takes off. **M** in orbit opens the star map, and picking a planet flies there.

Not wired yet: weather and world events (src/ambient/ has no code yet), space encounters on the star map legs (they resolve as avoided), and the inventory and workbench screens. Add more surface systems as `src/game/plugins/<name>.ts` (see its README).

## Headless check
With the room server running (`cd worker && npm run dev`), from the repo root in two shells:
`ROLE=host node src/game/test/run.mjs` and `ROLE=client node src/game/test/run.mjs`. Both sit in seats, land on Thessa and reach stage 1; the client walks to a drone part and the host credits it.

## Saves and the headless smoke run

- The host's world autosaves every 2 minutes (and on landing, takeoff and stage completion through `save:request`). **O** opens the worlds screen (new world, continue, load, save now, export, import); only the host can save or load.
- `npx vite build --ssr src/game/test/smoke.ts --outDir node_modules/.cache/game-smoke --emptyOutDir && node node_modules/.cache/game-smoke/smoke.js` runs the real `MainGameScene` with no browser: orbit, then Thessa, Obrun and Kessrel surfaces with every plugin, and back to orbit. It fails on any thrown error or `console.error` and checks the HUD and objective events.
