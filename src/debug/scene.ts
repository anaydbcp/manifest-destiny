import type { SceneFactory } from '../core';
import { DebugOverlay, answerPings, debugRequested } from './DebugOverlay';

/**
 * Not a scene: main.ts calls every folder's scene.ts at boot, which is the one hook this folder
 * needs without editing main.ts. It answers debug pings (so any client with ?debug can time a
 * round trip to this host) and mounts the overlay when the page has `?debug`.
 */
const factory: SceneFactory = (game) => {
  answerPings();
  if (debugRequested()) {
    const overlay = new DebugOverlay();
    overlay.renderInfo = () => {
      const r = game.renderer.webgl.info.render;
      return { calls: r.calls, triangles: r.triangles };
    };
  }
  return [];
};
export default factory;
