import { Renderer, type RendererOptions } from './Renderer';
import { GameLoop } from './GameLoop';
import { SceneManager } from './SceneManager';
import { InputManager } from './Input';
import { assets } from './Assets';
import { bus } from './EventBus';

/** Wires the core together. One instance per page (`Game.instance`). */
export class Game {
  static instance: Game;
  readonly renderer: Renderer;
  readonly scenes: SceneManager;
  readonly input: InputManager;
  readonly loop: GameLoop;
  readonly assets = assets;
  readonly bus = bus;

  constructor(container: HTMLElement, opts: RendererOptions = {}) {
    Game.instance = this;
    this.renderer = new Renderer(container, opts);
    this.scenes = new SceneManager(this.renderer);
    this.input = new InputManager(this.renderer.canvas);
    this.loop = new GameLoop({
      update: (dt) => this.scenes.update(dt),
      render: (alpha, frameDt) => {
        this.scenes.frame(alpha, frameDt);
        this.renderer.render();
      },
    });
  }

  start(): void {
    this.loop.start();
    bus.emit('core:ready', { time: performance.now() });
  }
}
