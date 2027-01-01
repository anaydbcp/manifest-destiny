# Manifest Destiny

Co-op third-person space shooter for up to 6 players, in the browser. Fly one shared ship with open crew stations, land on Thessa, Obrun and Kessrel, conquer them through objective chains, survive goon attacks, and build colonies.

**Stack:** TypeScript + Three.js + Vite (keyboard and mouse). Multiplayer rooms run on a Cloudflare Worker with one Durable Object per game, deployed with Wrangler. The host's browser is the authority.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173  (add ?scene=<id> to open a folder's dev scene)
npm run build      # outputs dist/
npm run typecheck
npm run deploy     # build, then wrangler deploy inside worker/
```

## Layout

- `src/core/` engine: renderer (toon lighting, outline + bloom passes), fixed-timestep loop, scene manager, input (pointer lock, remappable actions), typed event bus, asset loader (reads `public/assets/manifest.json`), `HealthComponent`.
- `src/<feature>/` one folder per system, each with its own README. See `CONTRIBUTING.md` for who owns what.
- `public/assets/` imported Kenney and Quaternius packs plus the two CC0 audio packs (see `ASSETS.md` once imported).
- `worker/` Cloudflare room server.

## Dev scenes

Any folder can add `src/<folder>/scene.ts` whose default export is a `SceneFactory` (`(game) => GameScene | GameScene[]`). `src/main.ts` registers every such file automatically, so nobody edits `main.ts` to add a scene. Open it with `?scene=<id>`.
