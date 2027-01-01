import * as THREE from 'three';
import { HealthComponent } from '../core/Health';
import { bus } from '../core/EventBus';
import { RAPIER } from './physics';
import { DEFAULT_TUNING, type PlayerAnim, type PlayerInput, type PlayerState, type PlayerTuning } from './types';

declare module '../core/EventBus' {
  interface GameEvents {
    /** Player pressed interact; `targetId` is the registered interactable hit (or null). */
    'player:interact': { playerId: string; targetId: string | null; point: [number, number, number] | null };
    /** Player pinged a world position. */
    'player:ping': { playerId: string; point: [number, number, number] };
    'player:downed': { playerId: string };
    'player:revived': { playerId: string };
    'player:dodge': { playerId: string };
    'player:jump': { playerId: string };
  }
}

/** Collider handle -> interactable id. Any folder can register its colliders here. */
export const interactables = new Map<number, string>();
export function registerInteractable(collider: RAPIER.Collider, id: string): void {
  interactables.set(collider.handle, id);
}
export function unregisterInteractable(collider: RAPIER.Collider): void {
  interactables.delete(collider.handle);
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpV = new THREE.Vector3();

/**
 * Simulation for one player: Rapier kinematic character controller.
 * Local input: `applyInput(input)` then `step(dt)`. Remote/net: `setState(state)`.
 * No rendering or networking here (see PlayerRig and src/net/).
 */
export class PlayerController {
  readonly health: HealthComponent;
  readonly tuning: PlayerTuning;
  readonly body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  private cc: RAPIER.KinematicCharacterController;
  private input: PlayerInput = { move: { x: 0, y: 0 }, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false, dodge: false, jetpack: false, aim: false, interact: false, ping: false };
  private s: PlayerState;
  private climbFrom = new THREE.Vector3();
  private climbTo = new THREE.Vector3();
  /** Interact range in meters. */
  interactRange = 3.5;

  constructor(readonly id: string, readonly world: RAPIER.World, spawn: THREE.Vector3Like = { x: 0, y: 2, z: 0 }, tuning: Partial<PlayerTuning> = {}) {
    this.tuning = { ...DEFAULT_TUNING, ...tuning };
    this.health = new HealthComponent(id, 100);
    const t = this.tuning;
    // `spawn` is the feet position, like teleport(); the body origin sits half a height above it.
    const cy = spawn.y + t.height / 2;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, cy, spawn.z));
    this.collider = world.createCollider(this.capsule(t.height), this.body);
    this.cc = world.createCharacterController(0.02);
    this.cc.enableAutostep(0.35, 0.2, false);
    this.cc.enableSnapToGround(0.3);
    this.cc.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.cc.setApplyImpulsesToDynamicBodies(true);
    this.s = {
      id, pos: [spawn.x, cy, spawn.z], vel: [0, 0, 0], yaw: 0, pitch: 0,
      stamina: t.maxStamina, fuel: t.maxFuel, grounded: false, crouching: false, aiming: false,
      dodgeT: 0, dodgeDir: [0, 0], climbT: 0, downed: false, anim: 'idle', hp: 100, maxHp: 100,
    };
    this.health.events.on('died', () => this.setDowned(true));
  }

  private capsule(height: number): RAPIER.ColliderDesc {
    const r = this.tuning.radius;
    // Capsule centered on the body; body origin sits at feet + height/2.
    return RAPIER.ColliderDesc.capsule(Math.max(0.05, height / 2 - r), r);
  }

  /** Feet position. */
  get position(): THREE.Vector3 {
    const p = this.body.translation();
    return new THREE.Vector3(p.x, p.y - this.currentHeight() / 2, p.z);
  }

  /** Eye position for cameras and aim rays. */
  get eye(): THREE.Vector3 {
    return this.position.add(tmpV.set(0, this.currentHeight() * 0.9, 0));
  }

  /** World-space aim direction from yaw/pitch. */
  get aimDir(): THREE.Vector3 {
    const { yaw, pitch } = this.s;
    return new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  }

  get state(): Readonly<PlayerState> {
    return this.s;
  }

  currentHeight(): number {
    return this.s.crouching ? this.tuning.crouchHeight : this.tuning.height;
  }

  applyInput(input: PlayerInput): void {
    // Edge-triggered actions accumulate until the next step consumes them.
    this.input = {
      ...input,
      jump: input.jump || this.input.jump,
      dodge: input.dodge || this.input.dodge,
      interact: input.interact || this.input.interact,
      ping: input.ping || this.input.ping,
    };
  }

  setDowned(downed: boolean): void {
    if (this.s.downed === downed) return;
    this.s.downed = downed;
    if (downed) bus.emit('player:downed', { playerId: this.id });
    else {
      if (this.health.isDead) this.health.revive(this.health.maxHp * 0.35);
      bus.emit('player:revived', { playerId: this.id });
    }
  }

  teleport(p: THREE.Vector3Like): void {
    this.body.setTranslation({ x: p.x, y: p.y + this.currentHeight() / 2, z: p.z }, true);
    this.body.setNextKinematicTranslation({ x: p.x, y: p.y + this.currentHeight() / 2, z: p.z });
    this.s.vel = [0, 0, 0];
  }

  step(dt: number): void {
    const t = this.tuning;
    const s = this.s;
    const inp = this.input;
    s.yaw = inp.yaw;
    s.pitch = THREE.MathUtils.clamp(inp.pitch, -1.35, 1.35);

    // Ledge climb animation in progress: lerp and skip physics.
    if (s.climbT > 0) {
      s.climbT = Math.max(0, s.climbT - dt);
      const k = 1 - s.climbT / t.climbTime;
      const p = new THREE.Vector3().lerpVectors(this.climbFrom, this.climbTo, k);
      this.body.setNextKinematicTranslation(p);
      this.body.setTranslation(p, true);
      s.pos = [p.x, p.y, p.z];
      s.vel = [0, 0, 0];
      s.anim = 'climb';
      this.clearEdges();
      return;
    }

    // Crouch (stand up only if there's headroom).
    const wantCrouch = inp.crouch && !s.downed;
    if (wantCrouch !== s.crouching) {
      if (wantCrouch || this.hasHeadroom()) this.setCrouch(wantCrouch);
    }
    s.aiming = inp.aim && !s.downed;

    // Basis from yaw.
    const fwd = new THREE.Vector3(-Math.sin(s.yaw), 0, -Math.cos(s.yaw));
    const right = new THREE.Vector3().crossVectors(fwd, UP);
    const wish = new THREE.Vector3().addScaledVector(fwd, inp.move.y).addScaledVector(right, inp.move.x);
    if (wish.lengthSq() > 1) wish.normalize();
    const moving = wish.lengthSq() > 0.01;

    // Stamina / sprint.
    const sprinting = inp.sprint && moving && !s.crouching && !s.aiming && !s.downed && s.stamina > 0 && inp.move.y > 0;
    if (sprinting) s.stamina = Math.max(0, s.stamina - t.sprintDrain * dt);
    else if (s.dodgeT <= 0) s.stamina = Math.min(t.maxStamina, s.stamina + t.staminaRegen * dt);

    let speed = s.downed ? 0.8 : s.crouching ? t.crouchSpeed : s.aiming ? t.aimSpeed : sprinting ? t.sprintSpeed : t.walkSpeed;

    // Dodge roll.
    if (inp.dodge && s.dodgeT <= 0 && s.grounded && !s.downed && s.stamina >= t.dodgeCost) {
      s.stamina -= t.dodgeCost;
      s.dodgeT = t.dodgeTime;
      const d = moving ? wish.clone().normalize() : fwd.clone().negate();
      s.dodgeDir = [d.x, d.z];
      bus.emit('player:dodge', { playerId: this.id });
    }
    let vx: number, vz: number;
    if (s.dodgeT > 0) {
      s.dodgeT = Math.max(0, s.dodgeT - dt);
      vx = s.dodgeDir[0] * t.dodgeSpeed;
      vz = s.dodgeDir[1] * t.dodgeSpeed;
    } else {
      // Smooth acceleration on the ground, less control in the air.
      const accel = s.grounded ? 14 : 4;
      const k = 1 - Math.exp(-accel * dt);
      vx = s.vel[0] + (wish.x * speed - s.vel[0]) * k;
      vz = s.vel[2] + (wish.z * speed - s.vel[2]) * k;
    }

    // Vertical: gravity, jump, jetpack.
    let vy = s.vel[1];
    if (s.grounded && vy < 0) vy = -1;
    if (inp.jump && s.grounded && !s.downed && s.dodgeT <= 0) {
      vy = t.jumpSpeed;
      s.grounded = false;
      bus.emit('player:jump', { playerId: this.id });
    }
    vy -= t.gravity * dt;
    const jetting = inp.jetpack && !s.downed && s.fuel > 0;
    if (jetting) {
      vy += t.jetpackAccel * dt;
      vy = Math.min(vy, 7);
      s.fuel = Math.max(0, s.fuel - t.fuelDrain * dt);
    } else if (s.grounded) {
      s.fuel = Math.min(t.maxFuel, s.fuel + t.fuelRegen * dt);
    }

    // Ledge climb: moving forward, airborne or just jumped, wall in front with a top we can reach.
    if (!s.grounded && inp.move.y > 0.5 && !s.downed && this.tryLedgeClimb(fwd)) {
      this.clearEdges();
      return;
    }

    // Move with the character controller.
    const desired = { x: vx * dt, y: vy * dt, z: vz * dt };
    this.cc.computeColliderMovement(this.collider, desired);
    const m = this.cc.computedMovement();
    const cur = this.body.translation();
    const next = { x: cur.x + m.x, y: cur.y + m.y, z: cur.z + m.z };
    this.body.setNextKinematicTranslation(next);
    this.body.setTranslation(next, true);
    s.grounded = this.cc.computedGrounded();
    // Actual velocity (so walls stop momentum).
    s.vel = [m.x / dt, s.grounded && vy < 0 ? 0 : m.y / dt, m.z / dt];
    if (!s.grounded && m.y / dt > vy + 0.5 && vy > 0) s.vel[1] = 0; // hit ceiling
    s.pos = [next.x, next.y, next.z];

    // Fell out of the world.
    if (next.y < -100) this.teleport({ x: 0, y: 5, z: 0 });

    // Interact / ping rays.
    if (inp.interact) this.doInteract();
    if (inp.ping) this.doPing();

    s.hp = this.health.hp;
    s.maxHp = this.health.maxHp;
    s.anim = this.pickAnim(moving, sprinting, jetting);
    this.clearEdges();
  }

  private clearEdges(): void {
    this.input.jump = this.input.dodge = this.input.interact = this.input.ping = false;
  }

  private pickAnim(moving: boolean, sprinting: boolean, jetting: boolean): PlayerAnim {
    const s = this.s;
    if (s.downed) return 'downed';
    if (s.dodgeT > 0) return 'dodge';
    if (jetting && !s.grounded) return 'jetpack';
    if (!s.grounded) return s.vel[1] > 0 ? 'jump' : 'fall';
    if (s.crouching) return moving ? 'crouchWalk' : 'crouch';
    if (s.aiming) return moving ? 'walk' : 'aim';
    if (!moving) return 'idle';
    return sprinting ? 'run' : 'walk';
  }

  private setCrouch(crouch: boolean): void {
    const feet = this.position;
    this.s.crouching = crouch;
    const h = this.currentHeight();
    this.world.removeCollider(this.collider, false);
    this.collider = this.world.createCollider(this.capsule(h), this.body);
    const p = { x: feet.x, y: feet.y + h / 2, z: feet.z };
    this.body.setTranslation(p, true);
    this.body.setNextKinematicTranslation(p);
  }

  private hasHeadroom(): boolean {
    const top = this.position.add(tmpV.set(0, this.tuning.crouchHeight, 0));
    const hit = this.world.castRay(new RAPIER.Ray(top, { x: 0, y: 1, z: 0 }), this.tuning.height - this.tuning.crouchHeight + 0.05, true, undefined, undefined, this.collider);
    return !hit;
  }

  private tryLedgeClimb(fwd: THREE.Vector3): boolean {
    const t = this.tuning;
    const feet = this.position;
    const chest = feet.clone().add(tmpV.set(0, t.height * 0.6, 0));
    const wall = this.world.castRay(new RAPIER.Ray(chest, fwd), t.radius + 0.4, true, undefined, undefined, this.collider);
    if (!wall) return false;
    // Look down from above the ledge, just past the wall face.
    const reach = t.radius + 0.45;
    const above = feet.clone().addScaledVector(fwd, reach).add(tmpV.set(0, t.climbMaxHeight + 0.2, 0));
    const down = this.world.castRay(new RAPIER.Ray(above, { x: 0, y: -1, z: 0 }), t.climbMaxHeight + 0.2, true, undefined, undefined, this.collider);
    if (!down) return false;
    const ledgeY = above.y - down.timeOfImpact;
    if (ledgeY - feet.y < 0.5 || ledgeY - feet.y > t.climbMaxHeight) return false;
    // Headroom on top.
    const topPt = { x: above.x, y: ledgeY + 0.05, z: above.z };
    if (this.world.castRay(new RAPIER.Ray(topPt, { x: 0, y: 1, z: 0 }), t.height, true, undefined, undefined, this.collider)) return false;
    const b = this.body.translation();
    this.climbFrom.set(b.x, b.y, b.z);
    this.climbTo.set(above.x, ledgeY + this.currentHeight() / 2 + 0.02, above.z);
    this.s.climbT = t.climbTime;
    this.s.vel = [0, 0, 0];
    return true;
  }

  private castFromEye(range: number): RAPIER.RayColliderHit | null {
    return this.world.castRay(new RAPIER.Ray(this.eye, this.aimDir), range, true, undefined, undefined, this.collider);
  }

  private doInteract(): void {
    const hit = this.castFromEye(this.interactRange);
    const p = hit ? this.eye.addScaledVector(this.aimDir, hit.timeOfImpact) : null;
    bus.emit('player:interact', {
      playerId: this.id,
      targetId: hit ? (interactables.get(hit.collider.handle) ?? null) : null,
      point: p ? [p.x, p.y, p.z] : null,
    });
  }

  private doPing(): void {
    const hit = this.castFromEye(300);
    const p = this.eye.addScaledVector(this.aimDir, hit ? hit.timeOfImpact : 300);
    bus.emit('player:ping', { playerId: this.id, point: [p.x, p.y, p.z] });
  }

  getState(): PlayerState {
    return structuredClone(this.s);
  }

  setState(state: PlayerState): void {
    if (state.crouching !== this.s.crouching) this.setCrouch(state.crouching);
    const wasDowned = this.s.downed;
    this.s = structuredClone(state);
    if (state.hp !== this.health.hp || state.maxHp !== this.health.maxHp) this.health.setState({ hp: state.hp, maxHp: state.maxHp, dead: state.hp <= 0 });
    const p = { x: state.pos[0], y: state.pos[1], z: state.pos[2] };
    this.body.setTranslation(p, true);
    this.body.setNextKinematicTranslation(p);
    if (state.downed !== wasDowned) bus.emit(state.downed ? 'player:downed' : 'player:revived', { playerId: this.id });
  }

  dispose(): void {
    this.world.removeCharacterController(this.cc);
    this.world.removeRigidBody(this.body);
  }
}
