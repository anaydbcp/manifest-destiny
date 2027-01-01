# src/ui — HUD, objective panel, goon meter, menus and shared widgets

HTML/CSS overlay on top of the canvas (mounted in `#ui`). Dev scene: `?scene=ui` (1/2 damage/heal, LMB shoot, R reload, 3 fake goon attack, 4 advance the fake objective, Z ping, Space timing bar, Esc/P pause).

`createUI(game.input, isHost)` mounts everything and returns `{ hud, objectives, goonMeter, menu, dispose }`. Call `ui.hud.frame(camera)` each render frame (projects ping markers) and `ui.menu.handlePausePressed()` when `InputFrame.pressed.pause`.

**Other folders drive the UI with events only** (declared in `events.ts`, no DOM imports needed):
- `ui:vitals { hp, maxHp, shield, maxShield, stamina, maxStamina, fuel, maxFuel }` (any subset)
- `ui:ammo { mag, magSize, reserve?, gunName?, reloading? }`, `ui:crosshair { style }` (`dot|cross|circle|scope` or a Kenney Crosshair Pack manifest id), `ui:hitMarker { kill?, weak? }`
- `ui:team { members: [{ id, name, hp, maxHp, downed?, self? }] }` (up to 6), `ui:killFeed { killer, victim, weapon?, friendly?, downed? }`
- `ui:ping { id, point, label?, color?, ttl? }`, `ui:prompt { key, text } | null`, `ui:toast { text, kind?, ms? }`
- `ui:objectiveChain { planet, chainName, progress 0..1, current: { id, title, reveal?, tasks: [{ id, label, have, need }] } | null, done: [{ id, title }] }` and `ui:objectiveProgress { taskId, have }`. Only the current stage shows, so stages reveal one at a time.
- `ui:goonMeter { active, left, total, wave?, waves? }` and `ui:goonCleared {}`: the big top-center GOON ATTACK bar with "N goons left" and a CLEARED flash.

UI emits `ui:pauseChanged { paused }` and `ui:settingsChanged { settings }`. `settings.value` holds volumes, mouse sensitivity, invertY, damage numbers, screen shake, FOV and the host-only friendly-fire multiplier (0..1), saved to localStorage. The pause menu also remaps keys through `InputManager.rebind` (Ctrl/Alt/Meta refused).

Widgets: `ProgressBar`, `TimingBar` (needle + green zone, `press()` → hit/miss), `ButtonPrompt`, `toast()`. `uiSound(name)` plays Kenney Interface Sounds / UI Audio by keyword once they're in the manifest (silent until then). `setPanelTexture(url)` swaps in a Kenney UI Pack Sci-Fi 9-slice panel.
