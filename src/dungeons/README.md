# src/dungeons — rooms, traps, modifiers, vaults

Dev scene: `?scene=dungeon&seed=7` (add `&mod=darkness,cursed` to force modifiers). F strikes the nearest stand-in sentinel, C crouch spots traps from further away, hold E on a spotted trap for 2 s to disarm it, E on the cracked wall opens a secret room, E on the chest opens the vault. Going down puts you back at the checkpoint.

- `generateDungeon(id, seed, { rooms?, modifiers? })`: entrance → 4–8 rooms (combat, trap corridors, maze, rest, puzzle) with a **checkpoint** in the middle → **mini-boss or puzzle gate** → **vault**. One room hides a secret side room. Random modifier (70%): `darkness`, `lowGravity`, `elite`, `timer` (8 min), `cursed` (no healing in rest rooms, double vault rolls).
- `Dungeon(def, world, scene)`: builds floors, walls, corridors, doors and lights from boxes (Kenney Modular Dungeon / Cave Kit tiles can replace them once imported), and runs it (host calls `update(dt)`). `actors` are players (id, health, position, teleport, crouching?); `enemyActors` are enemies that traps can hurt too (lure enemies into traps).
- **Combat and mini-boss rooms** seal both doors on entry and emit `dungeons:spawnEnemies { roomId, count, elite, points }`. enemies/ spawns them and calls `dungeon.enemyDied(roomId)`. Until that's wired, `useFallbackEnemies` spawns sentinels with `HealthComponent`s (`hitSentinel(point, range, dmg)`).
- **Puzzle rooms** emit `dungeons:puzzleSlot { roomId, anchor }`. puzzles/ places a piece and calls `dungeon.solvePuzzle(roomId)`. A built-in fallback lights three pressure plates.
- **Traps:** spikes, swinging blades, dart walls, collapsing floors, flooding, gas vents. Each can be spotted (`dungeons:trapSpotted`), disarmed (`dungeon.disarm(actor, holding, dt)`) or triggered. Tripping one raises goon pressure (`dungeons:goonPressure`); gas and collapse always start a goon attack (`dungeons:goonAttack`).
- **Mazes** re-roll their walls each time you enter. **Rest rooms** heal 12 hp/s unless cursed.
- **Vault:** opens once the gate room is cleared. It emits `dungeons:vaultOpened { lootTable: 'loot.vault', rolls, extra: [fuel, engine part] }` for loot/ and always `dungeons:goonAttack { reason: 'vault' }`.

Other events: `dungeons:entered`, `dungeons:roomEntered`, `dungeons:roomLocked`, `dungeons:roomCleared`, `dungeons:checkpoint`, `dungeons:trapDisarmed`, `dungeons:trapTriggered`, `dungeons:secretFound`, `dungeons:puzzleSolved`, `dungeons:timerExpired`.
