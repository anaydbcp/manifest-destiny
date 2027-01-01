# src/player — third-person player controller, rig and camera

Dev scene: `?scene=player`. WASD move, Shift sprint (stamina), Space jump, Ctrl/C crouch, Q/Alt dodge roll, F jetpack (fuel), right mouse aim zoom, V shoulder swap, Z ping, E interact. Run into a box while airborne (jump toward it) to climb a ledge up to 1.9 m.

- `initPhysics()` / `createWorld(gravity)` / `addGround` / `addStaticBox`: shared Rapier (`@dimforge/rapier3d-compat`) helpers. Other folders create colliders in the same `RAPIER.World`.
- `PlayerController(id, world, spawn)`: simulation only. `applyInput(PlayerInput)` then `step(dt)` each fixed step; `getState()` / `setState(PlayerState)` for `src/net/` to drive and sync remote players. Has `health: HealthComponent` (0 hp → downed), `eye`, `aimDir`, `teleport()`, `setDowned()`.
- `toPlayerInput(inputFrame, yaw, pitch)`: core `InputFrame` → `PlayerInput` (absolute yaw/pitch).
- `PlayerRig`: visuals. `load(defaultRigConfig())` loads Quaternius modular character parts (manifest tag `character-part`) and UAL clips (tag `animation-library`) into an AnimationMixer; uses a toon capsule until those exist. `sync(state)` for the local player, `pushRemote` + `interpolate(alpha)` for remote ones.
- `ShoulderCamera`: over-the-shoulder camera with shoulder swap, aim zoom, wall collision and `aimPoint()`.
- `registerInteractable(collider, id)`: makes a collider an interact target.

Events: `player:interact { playerId, targetId, point }`, `player:ping { playerId, point }`, `player:downed`, `player:revived`, `player:dodge`, `player:jump`.
