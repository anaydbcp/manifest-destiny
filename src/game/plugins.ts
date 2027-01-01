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

/** What a plugin gets once per game session, at game start (orbit, trips, and the surface too). */
export interface GameSessionContext {
  scene: THREE.Scene;
  net: Net;
  session: GameSession;
}

/**
 * Every `src/game/plugins/<name>.ts` exports `install(ctx)` (each landing), `installSession(ctx)`
 * (once at game start, stepped in every phase until the scene exits), or both.
 */
export interface GamePlugin {
  install?(ctx: GamePluginContext): GamePluginHandle | void;
  installSession?(ctx: GameSessionContext): GamePluginHandle | void;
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

/** Install every session plugin once at game start. Step the handles every phase; dispose on exit. */
export function installSessionPlugins(ctx: GameSessionContext): GamePluginHandle[] {
  const out: GamePluginHandle[] = [];
  for (const [path, mod] of Object.entries(mods)) {
    try {
      const h = mod.installSession?.(ctx);
      if (h) out.push(h);
    } catch (err) {
      console.error(`[game] session plugin ${path} failed`, err);
    }
  }
  return out;
}
