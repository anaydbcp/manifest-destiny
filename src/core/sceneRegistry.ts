import type { GameScene } from './SceneManager';
import type { Game } from './Game';

/** A factory any folder can export as the default of `src/<folder>/scene.ts`.
 *  main.ts auto-registers every such file, so folders never need to edit main.ts.
 *  Open a scene with `?scene=<id>` in the URL. */
export type SceneFactory = (game: Game) => GameScene | GameScene[];
