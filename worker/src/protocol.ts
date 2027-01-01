// Wire protocol between game clients and the GameRoom Durable Object.
// No Cloudflare-specific types here, so the browser client (src/net/) can
// import this file directly: `import type { ServerMessage } from "../../worker/src/protocol"`.
// Full description with examples: worker/README.md.

/** Most players (host included) in one room. */
export const MAX_PLAYERS = 6;

/** Join codes are 6 capital letters, without I and O. */
export const JOIN_CODE_LENGTH = 6;
export const JOIN_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

/** Largest WebSocket text message the room accepts, in bytes (UTF-16 code units). */
export const MAX_MESSAGE_SIZE = 1024 * 1024;

/** Largest world save, in bytes of UTF-8 JSON. */
export const MAX_SAVE_BYTES = 10 * 1024 * 1024;

/** Longest player name; longer names are cut. */
export const MAX_NAME_LENGTH = 24;

/** Default save slot when none is given in the URL. */
export const DEFAULT_SAVE_SLOT = "default";

/** Exact text frame for a cheap keep-alive. The room answers PONG_FRAME without waking up. */
export const PING_FRAME = '{"type":"ping"}';
export const PONG_FRAME = '{"type":"pong"}';

/** Response body of POST /room. */
export interface CreateRoomResponse {
  /** 6-letter join code to share with friends. */
  code: string;
  /** Secret that makes a connection the host and unlocks saves. Keep it in the host's browser only. */
  hostKey: string;
  /** Relative path of the WebSocket endpoint, e.g. "/room/ABCDEF/ws". */
  wsPath: string;
  maxPlayers: number;
}

export interface PeerInfo {
  /** Stable for the life of the connection, e.g. "p7k2m9x". */
  id: string;
  name: string;
  isHost: boolean;
  /** Joined with a raid ticket: a visiting raider from another host's world (W12 raids). */
  raider?: boolean;
}

export type ErrorCode =
  | "room_not_found"
  | "room_full"
  | "host_offline"
  | "host_already_connected"
  | "bad_host_key"
  | "bad_message"
  | "too_large"
  | "reserved_type"
  | "unknown_peer"
  | "not_host"
  | "bad_raid_ticket";

/** WebSocket close codes the room uses (4000-4999 are free for applications). */
export const CloseCode = {
  /** The host disconnected, so the room closed for everyone. */
  HostLeft: 4000,
  RoomFull: 4001,
  HostOffline: 4002,
  HostAlreadyConnected: 4003,
  RoomNotFound: 4004,
  Kicked: 4005,
  BadHostKey: 4006,
  BadRaidTicket: 4007,
} as const;
export type CloseCode = (typeof CloseCode)[keyof typeof CloseCode];

/** Messages the room itself sends. Their `type` values are reserved. */
export type ServerMessage =
  | {
      type: "welcome";
      code: string;
      /** This connection. */
      you: PeerInfo;
      hostId: string;
      /** Everyone connected, including you. */
      peers: PeerInfo[];
      maxPlayers: number;
    }
  | { type: "join"; peer: PeerInfo }
  | { type: "leave"; id: string; reason: "left" | "kicked" }
  | { type: "room_closed"; reason: "host_left" }
  | { type: "error"; code: ErrorCode; message: string; id?: string }
  | { type: "pong" }
  /** To the host only: another crew challenges this world to a colony raid. Answer over HTTP. */
  | { type: "raid_challenge"; raid: import("./raids").RaidChallenge }
  /** To the host only: a raid changed (a raider joined, it expired). */
  | { type: "raid_update"; raid: import("./raids").RaidChallenge };

/** Types a game message may not use, because the room sends or handles them. */
export const RESERVED_TYPES: ReadonlySet<string> = new Set([
  "welcome",
  "join",
  "leave",
  "room_closed",
  "error",
  "ping",
  "pong",
  "kick",
  "raid_challenge",
  "raid_update",
]);

/** Any game message: a JSON object with a string `type`. */
export interface GameMessage {
  type: string;
  [key: string]: unknown;
}

/**
 * What the host sends. Without `to`, the message goes to every client.
 * `to` is removed before delivery and `from` (the host's id) is added.
 */
export interface HostMessage extends GameMessage {
  to?: string | string[];
}

/** Host-only control message: disconnect one client. */
export interface KickMessage {
  type: "kick";
  id: string;
}

/** A game message as delivered: the room adds the sender's peer id as `from`. */
export interface RelayedMessage extends GameMessage {
  from: string;
}

/** Response body of PUT /room/<code>/save[/<slot>]. */
export interface SaveInfo {
  slot: string;
  version: number;
  bytes: number;
  /** Milliseconds since the Unix epoch. */
  updatedAt: number;
}
