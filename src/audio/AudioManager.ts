import * as THREE from 'three';
import { Game, assets } from '../core';
import { settings } from '../ui/settings';
import { bus as gameBus } from '../core/EventBus';
import { CUES, type Bus, type Cue, type CueDef } from './bank';

export interface PlayOptions {
  /** World position for distance falloff and panning. */
  at?: [number, number, number] | { x: number; y: number; z: number };
  volume?: number;
  /** Playback rate (1 = normal). */
  rate?: number;
}

const MAX_VOICES = 28;
const MIN_GAP_MS = 35;

/**
 * Web Audio playback with four buses (ui, sfx, ambience, music) under a master gain. Volumes come
 * from ui/ settings. The context starts on the first click or key (browsers require a gesture).
 * Sounds that are missing from the manifest are silently skipped.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buses = new Map<Bus, GainNode>();
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private lastPlayed = new Map<string, number>();
  private voices = 0;
  private loops = new Map<string, { src: AudioBufferSourceNode; gain: GainNode }>();
  private pendingLoops = new Map<string, Cue>();
  private pos = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private up = new THREE.Vector3();

  constructor() {
    if (typeof window === 'undefined') return;
    const unlock = () => this.start();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    gameBus.on('ui:settingsChanged', () => this.applyVolumes());
  }

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  /** Create or resume the context (call from a user gesture). */
  start(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      for (const b of ['ui', 'sfx', 'ambience', 'music'] as Bus[]) {
        const g = this.ctx.createGain();
        g.connect(this.master);
        this.buses.set(b, g);
      }
      this.applyVolumes();
      const tick = () => {
        this.updateListener();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    for (const [key, cue] of this.pendingLoops) void this.loop(key, cue);
    this.pendingLoops.clear();
  }

  applyVolumes(): void {
    const s = settings.value;
    if (!this.master) return;
    this.master.gain.value = s.masterVolume;
    this.buses.get('ui')!.gain.value = s.uiVolume;
    this.buses.get('sfx')!.gain.value = s.sfxVolume;
    this.buses.get('ambience')!.gain.value = s.ambienceVolume ?? 0.6;
    this.buses.get('music')!.gain.value = s.musicVolume ?? 0.6;
  }

  private buffer(id: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(id);
    if (!p) {
      const ctx = this.ctx!;
      p = fetch(assets.url(id))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b))
        .catch(() => null);
      this.buffers.set(id, p);
    }
    return p;
  }

  private pick(def: CueDef): string | null {
    const ids = def.ids.filter((id) => assets.has(id));
    return ids.length ? ids[Math.floor(Math.random() * ids.length)]! : null;
  }

  /** Play a one-shot cue. */
  play(cue: Cue, opts: PlayOptions = {}): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = performance.now();
    const key = opts.at ? `${cue}@${Math.round(vec(opts.at)[0])}` : cue;
    if (now - (this.lastPlayed.get(key) ?? 0) < MIN_GAP_MS || this.voices >= MAX_VOICES) return;
    this.lastPlayed.set(key, now);
    const def: CueDef = CUES[cue];
    const id = this.pick(def);
    if (!id) return;
    this.voices++;
    void this.buffer(id).then((buf) => {
      const ctx = this.ctx;
      if (!buf || !ctx) return void this.voices--;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const spread = def.pitch ?? 0.03;
      src.playbackRate.value = (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * spread);
      const gain = ctx.createGain();
      gain.gain.value = (def.volume ?? 1) * (opts.volume ?? 1);
      let node: AudioNode = src;
      if (opts.at) {
        const [x, y, z] = vec(opts.at);
        const p = new PannerNode(ctx, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 5, maxDistance: 200, rolloffFactor: 1.1, positionX: x, positionY: y, positionZ: z });
        src.connect(p);
        node = p;
      }
      node.connect(gain).connect(this.buses.get(def.bus)!);
      src.onended = () => this.voices--;
      src.start();
    });
  }

  /** Start (or keep) a looping cue under `key`. Queued until audio is unlocked. */
  async loop(key: string, cue: Cue, volume = 1): Promise<void> {
    if (!this.ctx) {
      this.pendingLoops.set(key, cue);
      return;
    }
    if (this.loops.has(key)) return;
    const def: CueDef = CUES[cue];
    const id = this.pick(def);
    if (!id) return;
    const buf = await this.buffer(id);
    if (!buf || !this.ctx || this.loops.has(key)) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    gain.gain.linearRampToValueAtTime((def.volume ?? 1) * volume, this.ctx.currentTime + 1);
    src.connect(gain).connect(this.buses.get(def.bus)!);
    src.start();
    this.loops.set(key, { src, gain });
  }

  stopLoop(key: string): void {
    this.pendingLoops.delete(key);
    const l = this.loops.get(key);
    if (!l || !this.ctx) return;
    this.loops.delete(key);
    const t = this.ctx.currentTime;
    l.gain.gain.cancelScheduledValues(t);
    l.gain.gain.setValueAtTime(l.gain.gain.value, t);
    l.gain.gain.linearRampToValueAtTime(0, t + 0.6);
    l.src.stop(t + 0.7);
  }

  stopAllLoops(): void {
    for (const k of [...this.loops.keys(), ...this.pendingLoops.keys()]) this.stopLoop(k);
  }

  /** The listener follows the active scene's camera. */
  private updateListener(): void {
    const ctx = this.ctx;
    const cam = Game.instance?.scenes.current?.camera;
    if (!ctx || !cam) return;
    cam.getWorldPosition(this.pos);
    cam.getWorldDirection(this.fwd);
    this.up.set(0, 1, 0).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()));
    const l = ctx.listener;
    if (l.positionX) {
      l.positionX.value = this.pos.x;
      l.positionY.value = this.pos.y;
      l.positionZ.value = this.pos.z;
      l.forwardX.value = this.fwd.x;
      l.forwardY.value = this.fwd.y;
      l.forwardZ.value = this.fwd.z;
      l.upX.value = this.up.x;
      l.upY.value = this.up.y;
      l.upZ.value = this.up.z;
    }
  }
}

function vec(p: NonNullable<PlayOptions['at']>): [number, number, number] {
  return Array.isArray(p) ? p : [p.x, p.y, p.z];
}

/** The one audio manager for this page. */
export const audio = new AudioManager();
