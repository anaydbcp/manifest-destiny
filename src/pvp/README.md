# src/pvp — Crew vs crew in space, and the on-foot arena

Owned by the W11 PvP card (`feat/w11-pvp`). Host-run inside the same 6-player room.

## Modes

| Mode | Players | Score |
| --- | --- | --- |
| `ships` | two crews of up to 3, one ship each (`ship:red`, `ship:blue`) | ship kills, first to 5 or 5 minutes |
| `arena-ffa` | up to 6 on foot, everyone for themselves | kills, first to 10 or 4 minutes |
| `arena-teams` | up to 6 on foot, red vs blue | kills, first to 15 or 5 minutes |

The host picks the mode in `PvpLobby`. Arena settings: own gear or equal loadouts, and goon drop-ins on or off. **No gear is lost in PvP:** the match only counts kills. Ships use `pvpShipDamage()`, which never calls `ShipSim.destroy()`, so there's no tow, hold loss or repair debt.

## Use it

```ts
import { Match, PvpLobby, PvpHud, ResultsScreen } from '../pvp';

const match = new Match();
match.attachNet();                                  // host broadcasts `pvp:state`; clients pick teams with hostCall('pvp:pickTeam', { team })
match.setMode('arena-teams', { loadout: 'own' });
match.setPlayers(net.peerList.map((p) => ({ id: p.id, name: p.name })));
match.start();                                      // 3 s countdown, then live
// each fixed step
match.update(dt);
// whoever resolves a kill (combat/ on foot, ship/ in space)
match.recordKill(killerId, victimId);               // ships mode: ship ids
bus.on('pvp:respawn', ({ id, spawn }) => ...);      // put them back at spawn point `spawn`
bus.on('pvp:ended', ({ result }) => new ResultsScreen(result, () => match.reset()));
```

- **Teams:** `arena-ffa` puts everyone on their own side. Team modes balance red and blue and keep a valid pick; ships cap each crew at 3. Friendly kills score nothing and count as team kills.
- **Respawns:** `respawnSeconds` after a kill. In ships mode the whole crew comes back with its ship.
- **Goon drop-ins:** in the arena, every 40 to 90 seconds there's a 60% chance of `pvp:goonDrop { size }`. src/goons/ should answer it with an attack (its exports aren't on main yet).
- **Space encounters:** the rival-crew slot in the src/space/ encounter director can start a `ships` match with the other crew's players.
- **Arena maps:** `arenaLayout(seed)` gives a mirrored 44 m arena with walls, centre block, cover and six spawns (red 0..2, blue 3..5). `buildArena(layout, 'dungeon' | 'station')` shows toon boxes at once, then swaps in floor tiles and cover from the Modular Dungeon Kit or the Space Station Kit. Colliders always come from `layout.boxes`.
- **Ship bots:** `botShipInput(ship, target)` turns toward the target and fires inside a narrow cone. `cannonHits(ship, pos)` is the hitscan cannon.

## Events

`pvp:phase`, `pvp:kill`, `pvp:score`, `pvp:down`, `pvp:respawn`, `pvp:tick`, `pvp:goonDrop` and `pvp:ended`.

## Test

- `npm run dev`, then open `?scene=pvp&mode=ships` (you fly the red ship, a bot flies blue), `?scene=pvp&mode=arena-ffa` or `?scene=pvp&mode=arena-teams` (you plus 3 bots). Press Start match in the lobby. LMB fires. Each match ends on its results screen, and Back to lobby starts another.
- Headless (tested): a 4-player free-for-all ran to its score limit, with 24 respawns. A 7-player team lobby trimmed to 6 and split 3 and 3, and a team kill didn't score. A 2 vs 2 ship match with two bot ships on real `ShipSim` flight ended 5 to 3 for red in 116 seconds, with no `ship:destroyed` (campaign) events.
