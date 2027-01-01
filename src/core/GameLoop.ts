/** Fixed-timestep game loop: `update(dt)` runs at a fixed rate (default 60 Hz),
 *  `render(alpha)` runs once per animation frame with the interpolation factor. */
export interface LoopCallbacks {
  update: (dt: number) => void;
  render: (alpha: number, frameDt: number) => void;
}

export class GameLoop {
  readonly step: number;
  private acc = 0;
  private last = 0;
  private rafId = 0;
  private running = false;
  /** Seconds of simulated time since start. */
  time = 0;
  /** Cap to avoid a spiral of death after a tab stall. */
  maxFrame = 0.25;

  constructor(private cb: LoopCallbacks, hz = 60) {
    this.step = 1 / hz;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now() / 1000;
    const tick = () => {
      if (!this.running) return;
      const now = performance.now() / 1000;
      const frame = Math.min(now - this.last, this.maxFrame);
      this.last = now;
      this.acc += frame;
      while (this.acc >= this.step) {
        this.cb.update(this.step);
        this.time += this.step;
        this.acc -= this.step;
      }
      this.cb.render(this.acc / this.step, frame);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  get isRunning(): boolean {
    return this.running;
  }
}
