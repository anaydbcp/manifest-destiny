# src/net — Networking client: room connection, host authority, entity sync, RPC (Anay).

The browser side of multiplayer. It talks to the W1 room server (`worker/`, protocol in
`worker/README.md`) over one WebSocket. **The host's browser runs the simulation**: clients send
inputs, the host sends state snapshots, and clients draw what the host says.

```ts
import { net } from '../net';
```

## Try it

```sh
cd worker && npm run dev          # room server on :8787 (leave it running)
npm run dev                       # game on :5173, in another terminal
```

Open `http://localhost:5173/?scene=lobby` in two tabs. Host in one, type the code in the other,
press Start. Each player is a capsule in the `net-test` scene (WASD, Shift, Space, mouse).

- Vite dev talks to `http://<same host>:8787`. The built game served by the Worker uses its own
  origin. `?server=https://…` overrides both (remembered for the tab).
- Two PCs over the internet: deploy the Worker (`npm run deploy`, needs `wrangler login`), or run
  `npm run build` then `cd worker && npx wrangler dev --ip 0.0.0.0` and open
  `http://<your-ip>:8787/?scene=lobby` from the other PC (same network), or put a tunnel in front.
- Node end-to-end check (no browser): with the room server running,
  `npx vite build --config src/net/test/vite.config.mjs && node src/net/test/sync.test.mjs`.
  It covers joining, prediction, smooth remote motion, RPC, events, late join, the 7-player limit,
  kick, the host leaving, and reopening a room.

## Sessions

| Call | What it does |
| --- | --- |
| `await net.host(name)` | Creates a room and joins as host. The code and host key are saved in `localStorage` (`md.net.hostRoom`). |
| `await net.host(name, { reopen: true })` | Reopens the saved room (same code, same saves); makes a new one if it's gone. |
| `await net.join(code, name)` | Joins by 6-letter code. Throws `NetError` with a readable `message` (`room_full`, `room_not_found`, `host_offline`, …). |
| `net.leave()` | Leaves. If the host leaves, the room closes for everyone. |
| `net.kick(peerId)` | Host only. |
| `net.startGame(sceneId)` | Host only. Everyone, and anyone who joins later, gets `net:start` and switches to that scene. |
| `net.hostKey()` | The host's key, for save calls (`Authorization: Bearer <key>`). For the W3 saves card. |

State: `net.state` (`offline` / `connecting` / `connected`), `net.isHost`, `net.isAuthority`
(host **or offline**: use it to decide whether to run simulation), `net.selfId`, `net.hostId`,
`net.code`, `net.peers` / `net.peerList` (`{ id, name, isHost }`), `net.started`.

Peer ids last one connection. Key anything persistent by your own stable id, not the peer id.

### Bus events

`net:connected`, `net:peerJoined { peer }`, `net:peerLeft { id, name, reason }`,
`net:peers { peers }` (any change), `net:start { scene }`,
`net:disconnected { reason, message }` with reason `left | host_left | kicked | connection_lost | refused`.

When a session ends for any reason, everyone is sent to the `lobby` scene with the message
(`installLobbyFlow` in `lobby/LobbyScene.ts`). So "host disconnects, everyone returns to the menu"
is handled here; the ui/ card can restyle the lobby or take over these two events.

## The loop

Call these from your scene (the fixed step is 60 Hz):

```ts
update(dt) {
  net.entities.submitInput(myEntityId, myInput, dt); // your controlled entity, every step
  // ...your own simulation, only if net.isAuthority...
  net.update(dt);  // host: applies client inputs, sends snapshots at 20 Hz; client: sends inputs at 30 Hz
}
frame() {
  net.frame();     // client: blends remote entities about 100 ms in the past
}
```

Rates live in `config.ts` (`NET_CONFIG`). Inputs are batched (every step since the last send goes
in one message), which keeps the room inside the free-plan budget noted in `worker/README.md`.

## Networked entities

Anything that syncs implements `NetEntity`:

```ts
interface NetEntity<S extends Json, I extends Json> {
  readonly id: string;      // same on every machine
  readonly kind: string;    // which factory builds it on clients
  owner?: string;           // peer id of the player who controls it; unset = the host
  getState(): S;            // host -> wire (keep it small, round floats)
  setState(state: S): void; // wire -> client copy
  lerp?(a: S, b: S, t: number): S;         // default lerpJson: numbers blend, the rest snaps
  applyInput?(input: I, dt: number): void; // owned entities; must be deterministic
  dispose?(): void;
}
```

Two ways to add one:

1. **Spawned** (things that come and go: players, enemies, goons, loot). Define the kind on every
   machine when your scene is constructed, and spawn on the host:
   ```ts
   net.entities.define('enemy:raider', (init) => new Raider(init));           // everyone
   if (net.isAuthority) net.entities.spawn('enemy:raider', { state: { ... } }); // host
   net.entities.despawn(id);                                                   // host
   ```
   Clients build their copy from the snapshot with the factory, and dispose it on despawn.
2. **Registered** (every machine makes it itself with the same id: the ship, fixed props).
   `net.entities.register(shipEntity)`. The host's state overwrites everyone else's.

Only entities whose `getState()` changed are sent, so idle things cost nothing. A player who
joins gets a full snapshot.

**Prediction.** For an entity with `owner === net.selfId` and `applyInput`, the owning client runs
inputs right away. When the host's state arrives, it takes that state and replays the inputs the
host hasn't applied yet. Everyone else blends between snapshots. The host applies each client's
inputs one step per tick (catching up if a client falls behind) and clamps `dt` to 0.1 s.
`lerpAngle` is exported for yaw and other angles.

`net.entities.get(id)`, `all()`, `ownedBy(peerId)` and `clear()` are there too. Everything is
cleared when a session ends.

## RPC and events

```ts
// host side, once:
net.handle('loot:pickup', (args, from) => { /* validate, change state */ return { ok: true }; });

// anywhere (clients send to the host; on the host or offline it runs directly):
const result = await net.hostCall('loot:pickup', { id: 'crate#4' });

// host only: tell everyone (local listeners run too). `{ to: peerId }` for one player.
net.broadcast('goons:waveStarted', { wave: 3 });
net.onEvent('goons:waveStarted', (payload, from) => { /* ... */ });
```

Args, results and payloads must be JSON. A handler that throws rejects the caller's promise.
Calls time out after 10 s. Clients can't broadcast: they `hostCall`, and the host broadcasts.

## Files

- `Net.ts`: connection, peers, session, input and snapshot pacing, RPC and events.
- `entities.ts`: `EntityRegistry`, prediction and interpolation, `lerpJson`, `lerpAngle`.
- `protocol.ts`: game message types (room types come from `worker/src/protocol.ts`).
- `config.ts`: rates and the room server URL.
- `lobby/`: lobby scene (`?scene=lobby`) and the Start / host-left flow. `setLobbyStartScene(id)`
  changes where Start goes (default `net-test`).
- `demo/`: the `net-test` scene with capsule players, a worked example of the entity API.
- `test/`: Node end-to-end test against `wrangler dev`.

## Not done yet

- Snapshots are JSON deltas per entity, not binary or per-field. Fine for 6 players and a few
  dozen entities; revisit when enemy counts grow.
- Prediction corrections aren't smoothed (a big correction snaps).
- No host migration: if the host leaves, the game ends (by design for now).
- The main menu doesn't link to the lobby yet (`main.ts` belongs to the skeleton card); open
  `?scene=lobby` or call `game.scenes.switchTo('lobby')` from the ui/ menus.
