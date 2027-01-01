import { starmap, type TravelHandlers } from '../../starmap';
import { SpaceDirector } from '../../space/SpaceDirector';
import type { GameSession } from '../GameSession';
import type { GamePluginContext, GamePluginHandle } from '../plugins';

/**
 * Space encounters (src/space/, W10) on star map trips: pirates, tails, distress calls, derelicts,
 * asteroid storms, traders and goon nests against the real crew ship and its six stations.
 *
 * Plugins install on landing, but trips happen in orbit, so the director is made on the first
 * landing of a game session and kept for the whole session. The star map's `encounter` handler
 * (which the game scene sets to 'avoided') is routed to it from then on, and it steps itself at
 * 60 Hz while in orbit. Until the crew has landed once, encounters keep the scene's handler.
 */
let director: SpaceDirector | null = null;
let owner: GameSession | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

// Route `starmap.handlers.encounter` to the director, whatever the scene assigns.
let inner: TravelHandlers = starmap.handlers;
let wrapped: TravelHandlers | null = null;
Object.defineProperty(starmap, 'handlers', {
  configurable: true,
  get(): TravelHandlers {
    if (!director) return inner;
    if (!wrapped) {
      const base = inner;
      const d = director;
      wrapped = { ...base, encounter: (kind, leg, trip) => (director === d ? d.encounterHandler()(kind, leg) : base.encounter(kind, leg, trip)) };
    }
    return wrapped;
  },
  set(h: TravelHandlers) {
    inner = h;
    wrapped = null;
  },
});

/** The session's space director, if the crew has landed once (tests, HUD). */
export function spaceDirector(): SpaceDirector | null {
  return director;
}

export function install(ctx: GamePluginContext): GamePluginHandle {
  if (director && owner === ctx.session) return {};
  stop();
  owner = ctx.session;
  director = new SpaceDirector(ctx.session.stations);
  wrapped = null;
  ctx.scene.add(director.root);
  const dt = 1 / 60;
  // Plugins are only stepped on the surface; encounters run in orbit, so step here.
  timer = setInterval(() => {
    if (!director) return;
    if (ctx.session.state.phase === 'orbit' || director.active) {
      director.update(dt);
      director.frame(dt);
    }
  }, 1000 / 60);
  return {};
}

/** Tear down (a new game session, or tests). */
export function stop(): void {
  if (timer) clearInterval(timer);
  timer = null;
  director?.dispose();
  director = null;
  owner = null;
  wrapped = null;
}
