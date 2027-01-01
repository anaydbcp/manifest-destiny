# src/enemies/bosses — Boss framework and the W8 bosses

Owned by the W8 bosses card (`feat/w8-bosses`). Host-authoritative, built on `src/enemies/`: every boss part (body, weak spot, pylon, core) is an ordinary enemy, so net sync, combat colliders, AI and HP bars come from the enemy manager. A fight class gates each part's damage and runs the mechanics.

## Use it from a scene

```ts
import { bosses, createBossFight } from '../enemies/bosses';

// after enemies.attach / linkEnemiesToNet / linkEnemiesToCombat:
const offs = [bosses.linkNet(net), bosses.linkCombat(combat)];
bosses.add(createBossFight('aurek-titan', 'kessrel-arena', arenaCentre, 28)); // starts when a player walks in
// exit(): offs.forEach((f) => f()); bosses.clear();
```

- The director hooks `enemies.events` `moved`, so scenes don't call an update. It reads the crew from `combat.targets` (or set `bosses.players` yourself).
- Kinds: `beastlord`, `kolm-twins`, `aurek-titan`, `mech-warden`. `bosses.start(id)` skips the trigger; `bosses.reset(id)`.
- Core pull (Titan): call `bosses.interact(playerId, holding)` when interact is pressed and released (any machine).
- Host side, the director also emits goons/'s `goons:bossFight { active }` (no goon attacks during a fight) and objectives/'s `objectives:bossKilled { id }` on a win, plus `loot:roll` for the boss table.

## Fight rules

- **Arena trigger:** a living player inside `radius` starts the fight. **Reset:** the whole crew down for 2 s, or everyone more than 2x radius away for 12 s, resets it to full health (5 s cooldown).
- **Health scaling:** `bossHpScale(players)` = 1 + 0.5 per extra player (3.5x at 6), rescaled live when players join or leave.
- **Veyari Beastlord** (`boss.thessa.beastlord`): hide takes 15%. The glowing weak spot sits on the rear or a flank and moves every 7 s (4.5 s in phase 2); it takes 3x, but nothing from whoever the beast is targeting. Solo: 1.5x from the target. At 50% it calls 2 tamed hounds.
- **Twin Kolm wardens** (`boss.obrun.kolm-twins`): a warden at 0 HP is knocked down (can't move, attack or be hurt). Drop the other within 10 s and both die; otherwise it rises at 40%.
- **Aurek Titan** (`boss.kessrel.aurek-titan`): phase 1 to 66%; phase 2 shielded, 3 pylons must all break within 4 s of the first (else they recharge), arena `titan-pylons`; phase 3 guard mechs join, arena `titan-collapse`; at 0 HP it kneels and one player within 4.5 m holds interact for 2.5 s to pull the core.
- **Mech Warden** mini-boss (`boss.aurek.mech-warden`): calls 2 guard mechs at 50%. Other mech defs: `aurek_mech_guard`, `aurek_mech_striker`, spawnable with `spawnEnemy`.

## Events (`bus`, every machine)

| Event | When |
| --- | --- |
| `bosses:fightStarted` | arena entered |
| `bosses:health` | HUD boss bar: name, hp, maxHp, phase, invulnerable, note, per-part bars |
| `bosses:phaseChanged` / `bosses:arenaChanged` | new phase / new arena layout name |
| `bosses:message` | short callouts |
| `bosses:bossKilled` | won: `id` is the boss id for objectives' `boss` stages |
| `bosses:loot` | won: loot table and planet trophy id (a `loot:roll` is also emitted on the host) |
| `bosses:fightEnded`, `bosses:fightReset`, `bosses:fightActive` | end, reset, any fight running |

## Test

- Headless mechanics: `npx vite build --ssr src/enemies/bosses/test/sim.ts --outDir node_modules/.cache/bosses-sim --emptyOutDir && node node_modules/.cache/bosses-sim/sim.js`
- Headless with real Rapier + CombatSystem: same with `test/combat.ts` and `bosses-combat`.
- Arena `?scene=bosses` (`BossArenaScene` in `scene.ts`): needs registering in `src/enemies/scene.ts` first, since main.ts only loads top-level scene files. Host keys 1–4 pick the boss, K clears.
