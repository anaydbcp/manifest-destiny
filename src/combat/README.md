# src/combat — on-foot combat: weapons, damage, friendly fire, downed, revive, death

Dev scene: `?scene=combat` (offline), or set `setLobbyStartScene('combat')` and start from `?scene=lobby` for 2+ players. LMB fire, RMB aim, R reload, 1–5 guns (rifle, shotgun, shock SMG, burn mortar, sniper), V melee, hold E next to a downed teammate to revive, K hurt yourself 40 (test). Dummies have a red weak-point head and respawn after 3 s.

**Host-authoritative.** Every machine makes one `CombatSystem(world)`; clients send `combat.fire(req)` / `combat.melee()` / `combat.setReviving()` through `net.hostCall`, the host raycasts in its Rapier world and broadcasts results. On the host or offline it all runs locally.

- `Weapon(gunDef, parts)`: client cadence, magazine, reload, recoil bloom, `currentSpread(aiming)`. `computeStats(gun, parts)` applies `GunPartDef` mods (used by the W8 workbench). `FAMILY_CROSSHAIR` maps gun family → crosshair style.
- `combat.targets.add(target, shield?)`: anything shootable. `CombatTarget` = id, name, team (`'crew'` for players), `HealthComponent`, collider handles, weak-point colliders, element weaknesses, `position()`, and for players `onRevive`, `onRespawn`, `backpackMaterials`. Enemies/goons register theirs the same way.
- `combat.applyHit(shooter, weapon, target, damage, element, point, weak)`: host entry point for enemy attacks, traps and explosions too.
- `combat.friendlyFire` (0..1, default 1 = full) and `combat.respawnPoint(id)` are host settings. `combat.slowFactor(id)` gives the cryo slow for movement code.

**Rules:** friendly fire at full damage between `crew` targets. Elements: shock chains to 2 nearby targets of the same team at 50%, cryo slows 45% for 2.5 s, burn does 6 dps for 3 s, void skips shields. Weak points ×`weakPointMult` (default 2). Melee 35 damage at 2.2 m. Players at 0 hp go **downed** for 30 s (crawl, sidearm only); a teammate holds interact for 4 s within 2.2 m to revive at 35% hp; bleeding out drops a salvage cache with backpack materials and respawns at `respawnPoint` after 10 s with gear kept; if every crew member is down or dead, `combat:crewWiped` fires for objectives/.

**Events (every machine, on the bus):** `combat:hit` (shooter, target, damage, weak, kill, element, point, friendly), `combat:killFeed` (killer, victim, weapon, friendly, downed), `combat:downed`, `combat:reviveProgress`, `combat:revived`, `combat:bledOut`, `combat:respawned`, `combat:salvageCache`, `combat:crewWiped`, `combat:projectile`.

`NetPlayer` wraps `PlayerController` + `PlayerRig` as a `NetEntity` (kind `combat-player`, compact wire state), so later scenes can spawn real networked players the same way.
