# src/enemies — Enemy AI and factions' combat units

Owned by the W3 enemy AI card (`feat/w3-enemies`). Host-authoritative: the host runs the AI, clients mirror snapshots.

## Use it from a scene

```ts
import { enemies, spawnEnemy, playerTarget } from '../enemies';

enemies.attach(scene);                       // adds enemies.root
enemies.nav.obstacles = [rocks, walls];      // steer around and block sight
enemies.nav.ground = [terrainMesh];          // optional; flat y = 0 if empty
const off = enemies.registerTarget(playerTarget(playerController)); // or any EnemyTarget
enemies.setPlayerCount(n);                   // HP and squad size scale up to 6 players
enemies.spawnGroup(['veyari_beast_rider', 'veyari_tamed_beast', 'veyari_tamed_beast'], centre, 3);
spawnEnemy('pirate_gunner', { x: 0, y: 0, z: 20 }); // the generic spawner goons (W4) reuse

// each fixed step / frame
enemies.update(dt);
enemies.frame(alpha, frameDt);
```

- **Damage in:** `enemies.damage(enemyId, amount, sourceTargetId, element?)`. A weakness element does 1.5x. Map raycast hits with `enemies.findByObject(hit.object)`; raycast against `enemies.hitboxes()`.
- **Damage out:** enemies call `takeDamage(dmg, enemyId)` on the target's `HealthComponent` (or `attackHandler`, see below), and emit `enemies:attack` for every swing or shot (hit or miss). Downed targets are still chased (squads focus them).
- **Net:** `linkEnemiesToNet(enemies, net)` registers the roster as one `net.entities` entity (`'enemies'`) and keeps `isHost` in step with `net.isAuthority`. Host snapshots are ~0.8 KB for 8 enemies; clients interpolate themselves. Without it: `setAuthority`, `getState()`, `setState()`.
- **Combat:** `linkEnemiesToCombat(enemies, combat)` gives every living enemy a kinematic Rapier capsule and a `CombatTarget` (team = faction), routes enemy attacks through `combat.applyHit` (shields, downed, kill feed), and turns every player in `combat.targets` into an enemy target. Both links return an unlink function; call them in `enter()` and unlink in `exit()`.

## Events (`bus`)

| Event | When |
| --- | --- |
| `enemies:spawned` | any spawn |
| `enemies:stateChanged` | AI state change (idle, patrol, alert, chase, attack, flee, dead) |
| `enemies:attack` | each attack, with `hit`, `damage`, `from`, `to` |
| `enemies:enemyKilled` | host only: `defId`, `faction`, `lootTable`, `position`, `source` (for loot drops) |
| `enemies:despawned` | body removed, 2.5 s after death |

## AI

- **States:** idle → patrol (wander around home, or follow a leader for tamed creatures) → alert (0.5 s, wakes the squad) → chase → attack → flee. Lost targets (6 s out of sight) send them back to patrol.
- **Behaviors** (from the def, or by faction): `melee` (Veyari riders, tamed beasts), `ranged` (pirate gunners: hold at ~70% of range, flank on alternating sides, back off when crowded, placeholder hitscan until combat/ weapons merge), `passive` (grazers: flee when approached or hurt, never attack), `predator` (stalkers: hunt alone).
- **Squad tactics** (`EnemyGroup`): shared alerts, surround slots for melee, flank arc for ranged, strong preference for downed players, one retreat when the squad drops to 40% of its size. Each hostile enemy also runs once when its HP falls under its `fleeAtHpFrac`.
- **Navigation:** steering with a fan of raycasts against `nav.obstacles`, separation between enemies, ground height from `nav.ground`. No navmesh yet.

## Defs

Any id in the `src/data/` registry works (`enemy.pirate.scrapper`, `enemy.goon.skitter` …): data behaviors map onto the AI (`swarm`, `tank`, `boss` → melee, `flyer` → ranged, wildlife melee → predator) and weakness maps are damage multipliers. `defs.ts` adds the W3 family defs (`veyari_beast_rider`, `veyari_tamed_beast`, `pirate_gunner`, `wildlife_grazer`, `wildlife_stalker`) with optional AI tuning; `EnemyDefLike` is `EnemyDef` plus those fields. Missing models render as toon primitive bodies coloured by faction.

## Test

- `?scene=enemies-net`: every family against real networked players (PlayerController, combat guns, downed and revive). Offline for one player; for 2–6, open `?scene=lobby&start=enemies-net` in each browser, host, join by code, press Start. Host keys 1–5 spawn families, K clears.
- `?scene=enemies`: quick offline arena with stand-in players and a second client mirror fed JSON snapshots; the overlay shows sync drift.
- Headless AI: `npx vite build --ssr src/enemies/test/sim.ts --outDir node_modules/.cache/enemies-sim --emptyOutDir && node node_modules/.cache/enemies-sim/sim.js`
- Headless combat link (real Rapier + CombatSystem): same with `test/combat.ts` and `enemies-combat`.
