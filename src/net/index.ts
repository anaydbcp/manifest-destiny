import { Net } from './Net';

export { Net, NetError, type NetState, type DisconnectReason } from './Net';
export { EntityRegistry, lerpJson, lerpAngle, type NetEntity, type EntityFactory, type SpawnInit } from './entities';
export { NET_CONFIG, roomServerUrl } from './config';
export type { Json, PeerInfo } from './protocol';

/** The one network client for this page. */
export const net = new Net();
