# src/landing — landing, takeoff and crash recovery (W5)

Dev scene: `?scene=landing` (offline starts you as pilot over a pad). **G** land, **T** take off (pilot or host), **N** move to the next free seat, **B** get out / back in on the ground, **E** pick up or install a part, **U** (host) hard autopilot so a solo tester can crash, **H** (host) hover over the pad again.

## LandingSequence(shipEntity, stationSystem, { pad?, landed? })
Every machine makes one. The host runs the sequence; clients play their seat's minigame.
- `request('landing' | 'takeoff')`: pilot or host asks the host to start. Host-side `start(kind)` returns an error string or null.
- Start calls `stations.lockSeats()`; the result calls `unlockSeats()`. Seat map comes from `stations.seats` at the start.
- `update(dt, input)` every fixed step, with `LandingPanel.takeInput()`. When landed and idle, the host pins the ship on the ground.
- `landed`, `crashSite`, `takeoffBlocker()` (null when takeoff is possible), `placeOnPad()` / `hover()` (host), `autoScale`.
- Registered with save/ as `landing` (landed, crash site, recovery parts), and emits `save:request` after every landing, takeoff and finished recovery.

### Seat minigames (16 s, all at once)
| Seat | Landing | Takeoff |
|---|---|---|
| Pilot | alignment bar, stop in green 3× (Space) | launch timing, 1 hit |
| Engineer | thrust balance, keep needle in moving band (A/D) | pressure release, 2 hits |
| Navigator | sees the 4-symbol pad code only they can read, reads it out | exit window, 2 hits |
| Top gunner | types the code (1 ▲ 2 ● 3 ■ 4 ◆, one retry), then shoots debris (J/K/L) | ground cover (J/K/L) |
| Rear gunner | anti-air turrets and native gliders (J/K/L) | ground cover (J/K/L) |
| Damage control | heat shield angle (A/D) | seal breaches (J/K/L) |

The host checks the code (`landing:getCode` only answers the navigator, or the top gunner when the navigator seat is empty). Empty seats score automatically (about 0.8, see `AUTO_SCORE`); player seats count double, so a crew that plays badly can still crash.

### Outcomes (`scoring.ts`)
Combined ≥ 0.8 **Perfect** (+12% fuel), ≥ 0.5 **Rough** (40 hull damage), else **Crash** (landing: 140 damage with engine damage, −25% fuel, recovery mission) or **Failed takeoff** (−15% fuel, 20 damage, stay landed and retry).

## RecoveryMission (`seq.recovery`)
After a crash, 6 parts scatter 35 to 145 m from the wreck and 2 sit in the natives' camp about 130 m away. Players carry one part at a time (`pickup(partId, pos)`, `install(pos)` within 9 m of the ship). Each part repairs some hull and parts; when all are in, takeoff unlocks. `drop(player, at?)` when a carrier goes down or leaves.

## Events
- `landing:start { id, kind, duration, seed }`, `landing:result { id, kind, outcome, combined, seats, fuelDelta, hullDamage }` (save/ can autosave on result).
- To src/goons/ (host only): a crash emits `goons:force { trigger: 'crash' }`, a normal landing emits `goons:landed` (starts the quiet period), and rough landings and failed takeoffs add `goons:pressure` (reason `loud`).
- `landing:recovery { active, done, parts, installed, total, camp }` (HUD checklist; the panel draws it), `landing:recoveryComplete`, `landing:campVisit { player, partId }` for npcs/.
- Drives src/ui through `ui:toast`, `ui:ping` (part markers) and `ui:prompt`.

Not done yet: other players' on-foot avatars in the dev scene (the real on-foot game uses src/player/), natives actively carrying parts (they sit in the camp).
