# src/game — the main game loop (W13)

The default entry: opening the game shows the lobby (host or join by code); the host's **Start** sends everyone to `?scene=game`. `?scene=game` on its own plays solo. Every `?scene=` test page still works.

- `GameSession` (no DOM, runs headless): the crew ship with the six stations waits in orbit over the target planet; a landing sequence (src/landing/) puts the crew on the surface; every machine builds the same planet layout from `(planet, seed)` and runs content/'s `Campaign` on an `ObjectiveRunner`, with story/'s `StoryDirector` and `LorePickups`. Taking off after a conquest heads for the next planet (story's current planet). The host owns the phase (`game:phase { phase, planet, seed }`), and clients ask for it on join. On-foot positions go to the host at 5 Hz (`game:pos`) for objectives, lore and pickups. Registered with save/ as `game`.
- `MainGameScene` (`scene.ts`): draws it. In orbit there's the chase camera, the station panel and the landing minigames; **N** takes the next free seat, the pilot flies, **G** lands. On the planet it builds the real `Planet` (Rapier world) with a simple walker (WASD, mouse, Shift), the objective panel, story radio and lore; **E** picks up crash parts, **B** gets out or back in, **T** takes off.

Not wired yet: the full on-foot player controller, combat, enemies and goons on the planet surface, NPC villages, loot drops, colonies, the star map choice and ambient weather. Each has its own scene and exported setup; the next step is to attach them in `MainGameScene.onPhase('planet')` the way `EnemyNetArena` does for combat and enemies.

## Headless check
With the room server running (`cd worker && npm run dev`), from the repo root in two shells:
`ROLE=host node src/game/test/run.mjs` and `ROLE=client node src/game/test/run.mjs`. Both sit in seats, land on Thessa and reach stage 1; the client walks to a drone part and the host credits it.
