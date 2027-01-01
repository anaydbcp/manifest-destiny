# src/save — host-only world saves, autosave, export

```ts
import { registerSaveable, saves, stablePlayerId } from '../save';
registerSaveable('ship', () => ship.sim.getState(), (s) => ship.sim.setState(s as ShipState));
```

- **Register, don't expose internals.** `registerSaveable(id, getState, setState)` returns an unregister function. `getState` must return JSON-safe data. save/ never reads a system's internals, only what `getState` returns. Suggested ids: `ship`, `planet.<id>`, `loot`, `objectives`, `factions`, `starmap`, `colonies`.
- **Per-player data:** key it by `stablePlayerId()` (kept in each browser's localStorage), not by net peer ids, which change every connection.
- **Host only:** `saves.canSave` is true for the online host (who holds the room's host key) or when offline. `save()`, `load()` and `deleteSlot()` throw for anyone else, and the room server also refuses them without the host key (401/403).
- **Where it goes:** online, saves `PUT /room/<code>/save/<slot>` to the room's Durable Object (SQLite) with `Authorization: Bearer <hostKey>`, and the server bumps the version. A backup copy always goes to this browser's localStorage (`md.save.<slot>`). Offline is local only. `load()` tries the room first, then the local copy.
- **Autosave:** `saves.startAutosave()` saves every 2 minutes. Anyone can emit `save:request { reason }`, and landing, takeoff and stage completion should do so. Only the host acts on it.
- **Slots:** `newWorld(name)` (fresh slot, emits `save:loaded` with version 0 so systems reset), `listSlots()` (room + local, newest first), `load(slot)`, `deleteSlot(slot)`. `exportJson()` / `importJson(json)`. Every save has `format: 1` and a `version`.
- `SaveMenu`: host worlds screen with new world, continue, load, delete, save now, export and import.

Events: `save:saved { slot, version, reason, where }`, `save:loaded { slot, version }`, `save:error { message }`.

Dev scene: `?scene=saves`. Move the cube, press Space, open the menu with M and save. Then close the tab, reopen it and Continue.
