import { AmbientSystem } from '../../ambient/AmbientSystem';
import { AmbientFx } from '../../ambient/fx';
import type { GamePluginContext, GamePluginHandle } from '../plugins';

/**
 * Weather, day and night, wildlife and world events (src/ambient/, W11) on every landing.
 * Hazard zones and meteors hurt players through the surface's combat; wildlife and world-event
 * enemies spawn through src/enemies, which the surface already links to combat and net.
 */
export function install(ctx: GamePluginContext): GamePluginHandle {
  const { surface } = ctx;
  const ambient = new AmbientSystem({
    planet: ctx.planetId,
    combat: surface.combat,
    // Combat target ids (pl:<peer>), so hazard damage finds the player.
    crew: () => surface.players().filter((p) => !surface.combat.isDead(p.id)).map((p) => ({ id: p.id, position: p.ctrl.position })),
  });
  // After the planet built its sun, sky and fog, so the noon look is captured.
  const fx = new AmbientFx(ctx.scene, surface.cam.camera, ambient);
  if (ctx.net.isAuthority) ambient.start();
  return {
    update: (dt) => ambient.update(dt),
    frame: (_alpha, dt) => fx.frame(dt),
    dispose: () => {
      fx.dispose();
      ambient.dispose();
    },
  };
}
