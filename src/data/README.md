# src/data — shared typed data definitions and registry

`import { defs, loadStarterDefs, rollLoot } from '../data'` — importing registers the starter defs. Look up with `defs.get(kind, id)`, list with `defs.all(kind)`, add or override from `content/` with `defs.register(kind, [...])`. `defs.validate()` returns dangling references. Self-test: `npx tsx src/data/selftest.ts`.

Kinds: `item`, `gun`, `gunPart`, `enemy`, `planet`, `loot`, `chain`, `goonWave`. Ids are dotted strings (`gun.rifle.survey`, `planet.thessa`). Model, icon and skybox fields are asset-manifest ids (`public/assets/manifest.json`); `assets.instance(id)` shows a placeholder until the id exists, so data can name assets before they're imported.

## ItemDef
`id`, `name`, `icon`, `rarity` (common → legendary), `category` (gun, gunPart, upgrade, shipResource, material, goonJelly, cosmetic), `drop` (`individual` = each player's own, `shared` = ship hold), `stackSize?`, `description?`, `ref?` (GunDef/GunPartDef id). Every gun and part also exists as item `item.<def id>`.

## GunDef
`family` (pistol, rifle, smg, shotgun, sniper, launcher, beam), `mode` (hitscan/projectile), `fireRate` shots/s, `damage` per hit (per pellet), `spread` degrees, `magazine`, `reload` s, `range` m, `element` (none, shock, cryo, burn, void), `pellets?`, `projectileSpeed?` m/s, `recoil?` degrees, `model`, `crosshair?`, `special?` (legendary effect id).

## GunPartDef
`slot` (barrel, stock, scope, magazine, core), `rarity`, `mods` (`add` / `mul` on GunDef numeric stats), `element?` (cores), `model`, `cost?` (item id → count; strong cores cost goon jelly).

## EnemyDef
`faction` (veyari, kolm, aurek, pirate, wildlife, goon, authority), `model`, `hp`, `speed` m/s, `damage`, `weaknesses?` (element → multiplier), `weakPointMult?`, `lootTable`, `behavior` (melee, ranged, swarm, tank, flyer, boss).

## PlanetDef
`type` (verdant/cavern/foundry), `palette` (ground, rock, foliage, accent, fog, sun hex), `skybox`, `gravity` m/s², `hazards`, `nativeFaction`, `chain`, `kits` (asset packs the generator may use), `seedRules` (villages, POI min/max, dungeons min/max, resource nodes, beacons, radius m), `difficulty` 1–3. Starter: Thessa, Obrun, Kessrel.

## LootTable
`rolls`, `emptyChance?` per roll, weighted `entries` (`item`, `weight`, `min?`, `max?`; `item: 'table:<id>'` rolls a nested table), `guaranteed?`. `rollLoot(defs, id, rng)` returns `{ item, count }[]`.

## ObjectiveChainDef / StageDef
Chain: `planet`, `name`, `stages`, `reward` (loot table). Stage: `type` (kill, collect, interact, escort, defend, dungeon, puzzle, boss, reach, npcQuest), `title`, `targets` (`id`, `count`, `label?`), `reveal` text (stages are revealed one at a time), `checkpoint`, `goonChance?`.

## GoonWaveDef
`waves` (goon enemy ids and counts for 1 player, optional `delay` s), `perPlayerScale` (extra fraction per player after the first; `scaleGoonCount(base, players, scale)`), `maxPlayers` 6, `lootTable`.
