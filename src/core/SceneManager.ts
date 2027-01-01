import * as THREE from 'three';
import type { Renderer } from './Renderer';
import { bus } from './EventBus';

/** A game scene. Folders implement this and register with the SceneManager. */
export interface GameScene {
  readonly id: string;
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  /** Called once when entered; may be async (asset loading). */
  enter?(params?: unknown): void | Promise<void>;
  exit?(): void;
  /** Fixed-timestep simulation update. */
  update?(dt: number): void;
  /** Per-frame visual update (interpolation, camera, animation). */
  frame?(alpha: number, frameDt: number): void;
}

export class SceneManager {
  private scenes = new Map<string, GameScene>();
  private active: GameScene | null = null;

  constructor(private renderer: Renderer) {}

  register(scene: GameScene): void {
    this.scenes.set(scene.id, scene);
  }

  get current(): GameScene | null {
    return this.active;
  }

  async switchTo(id: string, params?: unknown): Promise<void> {
    const next = this.scenes.get(id);
    if (!next) throw new Error(`[SceneManager] unknown scene "${id}"`);
    const prev = this.active;
    prev?.exit?.();
    this.active = null;
    await next.enter?.(params);
    this.active = next;
    this.renderer.setScene(next.scene, next.camera);
    bus.emit('scene:changed', { from: prev?.id ?? null, to: id });
  }

  update(dt: number): void {
    this.active?.update?.(dt);
  }

  frame(alpha: number, frameDt: number): void {
    this.active?.frame?.(alpha, frameDt);
  }
}
