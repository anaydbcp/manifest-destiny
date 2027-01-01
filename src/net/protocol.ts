// Game-level messages that src/net/ sends through the room. The room-level types
// (welcome, join, leave, ...) come from the W1 worker, so both sides agree.
export type {
  CreateRoomResponse,
  ErrorCode,
  GameMessage,
  PeerInfo,
  ServerMessage,
} from '../../worker/src/protocol';
export { CloseCode, MAX_PLAYERS, MAX_NAME_LENGTH, PING_FRAME } from '../../worker/src/protocol';

/** JSON-safe value, used for entity state, RPC args and event payloads. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** One input sample for one entity, produced by one fixed simulation step. */
export interface InputSample {
  seq: number;
  dt: number;
  input: Json;
}

/** Client -> host: inputs for the entities this client controls (about 30 messages a second). */
export interface InputsMsg {
  type: 'net:inputs';
  e: Record<string, InputSample[]>;
}

/** Wire form of one entity in a snapshot. */
export interface EntityWire {
  id: string;
  kind: string;
  /** Peer id of the player who controls it, if any. */
  owner?: string;
  s: Json;
  /** Last input seq from the owner that the host has applied (owned entities only). */
  ack?: number;
}

/** Host -> clients: entity states (about 20 a second). Only entities whose state changed,
 *  unless `full` is set (sent to a peer when it joins). */
export interface SnapshotMsg {
  type: 'net:snap';
  /** Host clock in ms (performance.now on the host). */
  t: number;
  full?: boolean;
  e: EntityWire[];
  /** Ids removed since the last snapshot. */
  gone?: string[];
}

export interface RpcCallMsg {
  type: 'net:rpc';
  id: number;
  name: string;
  args: Json;
}

export interface RpcResultMsg {
  type: 'net:rpcResult';
  id: number;
  ok: boolean;
  result?: Json;
  error?: string;
}

/** Host -> clients broadcast event. */
export interface EventMsg {
  type: 'net:event';
  name: string;
  payload: Json;
}

/** Host -> a client that just joined: the current session state. */
export interface SessionMsg {
  type: 'net:session';
  started: boolean;
  scene: string | null;
}

export type NetGameMessage = InputsMsg | SnapshotMsg | RpcCallMsg | RpcResultMsg | EventMsg | SessionMsg;
