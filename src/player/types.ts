import type { InputFrame } from '../core';

/** Input the simulation consumes. `yaw`/`pitch` are absolute so remote input is idempotent. */
export interface PlayerInput {
  move: { x: number; y: number };
  yaw: number;
  pitch: number;
  jump: boolean;
  sprint: boolean;
  crouch: boolean;
  dodge: boolean;
  jetpack: boolean;
  aim: boolean;
  interact: boolean;
  ping: boolean;
}

export type PlayerAnim = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'crouch' | 'crouchWalk' | 'dodge' | 'aim' | 'downed' | 'revive' | 'jetpack' | 'climb';

/** Full sync state; `setState` restores it exactly. */
export interface PlayerState {
  id: string;
  pos: [number, number, number];
  vel: [number, number, number];
  yaw: number;
  pitch: number;
  stamina: number;
  fuel: number;
  grounded: boolean;
  crouching: boolean;
  aiming: boolean;
  /** Seconds left in the current dodge roll (0 = none). */
  dodgeT: number;
  dodgeDir: [number, number];
  /** Seconds left in a ledge climb (0 = none). */
  climbT: number;
  downed: boolean;
  anim: PlayerAnim;
  hp: number;
  maxHp: number;
}

export interface PlayerTuning {
  walkSpeed: number;
  sprintSpeed: number;
  crouchSpeed: number;
  aimSpeed: number;
  jumpSpeed: number;
  gravity: number;
  maxStamina: number;
  sprintDrain: number;
  staminaRegen: number;
  dodgeCost: number;
  dodgeSpeed: number;
  dodgeTime: number;
  maxFuel: number;
  jetpackAccel: number;
  fuelDrain: number;
  fuelRegen: number;
  height: number;
  radius: number;
  crouchHeight: number;
  climbMaxHeight: number;
  climbTime: number;
}

export const DEFAULT_TUNING: PlayerTuning = {
  walkSpeed: 4.2, sprintSpeed: 7.5, crouchSpeed: 2.2, aimSpeed: 3,
  jumpSpeed: 5.8, gravity: 18,
  maxStamina: 100, sprintDrain: 18, staminaRegen: 25, dodgeCost: 25, dodgeSpeed: 11, dodgeTime: 0.45,
  maxFuel: 100, jetpackAccel: 30, fuelDrain: 45, fuelRegen: 20,
  height: 1.8, radius: 0.35, crouchHeight: 1.15, climbMaxHeight: 1.9, climbTime: 0.5,
};

/** Convert a core InputFrame + absolute look angles into PlayerInput. */
export function toPlayerInput(f: InputFrame, yaw: number, pitch: number): PlayerInput {
  return {
    move: f.move, yaw, pitch,
    jump: !!f.pressed.jump, sprint: !!f.held.sprint, crouch: !!f.held.crouch,
    dodge: !!f.pressed.dodge, jetpack: !!f.held.jetpack, aim: !!f.held.aim,
    interact: !!f.pressed.interact, ping: !!f.pressed.ping,
  };
}
