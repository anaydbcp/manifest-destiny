# src/loot — loot drops, gear, inventory and modular gun crafting

Dev scene: `?scene=loot`. F kills the nearest goon/pirate dummy (drops loot), V opens a test vault, walk over drops to pick them up, I inventory, B workbench, K save, L load (localStorage).

**Gear only, no XP or levels.** `LootSystem` (every machine makes one; the host decides) rolls `LootTable`s from src/data on:
- `enemies:enemyKilled` (its `lootTable`), `dungeons:vaultOpened` (rolls plus fuel and ship parts), `goons:reward` (the clear crate, 1 roll; a clean sweep adds 2 more), crates and bosses. Anything else can emit `loot:roll { table, point, rolls?, source }` on the host.
- `combat:salvageCache`: a bled-out player's backpack **materials** (not gear) drop as a cache only they can see.
- `ship:destroyed`: `holdLossFraction` of every stack in the shared hold is lost.

**Individual vs shared:** items with `drop: 'individual'` (guns, gun parts, upgrades, goon jelly, cosmetics) are rolled separately for each crew member and visible only to their owner. `shared` items (fuel, ship parts, materials) go to the ship's hold. Rarity runs common → legendary; legendary guns carry a `special`. Set `loot.crew = () => [peerIds]` and `loot.positionOf(id)`.

- `Inventory`: per player a backpack (24 slots, stacks by `ItemDef.stackSize`), guns (`GunBuild { uid, gun, parts }`), equipped gun and permanent upgrades; plus the shared `hold`. `getState()/setState()` is the save hook (register with save/).
- **Permanent upgrades** apply on pickup and emit `loot:upgradeApplied { playerId, upgrade, stat, amount }` (health cores +20 max hp, shield cells +15, stamina modules +15, jetpack tanks +20). Each system applies its own stat; the test scene shows max hp.
- `Workbench`: `attach(gear, gunUid, partId)` / `detach(...)` move parts between backpack and gun, `craft(gear, hold, partId)` builds parts with a `cost` (shock/cryo/void cores cost goon jelly plus materials), and `stats(build)` runs combat's `computeStats`. Clients call `loot.workbench(op, args)` and `loot.equip(uid)`; the host validates.
- `buildGunModel(build)` puts part shapes on the gun by slot and rarity (swap in Sci-Fi Modular Guns parts once the asset manifest has them).
- `LootScreens`: inventory and workbench screens in `ui/` built from src/ui styles.

Events: `loot:dropSpawned`, `loot:dropTaken`, `loot:inventory`, `loot:upgradeApplied`, `loot:message`.
