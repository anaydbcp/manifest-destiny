import * as THREE from 'three';
import { addToonLighting, bus, type Game, type GameScene, type SceneFactory } from '../core';
import { net } from '../net';
import { buildStarfield } from '../ship';
import '../content';
import { StoryDirector } from './StoryDirector';
import { StoryUi } from './StoryUi';
import { LORE } from './beats';
import type {} from '../objectives/events';

/**
 * `?scene=story`: 1 / 2 / 3 play the Thessa, Obrun, Kessrel briefings, L finds the next lore
 * entry, C conquers the current planet, V opens the ending vote (as if the Titan died),
 * F finishes the finale and shows the final screen.
 */
class StoryScene implements GameScene {
  readonly id = 'story';
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 5000);
  private story = new StoryDirector();
  private ui!: StoryUi;
  private help = document.createElement('div');

  constructor(_game: Game) {
    this.scene.background = new THREE.Color('#04050b');
    this.scene.add(buildStarfield());
    addToonLighting(this.scene);
  }

  enter(): void {
    this.ui = new StoryUi(this.story).mount();
    Object.assign(this.help.style, { position: 'fixed', left: '50%', top: '14px', transform: 'translateX(-50%)', font: '600 13px system-ui', color: '#e6f1ff', pointerEvents: 'none' });
    this.help.textContent = '1/2/3 briefings · L lore · C conquer planet · V ending vote · F final screen';
    document.getElementById('ui')?.appendChild(this.help);
    window.addEventListener('keydown', this.onKey);
  }

  exit(): void {
    window.removeEventListener('keydown', this.onKey);
    this.ui.dispose();
    this.help.remove();
    this.story.dispose();
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || !net.isAuthority) return;
    const planets = ['planet.thessa', 'planet.obrun', 'planet.kessrel'];
    const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
    if (i >= 0) this.story.brief(planets[i]!, true);
    if (e.code === 'KeyL') { const next = LORE.find((l) => !this.story.state.lore.includes(l.id)); if (next) this.story.collectLore(next.id); }
    if (e.code === 'KeyC' && this.story.state.planet) this.conquer(this.story.state.planet);
    if (e.code === 'KeyV') this.story.openChoice();
    if (e.code === 'KeyF') this.story.finish();
  };

  private conquer(planet: string): void {
    const chain = { 'planet.thessa': 'chain.thessa', 'planet.obrun': 'chain.obrun', 'planet.kessrel': 'chain.kessrel' }[planet] ?? '';
    bus.emit('objectives:planetConquered', { planet, chain, reward: '', at: { x: 0, y: 0, z: 0 } });
  }

  update(dt: number): void {
    this.story.update(dt);
    net.update(dt);
  }

  frame(_a: number, dt: number): void {
    net.frame();
    this.camera.rotation.y += dt * 0.02;
    this.ui.frame(dt);
  }
}

const factory: SceneFactory = (game) => new StoryScene(game);
export default factory;
