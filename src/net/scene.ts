import type { SceneFactory } from '../core';
import { LobbyScene, installLobbyFlow } from './lobby/LobbyScene';
import { NetTestScene } from './demo/NetTestScene';

/** Registers `lobby` and `net-test`, and the flow between them (Start, host left). */
const factory: SceneFactory = (game) => {
  installLobbyFlow(game);
  return [new LobbyScene(game), new NetTestScene(game)];
};

export default factory;
