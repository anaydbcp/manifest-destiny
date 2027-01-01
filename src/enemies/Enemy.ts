import * as THREE from 'three';
import { HealthComponent } from '../core/Health';
import { assets } from '../core/Assets';
import { toonMaterial } from '../core/Renderer';
import type { ResolvedTuning } from './defs';
import type { EnemyDefLike, EnemyState, EnemyTarget } from './types';

/** One enemy: data, AI memory and visuals. The AI itself lives in brain.ts and runs on the host only. */
export class Enemy {
  readonly object = new THREE.Group();
  readonly health: HealthComponent;
  readonly velocity = new THREE.Vector3();
  readonly home = new THREE.Vector3();
  /** Where group tactics want this enemy to stand (surround slot, firing spot). */
  readonly slot = new THREE.Vector3();
  hasSlot = false;
  readonly patrolGoal = new THREE.Vector3();
  readonly fleeFrom = new THREE.Vector3();
  yaw = 0;
  state: EnemyState = 'idle';
  stateTime = 0;
  target: EnemyTarget | null = null;
  /** Seconds since the target was last in sight. */
  lostSightFor = 0;
  attackCooldown = 0;
  windup = 0;
  /** Times this enemy has already run away; hostile enemies come back once, then fight to the end. */
  retreats = 0;
  groupRetreat = false;
  deadFor = 0;
  /** Tick offset so perception raycasts are spread over frames. */
  readonly phase: number;
  groupId: string | null = null;
  leaderId: string | null = null;
  patrolRadius = 12;
  lastDamageSource: string | undefined;
  /** HP was fixed by the spawner (bosses); skip player-count rescaling. */
  noScaling = false;
  /** Cached obstacle-avoiding heading and how many ticks ago it was computed. */
  readonly steer = new THREE.Vector3();
  steerAge = 99;
  /** Whether the target was in line of sight at the last perception check. */
  hasLos = false;

  // --- visuals
  private body: THREE.Object3D;
  private barFg: THREE.Sprite;
  private barBg: THREE.Sprite;
  private mixer: THREE.AnimationMixer | null = null;
  private clips = new Map<string, THREE.AnimationAction>();
  private currentClip: THREE.AnimationAction | null = null;
  private lunge = 0;
  // --- net interpolation (clients)
  readonly netPos = new THREE.Vector3();
  netYaw = 0;
  hasNet = false;

  constructor(
    readonly id: string,
    readonly def: EnemyDefLike,
    readonly tuning: ResolvedTuning,
    maxHp: number,
    position: THREE.Vector3,
    seed: number,
    loadModels = true,
  ) {
    this.phase = seed % 6;
    this.health = new HealthComponent(id, maxHp);
    this.object.name = `enemy:${def.id}`;
    this.object.userData.enemyId = id;
    this.object.position.copy(position);
    this.home.copy(position);
    this.patrolGoal.copy(position);
    this.netPos.copy(position);

    this.body = makePrimitiveBody(def, tuning);
    this.object.add(this.body);

    const mk = (color: string) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ color, depthTest: false, transparent: true }));
      s.center.set(0, 0.5);
      s.renderOrder = 999;
      s.scale.set(1.2, 0.12, 1);
      s.position.set(-0.6, tuning.height + 0.5, 0);
      s.visible = false;
      this.object.add(s);
      return s;
    };
    this.barBg = mk('#1a1a1a');
    this.barFg = mk('#e04848');
    this.health.events.on('healthChanged', ({ hp, maxHp }) => {
      const show = hp < maxHp && hp > 0;
      this.barBg.visible = this.barFg.visible = show;
      this.barFg.scale.x = 1.2 * (hp / maxHp);
    });

    if (loadModels) void this.loadModel();
  }

  get position(): THREE.Vector3 {
    return this.object.position;
  }

  get isDead(): boolean {
    return this.state === 'dead';
  }

  /** The object that combat should raycast against. Every mesh under it maps back via `userData.enemyId`. */
  get hitbox(): THREE.Object3D {
    return this.object;
  }

  setState(next: EnemyState): EnemyState {
    const prev = this.state;
    if (prev === next) return prev;
    this.state = next;
    this.stateTime = 0;
    this.windup = 0;
    return prev;
  }

  /** Brief forward lunge for a melee hit or recoil for a shot. */
  pulseAttack(): void {
    this.lunge = 1;
  }

  private async loadModel(): Promise<void> {
    if (!assets.has(this.def.model)) return;
    try {
      const gltf = await assets.loadGLTF(this.def.model);
      const creature = await assets.instance(this.def.model);
      fitToHeight(creature, this.tuning.height);
      // Mount extras on an unscaled container so they don't inherit the creature's scale.
      const model = new THREE.Group();
      model.add(creature);
      if (this.def.riderModel && assets.has(this.def.riderModel)) {
        const rider = await assets.instance(this.def.riderModel);
        fitToHeight(rider, 1.5);
        rider.position.y += this.tuning.height * 0.6;
        model.add(rider);
      }
      if (this.def.gunModel && assets.has(this.def.gunModel)) {
        const gun = await assets.instance(this.def.gunModel);
        fitToHeight(gun, 0.25);
        gun.position.add(new THREE.Vector3(0.3, this.tuning.height * 0.6, 0.35));
        model.add(gun);
      }
      if (this.isDead) return;
      this.object.remove(this.body);
      this.body = model;
      this.object.add(model);
      model.traverse((o) => (o.userData.enemyId = this.id));
      if (gltf.animations.length) {
        this.mixer = new THREE.AnimationMixer(creature);
        for (const clip of gltf.animations) this.clips.set(clip.name.toLowerCase(), this.mixer.clipAction(clip));
      }
    } catch (err) {
      console.warn(`[enemies] model "${this.def.model}" failed, keeping primitive body`, err);
    }
  }

  /** Visual-only update: animation, lunge, death tip-over. Runs on host and clients. */
  frame(dt: number): void {
    if (this.mixer) {
      this.mixer.update(dt);
      this.playFor(this.state, this.velocity.length());
    }
    if (this.lunge > 0) {
      this.lunge = Math.max(0, this.lunge - dt * 5);
      const k = Math.sin(this.lunge * Math.PI) * 0.4;
      this.body.position.set(0, 0, k);
    }
    if (this.state === 'dead') {
      this.body.rotation.z = Math.min(Math.PI / 2, this.body.rotation.z + dt * 4);
      if (this.deadFor > 1) this.body.position.y = -(this.deadFor - 1) * 0.8;
    } else {
      this.body.rotation.z = 0;
    }
  }

  private playFor(state: EnemyState, speed: number): void {
    const want =
      state === 'dead' ? ['death', 'die'] :
      state === 'attack' ? ['attack', 'punch', 'bite', 'shoot'] :
      speed > 4 ? ['run', 'gallop', 'walk'] :
      speed > 0.3 ? ['walk', 'run'] : ['idle'];
    let next: THREE.AnimationAction | null = null;
    for (const w of want) {
      for (const [name, action] of this.clips) if (name.includes(w)) { next = action; break; }
      if (next) break;
    }
    if (!next || next === this.currentClip) return;
    next.reset().fadeIn(0.15).play();
    if (state === 'dead') { next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true; }
    this.currentClip?.fadeOut(0.15);
    this.currentClip = next;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.userData.primitive) m.geometry.dispose();
    });
    this.mixer?.stopAllAction();
  }
}

/** Scale a model to a height and stand its lowest point on y = 0. */
function fitToHeight(obj: THREE.Object3D, height: number): void {
  const box = new THREE.Box3().setFromObject(obj);
  const h = box.max.y - box.min.y;
  if (h <= 1e-3) return;
  const k = height / h;
  obj.scale.multiplyScalar(k);
  obj.position.y -= box.min.y * k;
}

/** Toon-shaded stand-in body so the game is playable before the W1 asset catalog lands. */
export function makePrimitiveBody(def: EnemyDefLike, t: ResolvedTuning): THREE.Object3D {
  const g = new THREE.Group();
  const mat = toonMaterial(t.color);
  const dark = toonMaterial(new THREE.Color(t.color).multiplyScalar(0.55));
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.userData.primitive = true;
    g.add(mesh);
    return mesh;
  };
  const quadruped = t.behavior !== 'ranged' && (t.height < 1.6 || !!def.riderModel);
  if (quadruped) {
    const h = def.riderModel ? t.height * 0.55 : t.height;
    const len = t.radius * 2.4;
    const legH = h * 0.45;
    add(new THREE.BoxGeometry(t.radius * 1.3, h * 0.45, len), mat, 0, legH + h * 0.2, 0);
    add(new THREE.BoxGeometry(t.radius * 0.9, h * 0.4, t.radius * 0.9), mat, 0, legH + h * 0.45, len * 0.55);
    add(new THREE.ConeGeometry(0.12, 0.35, 4), dark, 0, legH + h * 0.75, len * 0.55);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      add(new THREE.BoxGeometry(0.22, legH, 0.22), dark, x * t.radius * 0.45, legH / 2, z * len * 0.35);
    }
    if (t.behavior === 'predator') add(new THREE.ConeGeometry(0.25, 0.6, 4), dark, 0, legH + h * 0.55, -len * 0.2);
    if (def.riderModel) {
      const riderY = legH + h * 0.45;
      add(new THREE.CapsuleGeometry(0.28, 0.6, 3, 8), toonMaterial('#d9b27a'), 0, riderY + 0.55, 0);
      add(new THREE.SphereGeometry(0.22, 8, 6), toonMaterial('#e0c49a'), 0, riderY + 1.15, 0.05);
      add(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 5), dark, 0.35, riderY + 0.9, 0.3).rotation.x = 0.6;
    }
  } else {
    add(new THREE.CapsuleGeometry(t.radius * 0.6, t.height * 0.5, 3, 8), mat, 0, t.height * 0.45, 0);
    add(new THREE.SphereGeometry(t.radius * 0.45, 8, 6), dark, 0, t.height * 0.88, 0);
    if (t.behavior === 'ranged') add(new THREE.BoxGeometry(0.12, 0.14, 0.8), toonMaterial('#333340'), 0.3, t.height * 0.6, 0.35);
  }
  return g;
}
