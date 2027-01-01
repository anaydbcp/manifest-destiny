import { Game, TestScene, assets, type SceneFactory } from './core';

/** Boot: load the asset manifest, register scenes, show the test scene (or ?scene=<id>). */
async function boot(): Promise<void> {
  const fill = document.getElementById('boot-fill');
  const status = document.getElementById('boot-status');
  const bootEl = document.getElementById('boot');
  const setProgress = (p: number, msg: string) => {
    if (fill) fill.style.width = `${Math.round(p * 100)}%`;
    if (status) status.textContent = msg;
  };

  setProgress(0.1, 'Starting engine…');
  const game = new Game(document.getElementById('app')!);

  setProgress(0.3, 'Loading asset manifest…');
  await assets.loadManifest();

  setProgress(0.6, 'Registering scenes…');
  game.scenes.register(new TestScene(game.input));
  const mods = import.meta.glob<{ default: SceneFactory }>('./*/scene.ts', { eager: true });
  for (const [path, mod] of Object.entries(mods)) {
    try {
      const made = mod.default(game);
      for (const s of Array.isArray(made) ? made : [made]) game.scenes.register(s);
    } catch (err) {
      console.error(`[boot] scene factory ${path} failed`, err);
    }
  }

  // Default entry: the lobby (host or join), whose Start opens the main game scene (`?scene=game` plays solo).
  const wanted = new URLSearchParams(location.search).get('scene') ?? 'lobby';
  setProgress(0.9, `Entering ${wanted}…`);
  try {
    await game.scenes.switchTo(wanted);
  } catch (err) {
    console.warn(err);
    await game.scenes.switchTo('test');
  }
  game.start();
  setProgress(1, 'Click to play');

  const enter = () => {
    game.input.lock();
    if (bootEl) {
      bootEl.style.opacity = '0';
      setTimeout(() => bootEl.remove(), 400);
    }
  };
  bootEl?.addEventListener('click', enter, { once: true });
  game.renderer.canvas.addEventListener('click', () => game.input.lock());
  (window as unknown as { game: Game }).game = game;
}

boot().catch((err) => {
  console.error(err);
  const status = document.getElementById('boot-status');
  if (status) status.textContent = `Boot failed: ${String(err)}`;
});
