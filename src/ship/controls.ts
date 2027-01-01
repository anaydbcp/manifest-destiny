import type { Game } from '../core';
import type { ShipInput } from './ShipSim';

export const CREW_SHIP_ID = 'ship:crew';

/** Map the core InputFrame to ship controls (W/S thrust, A/D roll, mouse pitch/yaw, Space/C lift, Shift boost, Q brake). */
export function shipInputFromFrame(f: ReturnType<Game['input']['consume']>, mouseScale = 0.02): ShipInput {
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  return {
    thrust: f.move.y,
    strafe: 0,
    lift: (f.held.jump ? 1 : 0) - (f.held.crouch ? 1 : 0),
    pitch: clamp(-f.look.y * mouseScale),
    yaw: clamp(-f.look.x * mouseScale),
    roll: -f.move.x,
    boost: !!f.held.sprint,
    brake: !!f.held.dodge,
  };
}

