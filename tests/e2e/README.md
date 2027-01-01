# tests/e2e — headless end-to-end test, 2 players

Two headless players, each in its own worker thread with its own copy of the game, join one room on an in-process stand-in for the room server (`room.mjs`, same routing and host-key rules as `worker/src/room.ts`). The host drives the loop and both players check what they see:

1. **Lobby:** host gets a join code, the joiner joins with it.
2. **Setup:** content defs validate; ship, stations, landing, space, star map, enemies, goons, objectives and loot on both machines.
3. **Travel:** star map trip Obrun → Thessa with a real takeoff sequence, a forced pirate encounter on the first leg (stand-in gunners shoot every contact), and a real landing. The joiner must see the encounter, both results and the map phases.
4. **Objectives:** Thessa's first two stages; the joiner's panel must reveal them one by one.
5. **Goon attack:** forced attack; the joiner sees the meter and the goons through net sync, then CLEARED.
6. **Loot:** a vault roll; the joiner picks up one of its drops through the host.
7. **Save and reload:** host saves to the room, loses progress, reloads; objectives and star map come back. The joiner can't save.
8. **Colony from a client:** the joiner sees the host's colony, builds a piece, removes it and stores backpack materials, all through the host, and its Colony object updates live.
9. **Cross-folder events:** `puzzles:solved` and `npcs:questDone` complete objective stages, and an escaped space tail raids the colony (the FIX cards from the event audit).
9. **Game plugins:** `src/game/plugins/ambient.ts` runs weather and day/night on both machines, and `src/game/plugins/space.ts` routes a star map encounter (which the game scene answers with 'avoided') to the space director, so pirates fight the ship and the joiner sees it.

```
npx vite build --ssr tests/e2e/client.ts --outDir node_modules/.cache/e2e --emptyOutDir && node tests/e2e/run.mjs
npx tsc --noEmit -p tests/e2e/tsconfig.json   # typecheck the test
```

Exit code 1 on any failed check. Takes about a minute (the landing and takeoff minigames run in real time).

The test wires the systems itself, the way the W13 game scene (`src/game/`) should. Once that merges, point step 2 at its entry instead.

Not covered: rendering, DOM UI, input, the real Cloudflare Worker (use `src/net/test/sync.test.mjs` against `wrangler dev` for that), and on-foot combat.
