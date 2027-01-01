# worker/ — Cloudflare room server

One Cloudflare Worker that serves the built game (`../dist`) and gives every game room its own
`GameRoom` Durable Object. The host's browser runs the game; the room only relays messages
and stores the host's world saves.

- `src/index.ts` — Worker entry and routing
- `src/room.ts` — `GameRoom` Durable Object (WebSocket hibernation API, SQLite storage)
- `src/protocol.ts` — message types and constants, safe to import from the browser client
- `test/smoke.mjs` — end-to-end test against `wrangler dev`

## Running it

```sh
cd worker
npm install
npm run dev        # wrangler dev on http://localhost:8787
npm run smoke      # in a second terminal, runs the end-to-end checks
npm run typecheck
npm run build      # wrangler deploy --dry-run: bundles and checks the config, uploads nothing
```

`dev` and `build` create an empty `../dist` if the game hasn't been built yet, so the room server
runs on its own. Run the root `npm run build` first if you want `wrangler dev` to serve the game too.
`npm run deploy` publishes to Cloudflare and needs `wrangler login`.

While the Vite dev server runs on another port, the client can call `http://localhost:8787`
directly: every `/room` response carries CORS headers. WebSockets don't need CORS. A Vite proxy
for `/room` (with `ws: true`) works too.

## HTTP API

| Method | Path | Auth | Result |
| --- | --- | --- | --- |
| `POST` | `/room` | none | `201 { code, hostKey, wsPath, maxPlayers }` |
| `GET` | `/room/<code>/ws?name=<name>[&key=<hostKey>]` | host key makes you host | WebSocket |
| `GET` | `/room/<code>/saves` | host key | `{ saves: SaveInfo[] }`, newest first |
| `GET` | `/room/<code>/save[/<slot>]` | host key | the save JSON, with `X-Save-Version` and `ETag: "<version>"` |
| `PUT` | `/room/<code>/save[/<slot>]` | host key | `SaveInfo { slot, version, bytes, updatedAt }` |
| `DELETE` | `/room/<code>/save[/<slot>]` | host key | `204` |

- **Join codes** are 6 capital letters without I or O, e.g. `KTRBWQ`. Lowercase is accepted.
- **Host key**: a 256-bit random secret returned once by `POST /room`. The room stores only its
  SHA-256 hash. Keep it in the host's browser storage together with the code; it is how the host
  reconnects to the same room and its saves later. For save calls send
  `Authorization: Bearer <hostKey>`; missing key is `401`, wrong key is `403`.
- **Slots**: `default` when the URL has none; otherwise 1–32 of `A-Z a-z 0-9 - _`.
- **Versions**: every `PUT` adds 1 to the slot's version (first save is 1). Send
  `If-Match: "<version>"` to write only if nobody saved since you read it; a mismatch returns
  `412 { error: "version_conflict", version }` (use `"0"` for "the slot must be empty").
- **Save body**: any UTF-8 JSON up to 10 MB. It's split into ~500k-character rows internally.
- **Errors** are JSON: `{ error: "<code>", message }`.

## WebSocket protocol

Every frame is a JSON text frame with a string `type`. Binary frames are refused.
Types and constants are in `src/protocol.ts`.

### Joining

Connect to `/room/<code>/ws?name=Alice`. The host adds `&key=<hostKey>`.

- The first connection with the right host key becomes the host. A second host connection while
  one is open is refused.
- Nobody else can join while the host isn't connected.
- At most **6** connections per room, host included. The 7th is refused.

A refused connection still opens, receives one `error` message and is then closed with a code:

| `error.code` | close code | when |
| --- | --- | --- |
| `room_not_found` | 4004 | no room with that code |
| `bad_host_key` | 4006 | `key` given but wrong |
| `host_already_connected` | 4003 | host key used while the host is connected |
| `host_offline` | 4002 | client joins while no host is connected |
| `room_full` | 4001 | already 6 players |

### Messages from the room

```jsonc
// To you, right after joining. `peers` includes you.
{ "type": "welcome", "code": "KTRBWQ", "you": { "id": "p7k2m9xa", "name": "Alice", "isHost": false },
  "hostId": "pq3zr8tw", "peers": [ /* PeerInfo */ ], "maxPlayers": 6 }

// To everyone already in the room when someone joins / leaves.
{ "type": "join", "peer": { "id": "p7k2m9xa", "name": "Alice", "isHost": false } }
{ "type": "leave", "id": "p7k2m9xa", "reason": "left" }     // or "kicked"

// To every client when the host disconnects; the socket is then closed with 4000.
{ "type": "room_closed", "reason": "host_left" }

// When something you sent was refused. `id` is set for unknown_peer.
{ "type": "error", "code": "bad_message", "message": "..." }

{ "type": "pong" }
```

Peer ids last for one connection. If a player reconnects they get a new id, so key saved player
data by a stable id of your own, not by this one.

### Relaying game messages

Any `type` that isn't reserved (`welcome`, `join`, `leave`, `room_closed`, `error`, `ping`,
`pong`, `kick`) is a game message, and the room adds `from` (the sender's peer id):

- **Client → host.** A client's messages go only to the host, never to other clients.
  `{ "type": "input", "seq": 12, ... }` arrives at the host as
  `{ "type": "input", "seq": 12, ..., "from": "p7k2m9xa" }`.
- **Host → clients.** Without `to`, a host message goes to every client. With
  `"to": "<peerId>"` or `"to": ["<id>", "<id>"]` it goes only to those. `to` is removed and
  `from` is added. Unknown ids get an `unknown_peer` error back to the host.
- **Kick** (host only): `{ "type": "kick", "id": "<peerId>" }`. Everyone, including the kicked
  client, gets `leave` with reason `"kicked"`; that socket is closed with 4005.
- **Keep-alive**: send exactly `{"type":"ping"}` (no spaces, no other fields) and the runtime
  answers `{"type":"pong"}` without waking the room, so it costs nothing. Other pings still work
  but wake the room.
- Messages are limited to 1 MB. Send snapshots as deltas where you can.

### Close codes

| code | meaning |
| --- | --- |
| 4000 | host left, room closed |
| 4001 | room full |
| 4002 | host offline |
| 4003 | host already connected |
| 4004 | room not found |
| 4005 | kicked |
| 4006 | wrong host key |

Act on the room's message (`room_closed`, your own `leave` with `kicked`, or `error`) and close the
socket yourself, rather than waiting for the close event. Under `wrangler dev` a close that the
room starts on a hibernated socket can reach a Node client about 10 seconds late (the code is still
right); browsers report it sooner.

### When the host leaves

All clients get `room_closed` and are disconnected. The room itself stays: its code, host key and
saves are kept, and the host can reconnect with the same code and key to reopen it (new players
then join with the same code). Rooms and saves aren't deleted automatically yet.

## Cloudflare Free plan limits (checked Dec 31, 2026)

From [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
and [limits](https://developers.cloudflare.com/durable-objects/platform/limits/). Daily limits
reset at 00:00 UTC.

- **Requests:** 100,000 a day. Opening a WebSocket is one request. Incoming WebSocket messages are
  billed at 20 messages to 1 request; messages the room sends out and protocol pings are free.
- **Duration:** 13,000 GB-s a day. With the hibernation API an idle room doesn't count.
- **SQLite:** 5 million rows read and 100,000 rows written a day, 5 GB stored per account.
  A save writes about 2 rows per 500k characters (its own rows plus removing the old ones).
  Creating a room writes 3 rows.
- **Per object:** the limits page lists 10 GB, its FAQ says 1 GB on Free. Either is far more than a
  world save.
- **Row / value size:** up to 8 MB per row (saves are chunked well below that).
- **CPU:** 30 s per request or WebSocket message.
- **If a daily limit is hit**, requests fail until the reset. Going over the rows-read or
  rows-written limit stops all SQLite Durable Objects on the account from starting until then.

Rough budget for one full room (host plus 5 clients): clients sending inputs 30 times a second and
the host sending 20 snapshots a second is 170 incoming messages a second, about 8.5 requests a
second. That's roughly **3 hours of play a day** before the 100,000-request limit. The pricing page
doesn't say outright that the 20:1 ratio applies on the Free plan; if it doesn't, the limit comes
much sooner. Batching several inputs per message, or a lower input rate, stretches it; the paid
plan removes it. Duration is not the bottleneck: an active room is about 450 GB-s an hour, so the
daily 13,000 GB-s covers about 29 room-hours.


## Colony raids (W12)

| Route | Who | Does |
| --- | --- | --- |
| `POST /room/<code>/raid` `{ name, crew }` | raider host: `X-Raider-Code: <home code>` and `Authorization: Bearer <home host key>` | challenge that world (its host must be online) |
| `GET /room/<code>/raid` | defender host key | list raids (poll for challenges) |
| `GET /room/<code>/raid/<id>` | raider host (as above) or defender host key | raid status; the raiders see the ticket after accept |
| `POST /room/<code>/raid/<id>/answer` `{ accept }` | defender host key | accept (needs room for the crew) or decline |
| `POST /room/<code>/raid/<id>/claim` `{ ticket }` | defender host key | check a joined raider's ticket (one use per raider) |
| `POST /room/<code>/raid/<id>/result` `{ outcome, loot }` | defender host key | `defended` or `fallen`, loot is `mat.*`/`res.*` counts only |
| `POST /room/<code>/raid/<id>/collect` | raider host (as above) | take the loot home, once |
| `GET /room/<code>/ws?raid=<ticket>` | raiders | join as a raider (`PeerInfo.raider`) |

The Worker checks the raider's key against the raider's own room (`GameRoom.checkHostKey`) and forwards only `X-Raid-From: <home code>`, so the raider's key never reaches the defender's room. The room pushes `raid_challenge` and `raid_update` (reserved types) to its host. Raids live in the meta table as JSON (`raids.ts`, pure logic): challenges expire after 2 minutes, tickets 5 minutes after accept, and a live raid counts as defended after 20 minutes.
