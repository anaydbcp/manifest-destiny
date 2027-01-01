import * as THREE from 'three';
import { addToonLighting, bus, makeSkyPlaceholder, mulberry32, toonMaterial, type Game, type GameScene, type SceneFactory } from '../core';
import { addGround, addStaticBox, createWorld, initPhysics, type RAPIER } from './physics';
import { PlayerController } from './PlayerController';
import { PlayerRig, characterName, defaultRigConfig, playerCharacters, saveCharacterChoice } from './PlayerRig';
import { ShoulderCamera } from './ShoulderCamera';
import { toPlayerInput } from './types';

/** `?scene=player` — run, jump, dodge, jetpack, climb ledges and aim. V swaps shoulder, [ and ] change character, LMB plays the shoot clip. */
class PlayerTestScene implements GameScene {
  readonly id = 'player';
  readonly scene = new THREE.Scene();
  readonly cam = new ShoulderCamera();
  readonly camera = this.cam.camera;
  private world!: RAPIER.World;
  private player!: PlayerController;
  private rig = new PlayerRig();
  private yaw = 0;
  private pitch = 0;
  private hud = document.createElement('div');
  private pingMarkers: THREE.Mesh[] = [];

  constructor(private game: Game) {}

  async enter(): Promise<void> {
    await initPhysics();
    this.world = createWorld();
    this.scene.add(makeSkyPlaceholder());
    this.scene.fog = new THREE.Fog('#6a5a78', 60, 300);
    addToonLighting(this.scene);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), toonMaterial('#4d7a4a'));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    addGround(this.world);

    // Boxes of several heights for ledge climbing and cover.
    const rng = mulberry32(3);
    for (let i = 0; i < 30; i++) {
      const hx = 0.8 + rng() * 2, hz = 0.8 + rng() * 2, hy = [0.5, 0.75, 0.9, 1.5, 3][i % 5];
      const x = (rng() - 0.5) * 60, z = (rng() - 0.5) * 60 - 10;
      const m = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2), toonMaterial(i % 2 ? '#8b7d6b' : '#6e6a80'));
      m.position.set(x, hy, z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      addStaticBox(this.world, x, hy, z, hx, hy, hz);
    }

    this.player = new PlayerController('local', this.world, { x: 0, y: 0.05, z: 5 });
    this.scene.add(this.rig.root);
    void this.rig.load(defaultRigConfig());

    window.addEventListener('keydown', this.onKey);
    bus.on('player:ping', ({ point }) => this.addPing(point));
    Object.assign(this.hud.style, { position: 'fixed', left: '12px', bottom: '12px', font: '12px monospace', color: '#e6f1ff', textShadow: '0 1px 2px #000', pointerEvents: 'none', whiteSpace: 'pre' });
    document.getElementById('ui')?.appendChild(this.hud);
  }

  exit(): void {
    window.removeEventListener('keydown', this.onKey);
    this.hud.remove();
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.code === 'KeyV') this.cam.swapShoulder();
    if (e.code === 'BracketLeft' || e.code === 'BracketRight') this.cycleCharacter(e.code === 'BracketRight' ? 1 : -1);
  };

  private cycleCharacter(step: number): void {
    const all = playerCharacters();
    const i = Math.max(0, all.indexOf(this.rig.character ?? ''));
    const next = all[(i + step + all.length) % all.length];
    saveCharacterChoice(next);
    void this.rig.load(defaultRigConfig(next));
  }

  private addPing(p: [number, number, number]): void {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.3), toonMaterial('#ffd23f', { emissive: '#aa7700' }));
    m.position.set(p[0], p[1] + 0.5, p[2]);
    this.scene.add(m);
    this.pingMarkers.push(m);
    if (this.pingMarkers.length > 5) this.pingMarkers.shift()?.removeFromParent();
  }

  update(dt: number): void {
    const f = this.game.input.consume();
    this.yaw -= f.look.x * 0.0022;
    this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0022, -1.3, 1.3);
    this.player.applyInput(toPlayerInput(f, this.yaw, this.pitch));
    if (f.pressed.fire) this.rig.playShoot();
    this.player.step(dt);
    this.world.step();
  }

  frame(_alpha: number, frameDt: number): void {
    const s = this.player.state;
    this.rig.sync(s, this.player.currentHeight(), frameDt);
    this.cam.update(this.player, frameDt);
    for (const m of this.pingMarkers) m.rotation.y += frameDt * 2;
    this.hud.textContent = `anim ${s.anim}  stamina ${s.stamina.toFixed(0)}  fuel ${s.fuel.toFixed(0)}  grounded ${s.grounded}\n${this.rig.character ? characterName(this.rig.character) : 'capsule (model loading or missing)'}  [ ] change character\nWASD move · Shift sprint · Space jump · C crouch · Q dodge · F jetpack · RMB aim · V shoulder · Z ping · E interact`;
  }
}

const factory: SceneFactory = (game) => new PlayerTestScene(game);
export default factory;
