# src/puzzles — co-op communication puzzles

Eight self-contained puzzles that need 2+ players talking (outside voice chat), each with a slower
**solo route** for a smaller reward. State is host-authoritative: every puzzle is a registered
`NetEntity` (same id on every machine), interactions go to the host with `net.hostCall`.

Dev scene: `?scene=puzzles` (solo). Together: open `?scene=lobby&start=puzzles` in two tabs, host,
join, press Start. WASD, Shift, mouse, **E** to interact.

| Type | Co-op route | Solo route |
| --- | --- | --- |
| `splitDoor` | Only the player on the seer pad sees the 4 symbols; others press the buttons 14 m away (buttons need someone on the pad when 2+ players are present). | Walk between pad and buttons. |
| `mapTower` | Tower player gets a top-down map with teammates' dots and calls turns for the runner. | Tower lever lights the path for 6 s. |
| `pressurePlates` | 2–4 plates (by crew) held at once for 5 s; enemies are requested every 4 s while any plate is held. | Drop a weight (holds a plate 10 s, one at a time). |
| `lightBeam` | Each mirror sits on its own pad; an unattended mirror slips back after 15 s, so players hold mirrors. | Turn all three within 15 s. |
| `powerRouting` | Switches flip parts of the circuit; only the player on the monitor pad sees the live nodes. 14 presses max, then reset. Tag `kessrel`. | Walk back and forth. |
| `memorySequence` | Sequence (4 + consoles) split across 2–4 consoles; enter it on the keypad. | Archive console plays it all at 1.5 s per colour. |
| `balanceBridge` | Equal weight (≥1 each) on both platforms for 3 s lowers the bridge. | Counterweight lever. |
| `relayRun` | Door stays open only while a teammate stands on the far lever pad; reach the goal. | Timed lever: 6 s to sprint 22 m. |

A solve counts as **solo** if one player was in the room or the solo route was used.
Reward: co-op `{ lootRolls: 2, materials: 30 }`, solo `{ lootRolls: 1, materials: 12 }`.

## Using a puzzle (dungeons/, planets/)

```ts
import { PuzzleManager, puzzlePlayerId } from '../puzzles';
const puzzles = new PuzzleManager(scene);                 // every machine
puzzles.add('lightBeam', { id: `dng1:room3`, seed, origin: [x, 0, z], crew: net.peers.size || 1 });
// each fixed step (ids: puzzlePlayerId(peerId), i.e. peer id or 'local' offline):
puzzles.update(dt, players);                              // host simulates, everyone passes players
// each frame:
puzzles.frame(puzzlePlayerId(net.selfId), players, dt);
// local player pressed E:
void puzzles.interact(me);                                // also `puzzles.nearest(me)` for a prompt
bus.on('puzzles:solved', ({ id, solo, reward }) => { if (id === 'dng1:room3') dungeon.solvePuzzle('room3'); });
```

- `puzzles.blockers()` returns world-space `Box3`s (closed doors, maze walls) for physics hosts.
- `setMazeSource(seed => MazeGrid)` lets dungeons/ supply the map tower's maze; otherwise it builds
  a seeded 7×7 maze (`generateMaze`).
- Puzzles take about 30 × 30 m around their origin (the map tower reaches 24 m to the −x side).

Events (`types.ts`): `puzzles:solved { id, type, solo, reward, tag }` (every machine),
`puzzles:spawnEnemies { id, point, count }` (host; enemies/ or dungeons/ spawn),
`puzzles:mistake { id, type }` (host; goon pressure or a sound).

## Not done yet

- The test scene's capsules don't collide, so walls and doors are visual there; `blockers()` is how a real room blocks them.
- Props are toon primitives, not kit models.
