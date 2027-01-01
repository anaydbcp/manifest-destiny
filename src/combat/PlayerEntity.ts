import type * as THREE from 'three';
import type { NetEntity, SpawnInit, Json } from '../net';
import { lerpAngle } from '../net';
import { PlayerController } from '../player/PlayerController';
import { PlayerRig } from '../player/PlayerRig';
import type { RAPIER } from '../player/physics';
import type { PlayerInput, PlayerState } from '../player/types';

export const PLAYER_KIND = 'combat-player';

/** Wire form of PlayerState (JSON-safe, rounded). */
export type PlayerWire = { [k: string]: Json };

const r = (v: number) => Math.round(v * 1000) / 1000;

export function toWire(s: PlayerState): PlayerWire {
  return {
    p: s.pos.map(r), v: s.vel.map(r), yaw: r(s.yaw), pitch: r(s.pitch), st: Math.round(s.stamina), fu: Math.round(s.fuel),
    g: s.grounded, c: s.crouching, a: s.aiming, dt: r(s.dodgeT), dd: s.dodgeDir.map(r), ct: r(s.climbT), dn: s.downed,
    an: s.anim, hp: r(s.hp), mhp: s.maxHp,
  };
}
export function fromWire(id: string, w: PlayerWire): PlayerState {
  const n = (k: string) => w[k] as number;
  return {
    id, pos: w.p as [number, number, number], vel: w.v as [number, number, number], yaw: n('yaw'), pitch: n('pitch'),
    stamina: n('st'), fuel: n('fu'), grounded: !!w.g, crouching: !!w.c, aiming: !!w.a, dodgeT: n('dt'),
    dodgeDir: w.dd as [number, number], climbT: n('ct'), downed: !!w.dn, anim: w.an as PlayerState['anim'], hp: n('hp'), maxHp: n('mhp'),
  };
}

/** The real player (src/player/) as a networked entity with a rig. */
export class NetPlayer implements NetEntity<PlayerWire, Json> {
  readonly kind = PLAYER_KIND;
  readonly id: string;
  owner?: string;
  readonly ctrl: PlayerController;
  readonly rig: PlayerRig;

  constructor(init: SpawnInit<PlayerWire>, world: RAPIER.World, parent: THREE.Object3D, readonly name: string, color: string) {
    this.id = init.id;
    this.owner = init.owner;
    const p = (init.state.p as number[] | undefined) ?? [0, 1, 0];
    this.ctrl = new PlayerController(init.id, world, { x: p[0]!, y: p[1]!, z: p[2]! });
    this.rig = new PlayerRig(1.8, color);
    parent.add(this.rig.root);
    // A spawn may carry only a position (`{ p }`); apply the full state only when it is there.
    if (init.state.p && init.state.v) this.ctrl.setState(fromWire(this.id, init.state));
  }

  getState(): PlayerWire {
    return toWire(this.ctrl.getState());
  }
  setState(state: PlayerWire): void {
    this.ctrl.setState(fromWire(this.id, state));
  }
  lerp(a: PlayerWire, b: PlayerWire, t: number): PlayerWire {
    const pa = a.p as number[], pb = b.p as number[];
    return { ...b, p: pa.map((v, i) => v + (pb[i]! - v) * t), yaw: lerpAngle(a.yaw as number, b.yaw as number, t), pitch: (a.pitch as number) + ((b.pitch as number) - (a.pitch as number)) * t };
  }
  applyInput(input: Json, dt: number): void {
    this.ctrl.applyInput(input as unknown as PlayerInput);
    this.ctrl.step(dt);
  }
  dispose(): void {
    this.ctrl.dispose();
    this.rig.dispose();
  }
}
