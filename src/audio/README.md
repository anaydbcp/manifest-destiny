# src/audio — audio manager, sound banks and game-event hooks

```ts
import { audio } from '../audio';
audio.play('sfx.explosion', { at: [x, y, z] });   // one-shot, positional if `at` is given
void audio.loop('engine', 'amb.engine');           // looping cue under a key
audio.stopLoop('engine');
```

- **Buses:** `ui`, `sfx`, `ambience`, `music` under a master gain. Volumes are the ui/ settings
  (`masterVolume`, `sfxVolume`, `uiVolume`, `ambienceVolume`, `musicVolume`) and change live.
  The music bus is in place with nothing on it (no music pack is approved).
- **Unlock:** the Web Audio context starts on the first click or key press. Loops asked for before
  that start then.
- **Cues** (`bank.ts`) map to manifest ids from the four approved CC0 packs only: Kenney Interface
  Sounds, Kenney UI Audio, Kenney Sci-fi Sounds, rubberduck's 60 CC0 Sci-Fi SFX. Each play picks a
  random variant and nudges the pitch. Missing files are skipped silently.
- **Listener** follows the active scene's camera; positional cues fall off with distance.
- **Hooks** (`hooks.ts`, installed by ui/ at boot): combat shots, hits, downs, revives, goon
  warnings and waves, ship damage and stations, star map travel and warps, landing, objectives,
  loot pickups, dungeon doors and traps, puzzles, NPC quests, pings, saves, HUD toasts and hit
  markers, pause menu, and a click on every button. Ship and space scenes get an engine hum.

To add a sound: add a cue in `bank.ts` and a row in `SIMPLE` in `hooks.ts` (or call `audio.play`).
The rubberduck files are named by number only, so their cues (warp, power up/down, goon, terminal)
were grouped by number; retune them in `bank.ts` after a listen.
