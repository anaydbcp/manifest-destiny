# src/npcs — native villages, NPCs, dialogue, help quests, traders

Dev scene: `?scene=npcs` (a Veyari village on Thessa with an Authority trader). Together:
`?scene=lobby&start=npcs`. E talks (1–9 pick a line); ask the elder or a farmer for work.
Host debug keys: T +3 hours, K hurt the nearest villager, B burn the village, G start a goon
attack, H end it cleared.

```ts
import { NpcWorld, npcPlayerId } from '../npcs';
const npcs = new NpcWorld(scene, { ground: (x, z) => planet.heightAt(x, z) }); // every machine; ground keeps villages on the terrain
npcs.addVillage({ id: 'thessa.village.1', people: 'veyari', name: 'Rootfall', origin: [x, z], seed, authorityTrader: true });
npcs.update(dt, players);                                  // each fixed step; ids = npcPlayerId(peerId)
npcs.frame(dt, npcPlayerId(net.selfId), players);          // each frame
npcs.promptFor(me); void npcs.interact(me);                // E prompt and press
```

- **Villagers** (Quaternius modular characters, capsule fallback): elder, 2 guards, 3 farmers, a
  trader. Routines by hour (`npcs.hour`, 1 game hour = 30 s, `setHour` for weather/):
  farmers farm by day, guards patrol posts, traders keep the stall, everyone sleeps at night.
- **Reactions:** a `combat:hit` within 35 m raises the alarm (civilians run home, guards go to the
  threat). A goon attack near a village (`goons:waveStarted`) makes guards fight and emits
  `npcs:alliesJoin { count, at }`; clearing it (`goons:attackEnded`) gives +6 standing.
  If civilians fled and nobody died, the crew gets +5 for sparing them. `damageNpc(id, n)` on the
  host (combat/ hits on `npc:*` targets also land there). `burnVillage(id)`: −30, villagers flee.
- **Dialogue:** greetings per people and standing tier, plus a line about crew history (burned
  villages, defended, quests done, natives killed). Options: ask for work, trade, rumours, bye.
  `npcs:subtitle { speaker, text }` fires for every line.
- **Help quests** (one per village at a time, in this order): escort (the NPC follows the nearest
  player within 12 m; raiders ambush halfway), find an item, repair (two players fix it twice as
  fast), rescue (free a captive, walk them home), defend (keep the elder alive 60 s; raid waves
  every 15 s). Events: `npcs:questStarted`, `npcs:questDone { id, type, village, people }` (+10
  standing), `npcs:questFailed`. Attackers are requested with `npcs:raidWave { at, count }`.
- **Traders:** natives sell their material and fuel; Authority traders sell fuel, parts and ship
  upgrades unlocked by Authority standing. Prices × `reputation.priceMult`. Buying emits
  `npcs:purchase { playerId, itemId, price }` for loot/ to give the item. Credits live in the world
  state (300 each) until loot/ sets `npcs.wallet`.
- State syncs as the registered entity `npcs:world` and saves as `npcs`. Factions: see
  `src/factions/README.md`.

## Not done yet

- Villagers aren't combat targets yet (combat/ needs Rapier colliders registered for `npc:*`).
- Huts and stalls are toon primitives, not kit pieces. NPCs walk straight lines (no navmesh).
