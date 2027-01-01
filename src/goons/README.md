# src/goons — Goon attacks: random alien ambushes and the GOON ATTACK wave director.

Host-run. Everything else talks to it through bus events.

## Use it in a scene

```ts
import { GoonDirector, GoonFx } from '../goons';
const goons = new GoonDirector({ waveDef: 'goonwave.thessa', combat, crew: () => livingPlayers() });
goons.linkUi();                 // every machine: relays the host's meter/warning events
const fx = new GoonFx(camera);  // every machine: purple tint, spores, portal, horn, shake, bursts
scene.add(fx.root);
// update(dt): goons.update(dt)  (no-op on clients)   frame(_, dt): fx.frame(dt) after the camera moves
```

## Events other folders emit (host)

| Event | Who | Effect |
| --- | --- | --- |
| `goons:pressure { amount, reason }` | loot (chests), building, dungeons (traps), anything loud | raises hidden pressure; 100 starts an attack once quiet time is over |
| `goons:force { trigger, big? }` | dungeons (`vault`, always-trigger `trap`), landing (`crash`) | starts an attack now, skipping quiet time; `big` adds the Goon Mother |
| `goons:landed` | landing / planets | 3 min grace, pressure reset |
| `landing:goonPressure`, `dungeons:goonPressure`, `dungeons:goonAttack`, `dungeons:vaultOpened`, `building:goonPressure` | landing, dungeons, building (heard directly) | a crash (`forceAttack`), an always-trigger trap and a vault force an attack (the vault is big); the rest add their `amount` as raw pressure |
| `objectives:stageStarted { goonChance }` | objectives | rolls `goonChance`; on a hit, an attack starts as soon as quiet time allows |
| `goons:bossFight { active }` | bosses | no attacks while active |

Also listens to `combat:crewWiped` (60 s quiet, a live attack withdraws), `combat:downed` (breaks the clean sweep), `combat:hit` / `combat:projectile` (loud weapons, explosions) and `enemies:enemyKilled`.

## Events it emits

`ui:goonMeter`, `ui:goonCleared`, `ui:toast`, `ui:ping` for the HUD; `goons:warning`, `goons:waveStarted`, `goons:waveCleared`, `goons:attackEnded`, `goons:popperBurst` on every machine; host only: `goons:reward { lootTable, at, reason: 'clear' | 'cleanSweep' }` for loot (W8), `goons:knockback { targetId, dir, force }` for whoever owns the player controller. Goon jelly drops come from each goon's own `loot.goon` table via `enemies:enemyKilled`.

## Rules

Quiet times: 3 min after landing, 4 min after the last attack, 60 s after a crew wipe, none during boss fights. Warning is 5 s. Pressure and random attacks run the first 2 waves of the `GoonWaveDef`; forced and big attacks run all of them. Counts scale by `1 + perPlayerScale × (players − 1)`, 1 to 6 players. From wave 2 each wave adds popper goons. The Goon Mother (big attacks, last wave) adds 2 goonlings every 6 s; killing her bursts the rest and ends the attack.

Popper and Mother defs live in `defs.ts` until content/ moves them into src/data.

## Test

- `?scene=goons` (fast quiet times; `&rules=real` for real ones), multiplayer via `?scene=lobby&start=goons`. Host keys: L loot, B booby trap, T always-trigger trap, M vault + Goon Mother, N boss fight.
- Headless: `npx vite build --ssr src/goons/test/sim.ts --outDir node_modules/.cache/goons-sim --emptyOutDir && node node_modules/.cache/goons-sim/sim.js`

## Not done yet

- Natives fighting goons (and goons targeting natives): the enemy AI only fights registered targets, so this waits for npcs/ (W9) to register natives as `EnemyTarget`s.
- Save: `getState()` / `setState()` are ready for `registerSaveable('goons', …)` once save/ (W3) merges.
