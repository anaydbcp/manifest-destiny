# sandbox/ — free-roam visual test world (W14)

Open `?scene=sandbox`. Click the canvas to look around.

- **Move:** fly by default (WASD, Space up, C down, Shift fast, `[` `]` fly speed). **G** switches to walking with the real player controller, rig and shoulder camera (not in space).
- **Tab** shows or hides the panel. **N** jumps to a random spot in the current area.
- **Go to:** gallery, Thessa, Obrun, Kessrel, a dungeon, a colony, the ship in space, the boss arena. Each area has named camera spots (hub, villages, dungeon entrance, boss site…). "New seed" rebuilds the area with another seed.
- **Gallery:** every player character, enemy, goon, boss, gun, colony building and ship in labelled rows next to striped 1 m height poles, for checking Kenney vs Quaternius scale side by side.
- **Spawn** in front of the camera: any enemy, goon or boss, a native village with NPCs, a gun, a ship, a colony building, a player character with a chosen animation, or any raw animated model from the manifest at its own scale (with "Next clip" to step through its animations).
- **World:** time of day slider or day cycle, weather (per planet profile), GOON ATTACK (warning, shake and a wave of every goon type), enemy AI on/off, "they see me" (enemies target you; you revive when downed), labels.
- **Lighting:** sun, shadows, bloom, outline-everything, exposure.

## URL parameters (for screenshots and links)

`&area=thessa&spot=hub&seed=42&fly=0&t=0.75&weather=rain&ui=0&labels=0&outline=1&ai=1&cam=x,y,z&look=x,y,z`

`window.sandbox` is the scene: `await sandbox.ready`, `sandbox.goto('obrun', 'overview')`, `sandbox.setCam(pos, look)`, `sandbox.area.spots`, `sandbox.settings`.

## Headless audit (no browser or GPU needed)

```
npx vite build --ssr src/sandbox/audit/entry.ts --outDir node_modules/.cache/sandbox-audit --emptyOutDir
node node_modules/.cache/sandbox-audit/entry.js            # all areas, or e.g. `thessa,gallery`
```

Builds every area in Node with the real models and reports per area: mesh and triangle counts, material kinds (toon vs standard), placeholder boxes where a model failed, textures that never loaded, model heights, things floating above or buried under the ground, and overlapping coplanar planes (z-fighting). Writes `sandbox-audit.json` (set `SANDBOX_AUDIT_OUT` to move it, `SANDBOX_PROPS=1` to list every prop height).

Only uses other folders' exported APIs; it owns nothing outside `src/sandbox/`.
