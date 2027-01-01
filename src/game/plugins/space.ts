import { starmap } from '../../starmap';
import { SpaceDirector } from '../../space/SpaceDirector';
import type { GamePluginHandle, GameSessionContext } from '../plugins';

/**
 * Space encounters (src/space/, W10) on star map trips: pirates, tails, distress calls, derelicts,
 * asteroid storms, traders and goon nests against the real crew ship and its six stations.
 * A session plugin: installed once at game start, stepped in every phase. It routes the star map's
 * `encounter` handler (which the game scene sets to 'avoided') to the director.
 */
let director: SpaceDirector | null = null;

/** The running game's space director (tests, HUD). */
export function spaceDirector(): SpaceDirector | null {
  return director;
}

export function installSession(ctx: GameSessionContext): GamePluginHandle {
  const d = new SpaceDirector(ctx.session.stations);
  director = d;
  ctx.scene.add(d.root);
  const base = starmap.handlers;
  starmap.handlers = { ...base, encounter: (kind, leg) => d.encounterHandler()(kind, leg) };
  return {
    update: (dt) => d.update(dt),
    frame: (_alpha, dt) => d.frame(dt),
    dispose: () => {
      if (starmap.handlers.encounter !== base.encounter) starmap.handlers = base;
      d.dispose();
      if (director === d) director = null;
    },
  };
}
