# src/ship — the shared crew ship: flight, stats, hull, fuel, ship death (stations in `stations/`, W5)

Dev scene: `?scene=ship` (offline, or from the lobby). Pilot: W/S thrust, mouse pitch/yaw, A/D roll, Space/C lift, Shift boost (fuel + heat), Q brake (kills drift), K = destroy the ship (test). Everyone else rides and sees the chase camera. There's no interior.

- `ShipSim(id)`: host-authoritative flight and stats. Full 3D flight with drift (Newtonian with light drag), boost, brake, roll. `applyInput(ShipInput)` + `step(dt)`, `getState()` / `setState()` (JSON; also the save hook for `save/`).
- Stats: hull, fuel, shields (absorb damage first, regen after 4 s), heat (boost heats, overheat blocks boost). Part slots **engine** (weak engine = less thrust and turn), **turret**, **comms** with public `damagePart(part, amount)` / `repairPart(part, amount)`. Also `damage(amount, part?)`, `repairHull`, `addFuel`, `power` (engineer's engine/shield/gun split, W5).
- Collisions: `sim.obstacles` is a list of spheres (asteroids, debris). Impacts over 3 m/s damage shields then hull; big ones damage a part.
- **Ship death:** at 0 hull, `ship:destroyed` fires with the tow point (`sim.towTarget()`, set by starmap/planets), `holdLossFraction: 0.3` for loot/ to apply to the shared hold, and a repair cost added to `stats.repairDebt`. `restore()` brings it back at half hull; `payDebt(n)` pays it off.
- `ShipEntity`: the ship as a registered `NetEntity` (same id on every machine, `owner` = pilot's peer id). Loads the first manifest model tagged `ship` (Kenney Space Kit / Ultimate Space Kit), else a low-poly placeholder.
- `ChaseCamera`: behind and above, with lag and speed FOV. `buildAsteroidField(...)`, `buildStarfield()` for test and space scenes.

Events: `ship:stats { shipId, stats }` (on change), `ship:impact`, `ship:partDamaged`, `ship:partRepaired`, `ship:destroyed`, `ship:repaired`.

Not done yet: registering with `save/` (it has no API yet; use `getState/setState`), the Kenney space skybox (starfield placeholder), networked test with real players riding.
