import * as THREE from 'three';
import { assets, toonMaterial } from '../core';
import type { PlayerAnim, PlayerState } from './types';

/**
 * Visual for a player: Quaternius Ultimate Modular Characters parts + Universal Animation
 * Library clips through an AnimationMixer. Falls back to a toon capsule if assets are missing.
 */
export interface RigConfig {
  /** Manifest ids (or paths) of the character parts, e.g. head, torso, legs, feet. The first part carries the skeleton. */
  parts: string[];
  /** Manifest ids (or paths) of animation library GLBs (UAL 1 and 2). */
  animLibraries: string[];
  /** Body color for the placeholder. */
  color?: THREE.ColorRepresentation;
}

/** Keyword matches against clip names in the animation libraries, first match wins. */
const CLIP_KEYWORDS: Record<PlayerAnim, string[]> = {
  idle: ['idle_loop', 'idle'],
  walk: ['walk_loop', 'walk'],
  run: ['sprint_loop', 'jog_fwd', 'run', 'sprint'],
  jump: ['jump_start', 'jump'],
  fall: ['jump_loop', 'fall', 'jump'],
  crouch: ['crouch_idle', 'crouch'],
  crouchWalk: ['crouch_fwd', 'crouch_walk', 'crouch'],
  dodge: ['roll', 'dodge'],
  aim: ['pistol_aim', 'aim', 'idle_gun', 'gun'],
  downed: ['death', 'downed', 'crawl'],
  revive: ['interact', 'pickup', 'revive'],
  jetpack: ['jump_loop', 'fall', 'jump'],
  climb: ['climb', 'jump'],
};
const ONE_SHOT: PlayerAnim[] = ['jump', 'dodge', 'downed', 'revive', 'climb'];

/** Guess the default Quaternius/UAL manifest ids from tags if none are given. */
export function defaultRigConfig(): RigConfig {
  const parts = assets.find({ tag: 'character-part' });
  const anims = assets.find({ tag: 'animation-library' });
  return { parts: parts.slice(0, 4), animLibraries: anims };
}

export class PlayerRig {
  readonly root = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<PlayerAnim, THREE.AnimationAction>();
  private current: PlayerAnim | null = null;
  private placeholder: THREE.Group;
  private bob = 0;
  /** Interpolation buffers for remote players. */
  private prev = new THREE.Vector3();
  private next = new THREE.Vector3();
  private prevYaw = 0;
  private nextYaw = 0;

  constructor(height = 1.8, color: THREE.ColorRepresentation = '#e0a040') {
    this.placeholder = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, height - 0.7, 4, 10), toonMaterial(color));
    body.position.y = height / 2;
    body.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.18, 0.2), toonMaterial('#4fd1ff', { emissive: '#0e5c80' }));
    visor.position.set(0, height * 0.82, -0.28);
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, 0.22), toonMaterial('#555b6e'));
    pack.position.set(0, height * 0.6, 0.38);
    this.placeholder.add(body, visor, pack);
    this.root.add(this.placeholder);
  }

  /** Load model parts and clips. Safe to skip: the placeholder keeps working. */
  async load(cfg: RigConfig): Promise<void> {
    if (!cfg.parts.length) return;
    try {
      const gltfs = await Promise.all(cfg.parts.map((p) => assets.loadGLTF(p)));
      const base = (await assets.instance(cfg.parts[0])) as THREE.Object3D;
      // Bind extra parts' skinned meshes to the base skeleton by bone name.
      const baseSkinned = findSkinned(base);
      for (let i = 1; i < gltfs.length; i++) {
        const part = (await assets.instance(cfg.parts[i])) as THREE.Object3D;
        part.traverse((o) => {
          const sm = o as THREE.SkinnedMesh;
          if (sm.isSkinnedMesh && baseSkinned) {
            const bones = sm.skeleton.bones.map((b) => baseSkinned.skeleton.getBoneByName(b.name) ?? b);
            sm.bind(new THREE.Skeleton(bones, sm.skeleton.boneInverses), sm.bindMatrix);
          }
        });
        base.add(part);
      }
      const clips: THREE.AnimationClip[] = [...gltfs.flatMap((g) => g.animations)];
      for (const lib of cfg.animLibraries) {
        try {
          clips.push(...(await assets.loadGLTF(lib)).animations);
        } catch {
          /* missing library */
        }
      }
      // Face -Z like the controller.
      base.rotation.y = Math.PI;
      this.mixer = new THREE.AnimationMixer(base);
      for (const anim of Object.keys(CLIP_KEYWORDS) as PlayerAnim[]) {
        const clip = pickClip(clips, CLIP_KEYWORDS[anim]);
        if (!clip) continue;
        const a = this.mixer.clipAction(clip);
        if (ONE_SHOT.includes(anim) && anim !== 'downed') {
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = true;
        }
        if (anim === 'downed') {
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = true;
        }
        this.actions.set(anim, a);
      }
      this.root.remove(this.placeholder);
      this.root.add(base);
    } catch (err) {
      console.warn('[PlayerRig] character assets unavailable, using placeholder', err);
    }
  }

  /** Snap to a state (local player) every frame. */
  sync(state: PlayerState, height: number, frameDt: number): void {
    this.root.position.set(state.pos[0], state.pos[1] - height / 2, state.pos[2]);
    this.root.rotation.y = state.yaw;
    this.animate(state, frameDt);
  }

  /** Remote players: push a new network state; `frame(alpha)` interpolates between the last two. */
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
      this.play(state.anim);
      this.mixer.update(frameDt);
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

  private play(anim: PlayerAnim): void {
    if (anim === this.current) return;
    const next = this.actions.get(anim) ?? this.actions.get('idle');
    const prev = this.current ? this.actions.get(this.current) : undefined;
    this.current = anim;
    if (!next || next === prev) return;
    next.reset().fadeIn(0.15).play();
    prev?.fadeOut(0.15);
  }

  dispose(): void {
    this.mixer?.stopAllAction();
    this.root.removeFromParent();
  }
}

function findSkinned(o: THREE.Object3D): THREE.SkinnedMesh | null {
  let found: THREE.SkinnedMesh | null = null;
  o.traverse((c) => {
    if (!found && (c as THREE.SkinnedMesh).isSkinnedMesh) found = c as THREE.SkinnedMesh;
  });
  return found;
}

function pickClip(clips: THREE.AnimationClip[], keys: string[]): THREE.AnimationClip | undefined {
  for (const k of keys) {
    const c = clips.find((c) => c.name.toLowerCase().replace(/[\s-]/g, '_').includes(k));
    if (c) return c;
  }
  return undefined;
}

function shortAngle(a: number, b: number): number {
  const d = (b - a) % (Math.PI * 2);
  return ((2 * d) % (Math.PI * 2)) - d;
}
