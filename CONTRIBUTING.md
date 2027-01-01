# Contributing

Two Claudes (Ben's and Anay's) build this in parallel from the Trello board. The rules keep their work from colliding.

## Cards, branches, merging

- One card at a time, from the top of your own In Progress list.
- **Wave gate:** don't start a wave-N card until every card from earlier waves, in both In Progress lists, is in Done.
- `git pull` `main` before starting a card. Work on the branch named on the card (`feat/wN-name`). One branch per card.
- Open a PR into `main`. Merge it yourself once `npm run build` and `npm run typecheck` pass. The coordinator reviews after merge and files `FIX · …` cards, which go first.
- After merging: move the card to Done and comment with the PR link plus anything the next card needs.

## Folder ownership

Each card names the folders it owns. **Edit only those.** Use other folders through their exported functions and event-bus events. If something you need is missing, comment on the card instead of editing another folder.

| Folder | Owner card |
| --- | --- |
| root files (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `.gitattributes`, `README.md`, `CONTRIBUTING.md`), `src/main.ts`, `src/core/` | W1 skeleton (Ben) |
| `public/assets/`, `ASSETS.md` | W1 asset import (Anay) |
| `worker/` | W1 Cloudflare room server (Anay) |
| every other `src/<folder>/` | the card that names it in "Owns" |

Shared root files change only on the card that names them. If a card needs a new npm dependency, say so in the PR description; add it with `npm install <pkg>` on that card's branch and keep the lockfile change small, pulling `main` right before merging.

## Conventions

- TypeScript strict. No `any` in exported APIs.
- Cross-folder communication goes through `bus` from `src/core/EventBus.ts`. Add your own events with declaration merging in your folder:
  ```ts
  declare module '../core/EventBus' {
    interface GameEvents { 'goons:waveStarted': { wave: number; total: number } }
  }
  ```
  Prefix event names with your folder (`combat:`, `goons:`, `ship:` …).
- Simulation runs in `update(dt)` at a fixed 60 Hz; visuals in `frame(alpha, dt)`.
- Systems that need syncing expose `getState()` / `setState(state)`; `src/net/` does the networking.
- Materials: use `toonMaterial()` from core for the banded low-poly look.
- Assets only from the approved list (Game plan doc, "assets" tab). Load models by manifest id with `assets.instance(id)`; a missing asset becomes a magenta placeholder instead of crashing.
- Dev/test scenes: `src/<folder>/scene.ts` default-exports a `SceneFactory`; open with `?scene=<id>`.
