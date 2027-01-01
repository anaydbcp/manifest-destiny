# src/player — third-person player controller, rig and camera

Dev scene: `?scene=player`. WASD move, Shift sprint (stamina), Space jump, C crouch, Q dodge roll, F jetpack (fuel), right mouse aim zoom, V shoulder swap, Z ping, E interact. Run into a box while airborne (jump toward it) to climb a ledge up to 1.9 m.

- `initPhysics()` / `createWorld(gravity)` / `addGround` / `addStaticBox`: shared Rapier (`@dimforge/rapier3d-compat`) helpers. Other folders create colliders in the same `RAPIER.World`.
- `PlayerController(id, world, spawn)`: simulation only. `applyInput(PlayerInput)` then `step(dt)` each fixed step; `getState()` / `setState(PlayerState)` for `src/net/` to drive and sync remote players. Has `health: HealthComponent` (0 hp → downed), `eye`, `aimDir`, `teleport()`, `setDowned()`.
- `toPlayerInput(inputFrame, yaw, pitch)`: core `InputFrame` → `PlayerInput` (absolute yaw/pitch).
- `PlayerRig`: visuals. `load(defaultRigConfig())` loads one whole Quaternius Ultimate Modular Character (default `quaternius-ultimate-modular-characters.characters.spacesuit`; `playerCharacters()` lists all 11, `?character=punk` or `saveCharacterChoice(id)` picks one) and drives an AnimationMixer with the clips inside that GLB: Idle_Gun/Idle, Walk, Run, Run_Back/Left/Right (strafing from velocity vs. facing), Roll (dodge), Idle_Gun_Pointing (aim), Death (downed), Interact (revive, climb). `playShoot()` and `playHit()` blend Gun_Shoot / HitRecieve over the current clip. The pack has no jump, fall, crouch or jetpack clips, so those reuse Idle_Neutral / Idle / Walk with a squash-and-lean pose as a stand-in. The Universal Animation Library uses another skeleton and isn't used. The toon capsule stays if the model fails to load. `sync(state)` for the local player, `pushRemote` + `interpolate(alpha)` for remote ones.
- `PlayerController` spawn: the constructor's `spawn` is the feet position (same as `teleport`).
- `ShoulderCamera`: over-the-shoulder camera with shoulder swap, aim zoom, wall collision and `aimPoint()`.
- `registerInteractable(collider, id)`: makes a collider an interact target.

Events: `player:interact { playerId, targetId, point }`, `player:ping { playerId, point }`, `player:downed`, `player:revived`, `player:dodge`, `player:jump`.
