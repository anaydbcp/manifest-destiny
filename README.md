# Manifest Destiny

A co-op third-person space shooter for up to 6 players, in the browser. Your crew shares one ship with six open stations. You fly across the Meridian sector, land on Thessa, Obrun and Kessrel, and conquer each planet through an objective chain of puzzles, dungeons and bosses while surviving random goon attacks. Conquered planets get colonies you build up and defend, from pirates, natives, goons and other crews. There's also crew-vs-crew PvP in space and an on-foot arena.

**Stack:** TypeScript, Three.js and Vite in the browser. Rooms run on a Cloudflare Worker with one Durable Object per game, deployed with Wrangler. The host's browser runs the simulation and owns the world save.

## Run it locally

You need Node 22 or newer.

```bash
npm install                  # game client
npm run dev                  # http://localhost:5173

# in a second terminal: the room server (needed for multiplayer and saves)
cd worker
npm install
npm run dev                  # wrangler dev on http://localhost:8787
```

In `npm run dev`, the client finds the room server at `http://<same host>:8787` by itself. To point it somewhere else, add `?server=https://your-worker.example` to the page URL.

Other commands:

```bash
npm run build                # client into dist/
npm run typecheck            # client
cd worker && npm run typecheck   # room server
cd worker && npm run smoke       # room server smoke test, against a running `npm run dev`
```

## Host or join a game

1. Open the lobby: `http://localhost:5173/?scene=lobby` (or the deployed URL with `?scene=lobby`).
2. **Host:** press Host a new game. You get a 6-letter join code. Share it with up to 5 friends. Your browser keeps the room's host key, so you can reopen the same room and its saves later.
3. **Join:** type the code and press Join. The host must be online, since the room closes when the host leaves.
4. The host presses Start, and everyone moves into the game together.

To play across machines with `npm run dev`, open `http://<your-ip>:5173/?scene=lobby` on the other computer (same network), or deploy.

## Controls

| On foot | |
| --- | --- |
| Move | WASD or arrow keys |
| Look | mouse (click the game to lock the pointer) |
| Sprint | Left Shift |
| Jump / climb a ledge | Space |
| Crouch | C |
| Dodge roll | Q |
| Jetpack | F (hold) |
| Fire / aim | left mouse / right mouse |
| Reload | R |
| Interact, revive (hold) | E |
| Ping | Z or middle mouse |
| Swap shoulder | V |
| Pause and settings (rebind keys here) | Esc or P |

| Ship | |
| --- | --- |
| Thrust / roll | W and S / A and D |
| Pitch and yaw | mouse |
| Lift up / down | Space / C |
| Boost | Left Shift |
| Brake | Q |
| Pick a station | Tab, then click a seat |
| Engineer power split | 1 engines, 2 guns, 3 shields, 0 reset, V vent heat |
| Star map | M |

## Deploy

Log in to Cloudflare once (`cd worker && npx wrangler login`), then from the repo root:

```bash
npm run deploy
```

That builds the client into `dist/`, installs the worker's locked dependencies, and runs `wrangler deploy`. The Worker serves the game from `dist/` and handles `/room/*`. One deployment hosts everything, and it fits the Workers free plan (SQLite-backed Durable Objects).

To check a deploy without publishing it:

```bash
npm run deploy:check         # build + wrangler deploy --dry-run into worker/.wrangler/dry-run
```

## Debugging

- `?scene=<id>` opens a folder's dev scene: `player`, `combat`, `ship`, `stations`, `planet`, `dungeon`, `loot`, `saves`, `starmap`, `pvp`, `colony`, `lobby`, and more. Every folder's README says what its scene tests.
- `?debug` shows FPS, frame time, net ping, room and draw calls (`src/debug/`).

## Layout

- `src/core/` engine: renderer (toon lighting, outline and bloom passes), fixed-timestep loop, scene manager, input (pointer lock, remappable actions), typed event bus, asset loader (reads `public/assets/manifest.json`) and `HealthComponent`.
- `src/<feature>/` one folder per system, each with its own README. See `CONTRIBUTING.md` for who owns what.
- `public/assets/` the imported Kenney and Quaternius packs and the two CC0 audio packs (see `ASSETS.md`).
- `worker/` the Cloudflare room server (rooms, saves, raids). See `worker/README.md` for the protocol.

## Dev scenes

Any folder can add `src/<folder>/scene.ts` whose default export is a `SceneFactory` (`(game) => GameScene | GameScene[]`). `src/main.ts` registers every such file automatically, so nobody edits `main.ts` to add a scene. Open it with `?scene=<id>`.

## GitHub Pages

`.github/workflows/pages.yml` builds the client on every push to `main` and publishes `dist/` to GitHub Pages, at `https://anaydbcp.github.io/manifest-destiny/`. The build sets `VITE_BASE=/manifest-destiny/` and `VITE_ROOM_SERVER` to the deployed room server Worker, so lobbies from the Pages site connect to it (the Worker allows any origin). Pages has to be turned on once in the repo's Settings > Pages with Source "GitHub Actions". `?server=` still overrides the room server.
