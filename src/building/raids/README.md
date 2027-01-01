# src/building/raids — Colony raids between hosts (W12)

One crew raids another host's colony while that host is online. Worker side: `worker/src/raids.ts` and the raid routes in `worker/src/room.ts` and `worker/src/index.ts`.

## Flow

1. **Challenge.** The raider host calls `raids.challenge(theirCode, crew)` (or uses `RaidPanel`). The room server checks the raider's own host key against the raider's home room, so the key never reaches the other world. The defender's host must be online.
2. **Prompt.** The defender host runs `raids.watch()`, which polls every 4 seconds. A challenge fires `raids:challenged`, and `RaidPanel` shows Accept and Decline. Unanswered challenges expire after 2 minutes.
3. **Accept.** The server checks the room has space (6 players total) and gives the raiders a ticket with one use per raider. The raider host broadcasts `raids:go`, and the whole crew (host last) leaves home, joins the defender's room by code, and shows its ticket with `hostCall('raids:claim')`. The defender host checks each ticket with the server.
4. **Raid.** On the first raider, the colony gets `building:raidWarning { source: 'crew' }` so defenders can fly back, and a 10-minute timer starts. Raider shots on colony pieces go through `hostCall('raids:hitPiece', { pieceId, amount })`, which only counts for raiders in this raid, is capped at 60 damage a hit and 12 hits a second, and lands on `colony.damagePiece()`.
5. **End.** If the core is destroyed, the colony falls as in W9 (`building:colonyFallen`, then the retake chain). If the timer runs out, the colony is defended. Raiders carry off 30% (fallen) or 10% (defended) of stored materials (`mat.*` and `res.*` only, never gear). The defender host writes the result to its own world and to the server, and sends `raids:over` to the raiders.
6. **Home.** The raiders leave. The raider host reopens its own room (`net.host(name, { reopen: true })`), the crew rejoins by code, and the raider host calls `collectPending()`, which takes the loot from the server once and fires `raids:lootReturned { items }` for src/loot/ to put in the hold. The return info is kept in local storage, so a reload still collects it.

## Use it

```ts
import { raids, RaidPanel } from '../building/raids';
raids.playerName = myName;
raids.attach();            // after net connects
raids.watch();             // defender host
new RaidPanel(raids);
// each fixed step on the defender host
raids.update(dt);
```

## Known gaps

- src/net can't pass `?raid=<ticket>` when joining yet, so raiders join by code and claim the ticket over the game connection. The room already accepts `?raid=`, which marks the peer as a raider (`PeerInfo.raider`). Adding an option to `net.join` would use it.
- src/net ignores the room's `raid_challenge` message, so the defender polls instead.
- Raider weapons need to call `raids:hitPiece` when a shot hits a colony piece (combat/ integration).

## Test

- Headless (tested): a fake room server built on `worker/src/raids.ts`, with two directors. It covered a challenge (the ticket is hidden from the defender), accept, a bad ticket and a third use refused, non-raider hits refused, 25 capped hits bringing the core down so the colony fell, loot written and collected once back home, then a defended raid by timeout and a declined challenge.
- Live: `npm run dev` with the worker running (`cd worker && npm run dev`), two browsers at `?scene=colony`, each hosting a world. Challenge one from the other.
