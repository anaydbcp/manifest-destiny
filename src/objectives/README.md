# src/objectives — Objective chains and stages for planet conquest.

Host-authoritative. Stages reveal one at a time: the objective panel (src/ui/) only hears about the next stage when the current one completes.

```ts
import { ObjectiveRunner, ObjectivePlaceholders } from '../objectives';
const obj = new ObjectiveRunner({ chain: 'chain.thessa.m1', crew: () => livingPlayers(), zones: { 'zone.thessa.uplink': { x, y, z, radius: 6 } } });
obj.linkUi();             // every machine
if (net.isAuthority) obj.start();
// update(dt): obj.update(dt)  (no-op on clients; runs defend timers)
```

Registers with save/ as `objectives` (stage, checkpoint, per-target progress) and emits `save:request { reason: 'stage' }` on every stage completion.

## Progress inputs (host)

| Stage type | Counts from |
| --- | --- |
| `collect` (and retrieve, with `carry: true`) | `objectives:collected { itemId }`; `objectives:carryStart` makes the carrier slow and unable to shoot via `objectives:carrier` |
| `kill` / hunt, `boss` | `enemies:enemyKilled` (by def id), `objectives:bossKilled { id }` |
| `puzzle` | `puzzles:solved { id, tag? }` (W7), `objectives:puzzleSolved { id }`, `dungeons:puzzleSolved` (room id). Each puzzle counts once per stage, toward its id, `puzzle.tag.<tag>` and `puzzle.any` |
| `dungeon` | `dungeons:vaultOpened` (dungeon id, or target `dungeon.any`) |
| `interact` / restore N relays | `objectives:interacted { targetId }` |
| `reach` | `objectives:reached { poiId }` |
| `npcQuest`, `escort` | `npcs:questDone { id, type }` (W9) toward its id, `npcQuest.<type>` (escort, rescue, repair, findItem, defend) and `npcQuest.any`; `objectives:npcQuestDone { id }` |
| `defend` | target count = seconds; charges while anyone stands in the zone, waves from src/enemies every `defendEvery` s |
| any | `objectives:credit { targetId, count? }` |

Boss stages spawn the boss (`bossEnemy` or the target id) at the target's zone.

## Outputs (every machine)

`ui:objectiveChain`, `ui:objectiveProgress`, `ui:toast`, `objectives:stageStarted { goonChance }` (goons/ can roll it), `objectives:stageCompleted`, `objectives:checkpointReset` (after `combat:crewWiped`), `objectives:planetConquered { planet, chain, reward, at }` (colony site and story beats). The host also emits `loot:roll` with the chain's reward table on conquest.

## Chains

`chains.ts` registers `chain.thessa.m1` (Milestone 1, placeholder targets): 3 survey drone parts → Veyari gate (two plates) → hold the drone uplink 45 s → the Rootmother. content/ (W12) replaces it with full chains. `Stage` extends `StageDef` with `carry`, `defendEnemies`, `defendEvery`, `bossEnemy`.

`ObjectivePlaceholders` draws stand-in pickups, plates, a gate wall and the defend ring, and emits the same events real content will, until planets/ and puzzles/ place real targets.

## Test

- `?scene=objectives`, multiplayer via `?scene=lobby&start=objectives`. Host keys: O skip stage, X crew wipe, J save, U load.
- Headless: `npx vite build --ssr src/objectives/test/sim.ts --outDir node_modules/.cache/objectives-sim --emptyOutDir && node node_modules/.cache/objectives-sim/sim.js`
