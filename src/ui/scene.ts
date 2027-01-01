import * as THREE from 'three';
import { addToonLighting, bus, makeSkyPlaceholder, toonMaterial, type Game, type GameScene, type SceneFactory } from '../core';
import { createUI, type GameUI } from './index';
import { TimingBar } from './widgets';
import { h } from './dom';

/**
 * `?scene=ui` — HUD demo with fake data. Keys: 1 damage, 2 heal, LMB shoot (ammo, hit marker),
 * R reload, 3 start a fake goon attack, 4 advance the fake objective, Z ping, Space timing bar, Esc/P pause.
 */
class UiTestScene implements GameScene {
  readonly id = 'ui';
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
  private ui!: GameUI;
  private hp = 100;
  private mag = 30;
  private goons = { active: false, left: 0, total: 0, wave: 0, spawnLeft: 0, t: 0 };
  private stage = 0;
  private kills = 0;
  private timing = new TimingBar(0.55, 0.15, 0.8);
  private timingBox = h('div', { style: 'position:absolute;left:50%;bottom:120px;transform:translateX(-50%)' });
  private yaw = 0;

  constructor(private game: Game) {
    this.scene.add(makeSkyPlaceholder());
    addToonLighting(this.scene);
    const g = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), toonMaterial('#4d7a4a'));
    g.rotation.x = -Math.PI / 2;
    this.scene.add(g);
    for (let i = 0; i < 8; i++) {
      const d = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1, 4, 8), toonMaterial('#b6ff3b'));
      d.position.set(Math.cos(i) * 10, 0.9, Math.sin(i) * 10 - 6);
      this.scene.add(d);
    }
    this.camera.position.set(0, 1.7, 4);
  }

  enter(): void {
    window.addEventListener('keydown', this.onKey);
    this.ui = createUI(this.game.input);
    this.timingBox.appendChild(this.timing.el);
    this.ui.hud.el.appendChild(this.timingBox);
    bus.emit('ui:team', { members: [
      { id: 'a', name: 'Anay', hp: 80, maxHp: 100 }, { id: 'b', name: 'Rook', hp: 0, maxHp: 100, downed: true },
      { id: 'c', name: 'Vesper', hp: 55, maxHp: 100 },
    ] });
    bus.emit('ui:ammo', { mag: this.mag, magSize: 30, reserve: 120, gunName: 'Survey Rifle' });
    this.pushObjective();
    bus.emit('ui:toast', { text: 'UI test: 1/2 damage/heal · 3 goon attack · 4 objective · Z ping · Space timing', kind: 'info', ms: 6000 });
  }

  exit(): void {
    window.removeEventListener('keydown', this.onKey);
    this.ui.dispose();
  }

  private pushObjective(): void {
    const stages = [
      { id: 's1', title: 'Secure the landing hub', reveal: 'The Authority wants a foothold.', tasks: [{ id: 'hub', label: 'Reach the hub', have: 0, need: 1 }] },
      { id: 's2', title: 'Drive off the wardens', reveal: 'Veyari wardens watch the ridge.', tasks: [{ id: 'kill', label: 'Veyari Wardens', have: 0, need: 8 }, { id: 'tower', label: 'Disable signal tower', have: 0, need: 1 }] },
      { id: 's3', title: 'Recover the carvings', tasks: [{ id: 'carve', label: 'Carvings', have: 0, need: 3 }] },
    ];
    const done = stages.slice(0, this.stage).map((s) => ({ id: s.id, title: s.title }));
    bus.emit('ui:objectiveChain', { planet: 'Thessa', chainName: 'The Green Claim', progress: this.stage / 5, current: stages[this.stage] ?? null, done });
    this.kills = 0;
  }

  update(dt: number): void {
    const f = this.game.input.consume();
    if (f.pressed.pause) this.ui.menu.handlePausePressed();
    if (this.ui.menu.isOpen) return;
    this.yaw -= f.look.x * 0.002;
    if (f.pressed.fire && this.mag > 0) {
      this.mag--;
      bus.emit('ui:ammo', { mag: this.mag, magSize: 30, reserve: 120, gunName: 'Survey Rifle' });
      const kill = Math.random() < 0.25;
      bus.emit('ui:hitMarker', { kill });
      if (kill) {
        bus.emit('ui:killFeed', { killer: 'You', victim: this.goons.active ? 'Skitter Goon' : 'Veyari Warden', weapon: 'Survey Rifle' });
        if (this.goons.active && this.goons.left > 0) this.goons.left--;
        if (this.stage === 1) bus.emit('ui:objectiveProgress', { taskId: 'kill', have: ++this.kills });
      }
    }
    if (f.pressed.reload) {
      bus.emit('ui:ammo', { mag: 0, magSize: 30, reloading: true, gunName: 'Survey Rifle' });
      setTimeout(() => { this.mag = 30; bus.emit('ui:ammo', { mag: 30, magSize: 30, reserve: 90, gunName: 'Survey Rifle' }); }, 1200);
    }
    if (f.pressed.ping) bus.emit('ui:ping', { id: 'me', point: [Math.sin(this.yaw) * -8, 0.5, Math.cos(this.yaw) * -8 + 4], label: 'YOU' });
    if (f.pressed.jump) bus.emit('ui:toast', { text: this.timing.press() ? 'Perfect!' : 'Missed', kind: 'good' });
    this.timing.update(dt);

    // Fake goon attack: spawn over 3 s, die when shot or slowly on their own.
    const g = this.goons;
    if (g.active) {
      g.t += dt;
      if (g.spawnLeft > 0 && g.t > 0.15) { g.t = 0; g.spawnLeft--; g.left++; g.total++; }
      if (g.spawnLeft === 0 && Math.random() < dt * 1.5 && g.left > 0) g.left--;
      bus.emit('ui:goonMeter', { active: true, left: g.left, total: Math.max(g.total, 1), wave: g.wave, waves: 3 });
      if (g.spawnLeft === 0 && g.left === 0) {
        g.active = false;
        bus.emit('ui:goonCleared', {});
      }
    }
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.code === 'Digit1') { this.hp = Math.max(0, this.hp - 17); bus.emit('ui:vitals', { hp: this.hp, shield: Math.max(0, 50 - (100 - this.hp)) }); }
    if (e.code === 'Digit2') { this.hp = Math.min(100, this.hp + 20); bus.emit('ui:vitals', { hp: this.hp }); }
    if (e.code === 'Digit3' && !this.goons.active) Object.assign(this.goons, { active: true, left: 0, total: 0, wave: this.goons.wave + 1, spawnLeft: 23, t: 0 });
    if (e.code === 'Digit4') {
      if (this.stage === 0) bus.emit('ui:objectiveProgress', { taskId: 'hub', have: 1 });
      this.stage++;
      setTimeout(() => this.pushObjective(), 400);
    }
  };

  frame(): void {
    this.camera.rotation.set(0, this.yaw, 0, 'YXZ');
    this.ui.hud.frame(this.camera);
  }
}

const factory: SceneFactory = (game) => new UiTestScene(game);
export default factory;
