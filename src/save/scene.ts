import * as THREE from 'three';
import { addToonLighting, bus, makeSkyPlaceholder, toonMaterial, type Game, type GameScene, type SceneFactory } from '../core';
import { toast } from '../ui';
import { saves, registerSaveable } from './SaveManager';
import { SaveMenu } from './SaveMenu';

/** `?scene=saves` — a cube you can move (WASD) and a counter (Space); M opens the worlds menu. Save, close the tab, reopen, Continue. */
class SaveTestScene implements GameScene {
  readonly id = 'saves';
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  private cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), toonMaterial('#4fd1ff'));
  private counter = 0;
  private menu!: SaveMenu;
  private off: Array<() => void> = [];

  constructor(private game: Game) {
    this.scene.add(makeSkyPlaceholder());
    addToonLighting(this.scene);
    const g = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), toonMaterial('#4d7a4a'));
    g.rotation.x = -Math.PI / 2;
    this.scene.add(g, this.cube);
    this.cube.position.y = 0.5;
    this.camera.position.set(0, 12, 14);
    this.camera.lookAt(0, 0, 0);
  }

  enter(): void {
    this.menu = new SaveMenu();
    this.off.push(
      registerSaveable('test.cube', () => ({ x: this.cube.position.x, z: this.cube.position.z, counter: this.counter }), (s) => {
        const v = s as { x: number; z: number; counter: number };
        this.cube.position.set(v.x, 0.5, v.z);
        this.counter = v.counter;
      }),
      bus.on('save:saved', ({ version, where, reason }) => toast(`Saved v${version} (${where}, ${reason})`, 'good')),
      bus.on('save:error', ({ message }) => toast(message, 'warn')),
    );
    saves.startAutosave();
    window.addEventListener('keydown', this.onKey);
    toast('WASD move · Space +1 · M worlds menu', 'info', 5000);
  }
  exit(): void {
    saves.stopAutosave();
    this.off.forEach((f) => f());
    window.removeEventListener('keydown', this.onKey);
  }
  private onKey = (e: KeyboardEvent) => {
    if (e.code === 'KeyM') void (this.menu.isOpen ? this.menu.close() : this.menu.open());
    if (e.code === 'Space') { this.counter++; toast(`Counter ${this.counter}`); }
  };
  update(dt: number): void {
    const f = this.game.input.consume();
    this.cube.position.x += f.move.x * dt * 6;
    this.cube.position.z -= f.move.y * dt * 6;
    this.cube.rotation.y += dt;
  }
}

const factory: SceneFactory = (game) => new SaveTestScene(game);
export default factory;
