import * as THREE from 'three';
import { assets, toonMaterial } from '../core';
import type { PlayerAnim, PlayerState } from './types';

/**
 * Visual for a player: one whole Quaternius Ultimate Modular Character (glTF) driven by the
 * clips inside its own GLB. The Universal Animation Library uses another skeleton, so it is
 * not used here. Falls back to a toon capsule if the model can't load.
 */
export interface RigConfig {
  /** Manifest id (or path) of a whole rigged character. */
  character: string;
  /** Body color for the placeholder. */
  color?: THREE.ColorRepresentation;
}

export const DEFAULT_CHARACTER = 'quaternius-ultimate-modular-characters.characters.spacesuit';
const CHARACTER_PACK = 'quaternius-ultimate-modular-characters';
const CHARACTER_KEY = 'md.character';

/** The 11 selectable player characters (tag `character` in the modular characters pack). */
export function playerCharacters(): string[] {
  // Skip alias entries (e.g. char.pirate) so each character shows once.
  const ids = assets.find({ tag: 'character', pack: CHARACTER_PACK }).filter((id) => id.startsWith(`${CHARACTER_PACK}.`));
  return ids.length ? ids : [DEFAULT_CHARACTER];
}

/** Short display name, e.g. "Spacesuit". */
export function characterName(id: string): string {
  const last = id.split('.').pop() ?? id;
  return last.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Saved pick from `?character=<name|id>` or local storage, else the Spacesuit. */
export function chosenCharacter(): string {
  const all = playerCharacters();
  const match = (v: string | null) => (v ? all.find((id) => id === v || id.endsWith(`.${v.toLowerCase()}`)) : undefined);
  let fromUrl: string | null = null;
  let stored: string | null = null;
  try {
    fromUrl = new URLSearchParams(globalThis.location?.search ?? '').get('character');
    stored = globalThis.localStorage?.getItem(CHARACTER_KEY) ?? null;
  } catch {
    /* no browser storage */
  }
  return match(fromUrl) ?? match(stored) ?? DEFAULT_CHARACTER;
}

export function saveCharacterChoice(id: string): void {
  try {
    globalThis.localStorage?.setItem(CHARACTER_KEY, id);
  } catch {
    /* no browser storage */
  }
}

export function defaultRigConfig(character = chosenCharacter()): RigConfig {
  return { character };
}

/**
 * Clip names inside each modular character, first match wins. The pack has no jump, fall,
 * crouch, jetpack or climb clips, so those reuse Idle / Walk / Idle_Neutral and the rig adds a
 * pose offset (see POSE) as a stand-in.
 */
const CLIPS: Record<PlayerAnim, string[]> = {
  idle: ['Idle_Gun', 'Idle'],
  walk: ['Walk'],
  run: ['Run'],
  jump: ['Idle_Neutral', 'Idle'],
  fall: ['Idle_Neutral', 'Idle'],
  crouch: ['Idle_Gun', 'Idle'],
  crouchWalk: ['Walk'],
  dodge: ['Roll'],
  aim: ['Idle_Gun_Pointing', 'Idle_Gun'],
  downed: ['Death'],
  revive: ['Interact'],
  jetpack: ['Idle_Neutral', 'Idle'],
  climb: ['Interact'],
};
/** Stand-in pose for anims with no clip of their own: vertical squash, lean (rad), clip speed. */
const POSE: Partial<Record<PlayerAnim, { squash: number; lean: number; speed: number }>> = {
  crouch: { squash: 0.72, lean: 0.15, speed: 1 },
  crouchWalk: { squash: 0.72, lean: 0.2, speed: 0.8 },
  jump: { squash: 0.92, lean: -0.1, speed: 0.6 },
  fall: { squash: 1, lean: 0.08, speed: 0.4 },
  jetpack: { squash: 1, lean: 0.25, speed: 0.4 },
  climb: { squash: 1, lean: -0.2, speed: 1.4 },
};
/** Extra clips keyed by their own name (strafing and one-shot overlays). */
const EXTRA = ['Run_Back', 'Run_Left', 'Run_Right', 'Gun_Shoot', 'Idle_Gun_Shoot', 'Run_Shoot', 'HitRecieve', 'HitRecieve_2'];
const ONE_SHOT: PlayerAnim[] = ['dodge', 'downed', 'revive', 'climb'];

export class PlayerRig {
  readonly root = new THREE.Group();
  /** Manifest id of the loaded character, or null while the capsule shows. */
  character: string | null = null;
  private model: THREE.Object3D | null = null;
  private pose = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<PlayerAnim, THREE.AnimationAction>();
  private extra = new Map<string, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private currentAnim: PlayerAnim | null = null;
  private overlay: THREE.AnimationAction | null = null;
  private placeholder: THREE.Group;
  private bob = 0;
  private loadToken = 0;
  /** Interpolation buffers for remote players. */
  private prev = new THREE.Vector3();
  private next = new THREE.Vector3();
  private prevYaw = 0;
  private nextYaw = 0;

  constructor(private height = 1.8, color: THREE.ColorRepresentation = '#e0a040') {
    this.placeholder = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, height - 0.7, 4, 10), toonMaterial(color));
    body.position.y = height / 2;
    body.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.18, 0.2), toonMaterial('#4fd1ff', { emissive: '#0e5c80' }));
    visor.position.set(0, height * 0.82, -0.28);
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, 0.22), toonMaterial('#555b6e'));
    pack.position.set(0, height * 0.6, 0.38);
    this.placeholder.add(body, visor, pack);
    this.root.add(this.pose);
    this.root.add(this.placeholder);
  }

  /** Load a character and its clips. Safe to skip or fail: the capsule keeps working. Call again to swap characters. */
  async load(cfg: RigConfig = defaultRigConfig()): Promise<boolean> {
    const token = ++this.loadToken;
    try {
      const gltf = await assets.loadGLTF(cfg.character);
      const model = await assets.instance(cfg.character);
      if (token !== this.loadToken) return false;
      if (!hasSkinned(model)) throw new Error(`no skinned mesh in ${cfg.character}`);
      fitToHeight(model, this.height);
      // glTF characters face +Z; the controller faces -Z.
      model.rotation.y = Math.PI;
      this.unloadModel();
      this.model = model;
      this.pose.add(model);
      this.mixer = new THREE.AnimationMixer(model);
      const clips = gltf.animations;
      for (const anim of Object.keys(CLIPS) as PlayerAnim[]) {
        const clip = pickClip(clips, CLIPS[anim]);
        if (!clip) continue;
        // Each anim gets its own action so stand-ins can run at their own speed.
        const a = this.mixer.clipAction(clip.clone());
        if (ONE_SHOT.includes(anim)) {
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = true;
        }
        a.timeScale = POSE[anim]?.speed ?? 1;
        this.actions.set(anim, a);
      }
      for (const name of EXTRA) {
        const clip = pickClip(clips, [name]);
        if (clip) this.extra.set(name, this.mixer.clipAction(clip));
      }
      this.character = cfg.character;
      this.placeholder.visible = false;
      return true;
    } catch (err) {
      if (token === this.loadToken) console.warn('[PlayerRig] character unavailable, using placeholder', err);
      return false;
    }
  }

  /** Fire animation on the upper body (one shot, blended over the current clip). */
  playShoot(): void {
    this.playOverlay(this.currentAnim === 'run' ? 'Run_Shoot' : this.currentAnim === 'aim' ? 'Idle_Gun_Shoot' : 'Gun_Shoot');
  }

  /** Flinch when hit. */
  playHit(): void {
    this.playOverlay(Math.random() < 0.5 ? 'HitRecieve' : 'HitRecieve_2');
  }

  /** Snap to a state (local player) every frame. */
  sync(state: PlayerState, height: number, frameDt: number): void {
    this.root.position.set(state.pos[0], state.pos[1] - height / 2, state.pos[2]);
    this.root.rotation.y = state.yaw;
    this.animate(state, frameDt);
  }

  /** Remote players: push a new network state; `interpolate(alpha)` blends between the last two. */
  pushRemote(state: PlayerState, height: number): void {
    this.prev.copy(this.next);
    this.prevYaw = this.nextYaw;
    this.next.set(state.pos[0], state.pos[1] - height / 2, state.pos[2]);
    this.nextYaw = state.yaw;
  }
  interpolate(alpha: number, state: PlayerState, frameDt: number): void {
    this.root.position.lerpVectors(this.prev, this.next, alpha);
    this.root.rotation.y = this.prevYaw + shortAngle(this.prevYaw, this.nextYaw) * alpha;
    this.animate(state, frameDt);
  }

  private animate(state: PlayerState, frameDt: number): void {
    if (this.mixer) {
      this.play(state);
      const pose = POSE[state.anim];
      const k = 1 - Math.exp(-frameDt * 12);
      this.pose.scale.y += ((pose?.squash ?? 1) - this.pose.scale.y) * k;
      this.pose.rotation.x += (-(pose?.lean ?? 0) - this.pose.rotation.x) * k;
      this.mixer.update(frameDt);
      if (this.overlay && !this.overlay.isRunning()) this.overlay = null;
      return;
    }
    // Placeholder: crouch squash, dodge tilt, walk bob, downed lie-down.
    const speed = Math.hypot(state.vel[0], state.vel[2]);
    this.bob += frameDt * speed * 2.2;
    const p = this.placeholder;
    p.scale.y = state.crouching ? 0.65 : 1;
    p.position.y = state.grounded ? Math.abs(Math.sin(this.bob)) * 0.06 : 0;
    p.rotation.x = state.downed ? -Math.PI / 2 : state.anim === 'dodge' ? -0.8 : 0;
    p.position.z = state.downed ? 0.6 : 0;
  }

  /** Pick the action for this state, including Run_Back/Left/Right from velocity vs. facing. */
  private play(state: PlayerState): void {
    let action = this.actions.get(state.anim) ?? this.actions.get('idle') ?? null;
    if (state.anim === 'run' || (state.anim === 'walk' && state.aiming)) {
      const dir = strafeDir(state);
      const side = dir === 'back' ? 'Run_Back' : dir === 'left' ? 'Run_Left' : dir === 'right' ? 'Run_Right' : null;
      const strafe = side ? this.extra.get(side) : undefined;
      if (strafe) {
        strafe.timeScale = state.anim === 'walk' ? 0.6 : 1;
        action = strafe;
      }
    }
    this.currentAnim = state.anim;
    if (!action || action === this.current) return;
    const prev = this.current;
    this.current = action;
    action.reset().fadeIn(0.15).play();
    prev?.fadeOut(0.15);
  }

  private playOverlay(name: string): void {
    const a = this.extra.get(name);
    if (!a || !this.mixer) return;
    this.overlay?.stop();
    a.setLoop(THREE.LoopOnce, 1);
    a.reset();
    a.setEffectiveWeight(0.8);
    a.fadeIn(0.05).play();
    a.fadeOut(Math.max(0.1, a.getClip().duration * 0.5));
    this.overlay = a;
  }

  private unloadModel(): void {
    this.mixer?.stopAllAction();
    this.mixer = null;
    this.actions.clear();
    this.extra.clear();
    this.current = null;
    this.overlay = null;
    this.model?.removeFromParent();
    this.model = null;
  }

  dispose(): void {
    this.unloadModel();
    this.root.removeFromParent();
  }
}

/** 'forward' | 'back' | 'left' | 'right' from horizontal velocity relative to facing (-Z at yaw 0). */
export function strafeDir(state: Pick<PlayerState, 'vel' | 'yaw'>): 'forward' | 'back' | 'left' | 'right' | 'none' {
  const vx = state.vel[0], vz = state.vel[2];
  if (Math.hypot(vx, vz) < 0.3) return 'none';
  const fx = -Math.sin(state.yaw), fz = -Math.cos(state.yaw);
  const rx = Math.cos(state.yaw), rz = -Math.sin(state.yaw);
  const f = vx * fx + vz * fz;
  const r = vx * rx + vz * rz;
  if (Math.abs(f) >= Math.abs(r)) return f >= 0 ? 'forward' : 'back';
  return r >= 0 ? 'right' : 'left';
}

function hasSkinned(o: THREE.Object3D): boolean {
  let found = false;
  o.traverse((c) => {
    if ((c as THREE.SkinnedMesh).isSkinnedMesh) found = true;
  });
  return found;
}

/** Scale the model so it stands `height` tall with its feet at y = 0. */
function fitToHeight(model: THREE.Object3D, height: number): void {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const h = box.max.y - box.min.y;
  if (!(h > 0.01)) return;
  const k = height / h;
  model.scale.multiplyScalar(k);
  model.position.y -= box.min.y * k;
}

function pickClip(clips: THREE.AnimationClip[], names: string[]): THREE.AnimationClip | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/[\s-]/g, '_').replace(/^.*\|/, '');
  for (const n of names) {
    const c = clips.find((c) => norm(c.name) === norm(n));
    if (c) return c;
  }
  return undefined;
}

function shortAngle(a: number, b: number): number {
  const d = (b - a) % (Math.PI * 2);
  return ((2 * d) % (Math.PI * 2)) - d;
}
