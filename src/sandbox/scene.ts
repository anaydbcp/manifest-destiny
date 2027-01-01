import type { SceneFactory } from '../core';
import { SandboxScene } from './SandboxScene';

/** `?scene=sandbox` — free-roam visual test world. See SandboxScene and README.md. */
const factory: SceneFactory = (game) => new SandboxScene(game);
export default factory;
