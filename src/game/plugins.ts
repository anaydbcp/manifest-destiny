import type * as THREE from 'three';
import type { Net } from '../net';
import type { GameSession } from './GameSession';
import type { Surface } from './Surface';

/** What a plugin gets each time the crew lands on a planet. */
export interface GamePluginContext {
  scene: THREE.Scene;
  net: Net;
  session: GameSession;
  /** The planet surface: `planet`, `combat`, `world`, `players()`, `me()`, `crew()`, `cam`. */
  surface: Surface;
  planetId: string;
}

/** Optional per-step hooks a plugin returns; `dispose` runs when the crew leaves the planet. */
export interface GamePluginHandle {
  update?(dt: number): void;
  frame?(alpha: number, dt: number): void;
  dispose?(): void;
}

/** Every `src/game/plugins/<name>.ts` exports `install(ctx)`. */
export interface GamePlugin {
  install(ctx: GamePluginContext): GamePluginHandle | void;
}

const mods = import.meta.glob<GamePlugin>('./plugins/*.ts', { eager: true });

/** Install every plugin for one planet visit. Returns the handles to step and dispose. */
export function installPlugins(ctx: GamePluginContext): GamePluginHandle[] {
  const out: GamePluginHandle[] = [];
  for (const [path, mod] of Object.entries(mods)) {
    try {
      const h = mod.install?.(ctx);
      if (h) out.push(h);
    } catch (err) {
      console.error(`[game] plugin ${path} failed`, err);
    }
  }
  return out;
}
