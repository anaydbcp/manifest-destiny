// Worker entry: serves the built game from ../dist and routes /room/* to GameRoom Durable Objects.
//
//   POST   /room                      create a room -> { code, hostKey, wsPath, maxPlayers }
//   GET    /room/<code>/ws            WebSocket (query: name, key for the host)
//   GET    /room/<code>/saves         list save slots (host key)
//   GET    /room/<code>/save[/<slot>] read a save     (host key)
//   PUT    /room/<code>/save[/<slot>] write a save    (host key, optional If-Match)
//   DELETE /room/<code>/save[/<slot>] delete a save   (host key)
//   POST   /room/<code>/raid              challenge that world (raider: X-Raider-Code + own host key)
//   GET    /room/<code>/raid/<id>         poll a raid (raider as above, or the defender's host key)
//   POST   /room/<code>/raid/<id>/answer  defender accepts or declines (defender host key)
//   POST   /room/<code>/raid/<id>/result  defender reports the outcome and loot (defender host key)
//   POST   /room/<code>/raid/<id>/collect raider host takes the loot home (raider as above)
//   GET    /room/<code>/ws?raid=<ticket>  raiders join the defender's room with their ticket
//
// Everything else falls through to the static game client.

import { GameRoom } from "./room";
import { MAX_PLAYERS, type CreateRoomResponse } from "./protocol";
import {
  corsPreflight,
  errorResponse,
  hashHostKey,
  json,
  normalizeJoinCode,
  randomHostKey,
  randomJoinCode,
  withCors,
} from "./util";

export { GameRoom };

export interface Env {
  GAME_ROOM: DurableObjectNamespace<GameRoom>;
  ASSETS: Fetcher;
}

async function createRoom(env: Env): Promise<Response> {
  const hostKey = randomHostKey();
  const hostKeyHash = await hashHostKey(hostKey);
  // 24^6 is about 191 million codes, so a clash is rare; retry a few times if one happens.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomJoinCode();
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code));
    if (await stub.init(code, hostKeyHash)) {
      const body: CreateRoomResponse = { code, hostKey, wsPath: `/room/${code}/ws`, maxPlayers: MAX_PLAYERS };
      return json(body, 201);
    }
  }
  return errorResponse(503, "no_code", "Couldn't find a free join code, try again");
}

async function handleRoom(request: Request, env: Env, url: URL): Promise<Response> {
  const parts = url.pathname.split("/").filter(Boolean); // ["room", code?, ...rest]

  if (parts.length === 1) {
    if (request.method === "POST") return createRoom(env);
    return errorResponse(405, "method_not_allowed", "Use POST /room to create a room");
  }

  const code = normalizeJoinCode(parts[1]!);
  if (!code) return errorResponse(404, "room_not_found", "Join codes are 6 letters");

  const rest = parts.slice(2);
  const route = rest[0];
  const known =
    (route === "ws" && rest.length === 1) ||
    (route === "saves" && rest.length === 1) ||
    (route === "save" && rest.length <= 2) ||
    (route === "raid" && rest.length <= 3);
  if (!known) return errorResponse(404, "not_found", "Unknown room endpoint");

  // Forward to the room's Durable Object with the path after /room/<code>.
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code));
  const target = new URL(request.url);
  target.pathname = "/" + rest.join("/");
  const forwarded = new Request(target.toString(), request);
  // Only the Worker sets X-Raid-From, after checking the raider's own host key against their home room.
  forwarded.headers.delete("X-Raid-From");
  if (route === "raid") {
    const raiderCode = request.headers.get("X-Raider-Code");
    if (raiderCode) {
      const home = normalizeJoinCode(raiderCode);
      const key = /^Bearer\s+(\S+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
      if (!home || !key) return errorResponse(401, "raider_key_required", "Send X-Raider-Code and Authorization: Bearer <your own host key>");
      const homeStub = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(home));
      if (!(await homeStub.checkHostKey(await hashHostKey(key)))) return errorResponse(403, "bad_host_key", "That host key doesn't match your room");
      // The raider's key never reaches the defender's room.
      forwarded.headers.delete("Authorization");
      forwarded.headers.set("X-Raid-From", home);
    }
  }
  return stub.fetch(forwarded);
}

export default {
  async fetch(request, env, _ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/room" || url.pathname.startsWith("/room/")) {
      if (request.method === "OPTIONS") return corsPreflight();
      return withCors(await handleRoom(request, env, url));
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
