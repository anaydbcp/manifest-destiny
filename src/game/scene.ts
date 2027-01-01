import * as THREE from 'three';
import { addToonLighting, bus, toonMaterial, type Game, type GameScene, type SceneFactory } from '../core';
import { net } from '../net';
import { setLobbyStartScene } from '../net/lobby/LobbyScene';
import { ChaseCamera, buildStarfield, shipInputFromFrame } from '../ship';
import { StationPanel, STATIONS, STATION_LABEL } from '../ship/stations';
import { LandingPanel } from '../landing';
import { ObjectivePanel, toast } from '../ui';
import { StoryUi } from '../story';
import { Planet } from '../planets';
import { initPhysics, createWorld } from '../player';
import { GameSession } from './GameSession';

const WALK_SPEED = 8;

/**
 * `?scene=game` (the default entry, reached from the lobby's Start): the real game loop.
 * In orbit: N takes the next free seat, the pilot flies, G (pilot or host) starts the landing.
 * On the planet: WASD + mouse to walk, the campaign's objectives, lore and story run; T (pilot or
 * host, back in a seat with B) takes off for the next planet once the ship is flyable.
 */
export class MainGameScene implements GameScene {
  readonly id = 'game';
  readonly scene = new THREE.Scene();
  private chase = new ChaseCamera();
  private footCam = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 4000);
  private session!: GameSession;
  private landingPanel!: LandingPanel;
  private stationPanel!: StationPanel;
  private objectivePanel!: ObjectivePanel;
  private storyUi!: StoryUi;
  private stars = buildStarfield();
  private planet: Planet | null = null;
  private world: ReturnType<typeof createWorld> | null = null;
  private walker = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1, 4, 8), toonMaterial('#f2f2f2'));
  private others = new Map<string, THREE.Mesh>();
  private onFoot = false;
  private yaw = 0;
  private label = document.createElement('div');
  private offs: Array<() => void> = [];

  constructor(private game: Game) {
    this.scene.background = new THREE.Color('#04050b');
    this.scene.add(this.stars);
    addToonLighting(this.scene, '#fff1d0');
    this.walker.visible = false;
    this.scene.add(this.walker);
  }

  get camera(): THREE.Camera {
    return this.onFoot ? this.footCam : this.chase.camera;
  }

  async enter(): Promise<void> {
    await initPhysics();
    this.session = new GameSession({ parent: this.scene });
    this.session.ship.owner = undefined;
    net.entities.register(this.session.ship);
    this.landingPanel = new LandingPanel(this.session.landing).mount();
    this.stationPanel = new StationPanel(this.session.stations).mount();
    this.objectivePanel = new ObjectivePanel().mount();
    this.storyUi = new StoryUi(this.session.story).mount();
    Object.assign(this.label.style, { position: 'fixed', left: '50%', bottom: '18px', transform: 'translateX(-50%)', font: '600 13px system-ui', color: '#e6f1ff', textShadow: '0 1px 3px #000', pointerEvents: 'none' });
    document.getElementById('ui')?.appendChild(this.label);
    window.addEventListener('keydown', this.onKey);
    this.offs.push(
      bus.on('ui:toast', (t) => toast(t.text, t.kind, t.ms)),
      bus.on('game:phase', (s) => this.onPhase(s.phase, s.planet, s.seed)),
      bus.on('landing:start', () => this.setFoot(false)),
    );
    this.session.begin();
    if (!net.isOnline) void this.session.stations.claim('pilot');
  }

  exit(): void {
    window.removeEventListener('keydown', this.onKey);
    this.offs.forEach((f) => f());
    this.clearPlanet();
    this.landingPanel.dispose();
    this.stationPanel.dispose();
    this.objectivePanel.dispose();
    this.storyUi.dispose();
    this.label.remove();
    this.session.dispose();
  }

  private onPhase(phase: string, planetId: string, seed: number): void {
    this.clearPlanet();
    if (phase === 'planet') {
      this.world = createWorld();
      this.planet = new Planet(planetId, seed, this.world, this.scene);
      this.stars.visible = false;
      this.setFoot(true);
    } else {
      this.scene.background = new THREE.Color('#04050b');
      this.scene.fog = null;
      this.stars.visible = true;
      this.setFoot(false);
      if (phase === 'orbit' && net.isAuthority) this.session.landing.hover();
    }
  }

  private clearPlanet(): void {
    if (!this.planet) return;
    this.planet.dispose();
    this.planet = null;
    this.world?.free();
    this.world = null;
  }

  private setFoot(on: boolean): void {
    if (on === this.onFoot) return;
    this.onFoot = on;
    this.walker.visible = on;
    if (on) this.game.input.lock();
  }

  private toast(text: string): void {
    bus.emit('ui:toast', { text, kind: 'warn' });
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || this.session.landing.local) return;
    const s = this.session;
    if (e.code === 'KeyG' && s.state.phase === 'orbit') s.landing.request('landing').catch((err: Error) => this.toast(err.message));
    if (e.code === 'KeyT' && s.state.phase === 'planet') { this.setFoot(false); s.landing.request('takeoff').catch((err: Error) => this.toast(err.message)); }
    if (e.code === 'KeyB' && s.state.phase === 'planet') this.setFoot(!this.onFoot);
    if (e.code === 'KeyN') {
      const cur = s.stations.mySeat();
      const start = cur ? STATIONS.indexOf(cur) : -1;
      for (let k = 1; k <= STATIONS.length; k++) {
        const st = STATIONS[(start + k) % STATIONS.length]!;
        if (s.stations.seats[st] === null) { s.stations.claim(st).then(() => bus.emit('ui:toast', { text: `Moving to ${STATION_LABEL[st]}`, kind: 'info' })).catch((err: Error) => this.toast(err.message)); break; }
      }
    }
    if (e.code === 'KeyE' && this.onFoot) {
      const rec = s.landing.recovery;
      if (rec.carriedBy(s.stations.me)) rec.install(s.me).catch((err: Error) => this.toast(err.message));
      else { const p = rec.nearest(s.me); if (p) rec.pickup(p.id, s.me).catch((err: Error) => this.toast(err.message)); }
    }
  };

  update(dt: number): void {
    const f = this.game.input.consume();
    const s = this.session;
    if (!this.onFoot && s.stations.mySeat() === 'pilot' && !s.landing.active && !s.landing.landed) s.stations.send('pilot', shipInputFromFrame(f));
    if (this.onFoot && this.planet) {
      this.yaw -= f.look.x * 0.003;
      const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const speed = WALK_SPEED * (f.held.sprint ? 1.6 : 1);
      s.me.addScaledVector(fwd, f.move.y * speed * dt).addScaledVector(right, f.move.x * speed * dt);
      s.me.y = this.planet.heightAt(s.me.x, s.me.z);
    }
    if (net.isAuthority) this.planet?.update(dt);
    s.update(dt, this.landingPanel.takeInput());
  }

  frame(_a: number, dt: number): void {
    const s = this.session;
    s.frame(dt);
    s.ship.frame(0.2, false);
    this.chase.update(s.ship.sim, dt);
    if (this.onFoot) {
      this.walker.position.copy(s.me).add(new THREE.Vector3(0, 0.95, 0));
      const back = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(6);
      this.footCam.position.copy(this.walker.position).add(back).add(new THREE.Vector3(0, 2.5, 0));
      this.footCam.lookAt(this.walker.position.clone().add(new THREE.Vector3(0, 1, 0)));
      this.footCam.aspect = innerWidth / innerHeight;
      this.footCam.updateProjectionMatrix();
    }
    // Teammates on foot (host knows everyone; others see themselves only for now).
    for (const [id, p] of s.positions) {
      if (id === (net.selfId ?? 'local')) continue;
      let m = this.others.get(id);
      if (!m) { m = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1, 4, 8), toonMaterial('#7fd1ff')); this.scene.add(m); this.others.set(id, m); }
      m.visible = s.state.phase === 'planet';
      m.position.set(p.x, p.y + 0.95, p.z);
    }
    this.stationPanel.frame(dt, this.onFoot ? null : s.stations.mySeat(), s.stations.isHopping());
    this.landingPanel.frame(dt);
    this.storyUi.frame(dt);
    const seat = s.stations.mySeat();
    const planetName = s.state.planet.replace('planet.', '');
    this.label.textContent = s.landing.active ? '' : s.state.phase === 'orbit'
      ? `Orbit over ${planetName} · ${seat ? STATION_LABEL[seat] : 'no seat'} · N next seat · G land`
      : s.state.phase === 'planet' ? `${planetName} · WASD walk · E pick up / install · B ${this.onFoot ? 'board' : 'get out'} · T take off` : '';
  }
}

const factory: SceneFactory = (game) => {
  // The lobby's Start sends everyone into the real game (test pages can still pick with ?start=).
  if (!new URLSearchParams(location.search).get('start')) setLobbyStartScene('game');
  return new MainGameScene(game);
};
export default factory;
