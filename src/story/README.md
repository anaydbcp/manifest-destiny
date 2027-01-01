# src/story — briefings, radio lines, lore and the ending (W12)

Dev scene: `?scene=story` (1/2/3 briefings, L lore, C conquer the current planet, V open the ending vote, F final screen).

`StoryDirector` (one per machine; the host decides, everyone shows it) plus `StoryUi(director).mount()` and `ui.frame(dt)`. Registered with save/ as `story` (current planet, conquered planets, lore found, briefings played, ending).

**Inputs** (host side; other folders emit these):
- `story:trigger { key }`: `landed`, `crash`, `goons`, `shipDestroyed`, a stage id with a line (`thessa.4`, `obrun.1`, `obrun.4`, `kessrel.1`, `kessrel.4`), `titanDefeated`, `brief:<planet id>` or a lore id.
- `story:stageStarted { chainId, stageId }` and `story:planetConquered { planet, chainId }` from objectives/. Stage `kessrel.5` opens the ending vote; conquering a finale chain shows the final screen.
- `story:loreFound { id }` when a player picks up a carving, log or archive entry (`missingLore(planet)` lists what's left to place).
- Also listens to `goons:waveStarted` and `ship:destroyed` for the odd radio line.

**Host API:** `brief(planet)`, `collectLore(id)`, `openChoice()`, `finish()`, `update(dt)` (vote timer). **Anyone:** `vote('authority' | 'defiance')`. The vote closes when everyone has voted or 20 s after the first vote; majority wins and the host breaks ties.

**Outputs:** `story:radio { speaker, text }`, `story:briefing`, `story:lore`, `story:choiceOpen`, `story:votes`, `story:ending { choice, finaleChain }` (objectives/ starts that chain), `story:finalScreen`, `story:state`.

Text lives in `beats.ts`: briefings that call each planet empty, Veyari carvings, Obrun survey logs showing the Authority knew, the Aurek archive about the cores, the choice, and two final screens.

Not wired yet: nothing emits `story:stageStarted` or `story:planetConquered` until objectives/ lands, and no one places lore pickups in the world yet (planets/ and dungeons/ can call `missingLore`).
