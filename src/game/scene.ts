import * as THREE from 'three';
import { addToonLighting, bus, type Game, type GameScene, type SceneFactory } from '../core';
import { net } from '../net';
import { setLobbyStartScene } from '../net/lobby/LobbyScene';
import { ChaseCamera, buildStarfield, shipInputFromFrame } from '../ship';
import { StationPanel, STATIONS, STATION_LABEL } from '../ship/stations';
import { LandingPanel } from '../landing';
import { createUI, type GameUI } from '../ui';
import { StoryUi } from '../story';
import { initPhysics } from '../player';
import { starmap, MapScreen } from '../starmap';
import { colonies } from '../building';
import { GameSession } from './GameSession';
import { Surface } from './Surface';
import { installPlugins, installSessionPlugins, type GamePluginHandle } from './plugins';
import { bosses } from '../enemies/bosses';
import { saves, SaveMenu } from '../save';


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
  private session!: GameSession;
  private landingPanel!: LandingPanel;
  private stationPanel!: StationPanel;
  private ui!: GameUI;
  private storyUi!: StoryUi;
  private stars = buildStarfield();
  private surface: Surface | null = null;
  private plugins: GamePluginHandle[] = [];
  private sessionPlugins: GamePluginHandle[] = [];
  private map!: MapScreen;
  private saveMenu: SaveMenu | null = null;
  private saveModal = false;
  private onFoot = false;
  private label = document.createElement('div');
  private offs: Array<() => void> = [];

  constructor(private game: Game) {
    this.scene.background = new THREE.Color('#04050b');
    this.scene.add(this.stars);
    addToonLighting(this.scene, '#fff1d0');
  }

  get camera(): THREE.Camera {
    return this.onFoot && this.surface ? this.surface.cam.camera : this.chase.camera;
  }

  async enter(): Promise<void> {
    await initPhysics();
    this.session = new GameSession({ parent: this.scene, bosses });
    this.offs.push(starmap.attachNet(), colonies.attachNet());
    this.wireStarMap();
    this.sessionPlugins = installSessionPlugins({ scene: this.scene, net, session: this.session });
    this.map = new MapScreen(starmap);
    this.session.ship.owner = undefined;
    net.entities.register(this.session.ship);
    this.landingPanel = new LandingPanel(this.session.landing).mount();
    this.stationPanel = new StationPanel(this.session.stations).mount();
    // HUD (vitals, ammo, team, pings), objective panel, GOON ATTACK meter, boss bar, pause menu, subtitles, toasts.
    this.ui = createUI(this.game.input, () => net.isAuthority);
    this.ui.menu.playing = false;
    this.ui.hud.el.style.display = 'none';
    this.storyUi = new StoryUi(this.session.story).mount();
    Object.assign(this.label.style, { position: 'fixed', left: '50%', bottom: '18px', transform: 'translateX(-50%)', font: '600 13px system-ui', color: '#e6f1ff', textShadow: '0 1px 3px #000', pointerEvents: 'none' });
    document.getElementById('ui')?.appendChild(this.label);
    window.addEventListener('keydown', this.onKey);
    this.offs.push(
      bus.on('game:phase', (s) => this.onPhase(s.phase, s.planet, s.seed)),
      bus.on('landing:start', () => this.setFoot(false)),
    );
    this.session.begin();
    // The host's world autosaves every 2 minutes and on landing, takeoff and stage completion.
    if (saves.canSave) saves.startAutosave();
    if (!net.isOnline) void this.session.stations.claim('pilot');
  }

  exit(): void {
    window.removeEventListener('keydown', this.onKey);
    saves.stopAutosave();
    this.closeSaveMenu();
    this.saveMenu?.el.remove();
    this.offs.forEach((f) => f());
    this.clearPlanet();
    this.landingPanel.dispose();
    this.stationPanel.dispose();
    this.ui.dispose();
    this.storyUi.dispose();
    this.label.remove();
    for (const p of this.sessionPlugins) p.dispose?.();
    this.sessionPlugins = [];
    this.session.dispose();
  }

  /** Star map travel (M in orbit): the trip's landing is the crew's own landing minigame. */
  private wireStarMap(): void {
    const s = this.session;
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    starmap.handlers = {
      takeoff: async () => true, // already in orbit
      flyLeg: () => wait(1500),
      encounter: async () => 'avoided',
      land: async () => true, // the crew lands with G once there
      loadPlanet: async (node, seed) => { if (node.planet) s.travelTo(node.planet, seed); },
      fuel: () => s.ship.sim.stats.fuel,
      spendFuel: (n) => s.ship.sim.addFuel(-Math.min(n, s.ship.sim.stats.fuel)),
    };
  }

  private onPhase(phase: string, planetId: string, seed: number): void {
    this.clearPlanet();
    if (phase === 'planet') {
      this.surface = new Surface(this.scene, planetId, seed);
      this.plugins = installPlugins({ scene: this.scene, net, session: this.session, surface: this.surface, planetId });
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
    for (const p of this.plugins) p.dispose?.();
    this.plugins = [];
    this.surface?.dispose();
    this.surface = null;
  }

  private setFoot(on: boolean): void {
    if (on === this.onFoot) return;
    this.onFoot = on;
    // The on-foot HUD and losing-pointer-lock pause only make sense on the planet.
    this.ui.hud.el.style.display = on ? '' : 'none';
    this.ui.menu.playing = on;
    if (on) this.game.input.lock();
  }

  /** O: the host's worlds screen (new world, continue, load, save now, export, import). */
  private toggleSaveMenu(): void {
    if (this.saveMenu?.isOpen) return this.closeSaveMenu();
    this.saveMenu ??= new SaveMenu();
    bus.emit('ui:modal', { id: 'saves', open: true });
    this.game.input.unlock();
    void this.saveMenu.open();
  }

  private closeSaveMenu(): void {
    if (!this.saveMenu) return;
    if (this.saveMenu.isOpen) this.saveMenu.close();
    bus.emit('ui:modal', { id: 'saves', open: false });
    if (this.onFoot) this.game.input.lock();
  }

  private toast(text: string): void {
    bus.emit('ui:toast', { text, kind: 'warn' });
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || this.session.landing.local) return;
    const s = this.session;
    if (e.code === 'KeyO') this.toggleSaveMenu();
    if (e.code === 'KeyM' && s.state.phase === 'orbit') this.map.toggle();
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
    if (e.code === 'KeyG' && this.onFoot) {
      const rec = s.landing.recovery;
      if (rec.carriedBy(s.stations.me)) rec.install(s.me).catch((err: Error) => this.toast(err.message));
      else { const p = rec.nearest(s.me); if (p) rec.pickup(p.id, s.me).catch((err: Error) => this.toast(err.message)); }
    }
  };

  update(dt: number): void {
    const f = this.game.input.consume();
    const s = this.session;
    if (!this.onFoot && s.stations.mySeat() === 'pilot' && !s.landing.active && !s.landing.landed) s.stations.send('pilot', shipInputFromFrame(f));
    if (this.surface) {
      this.surface.update(dt, f, this.onFoot);
      const p = this.surface.myPosition();
      if (p) s.me.copy(p);
      for (const pl of this.plugins) pl.update?.(dt);
    }
    s.update(dt, this.landingPanel.takeInput());
    for (const pl of this.sessionPlugins) pl.update?.(dt);
  }

  frame(alpha: number, dt: number): void {
    const s = this.session;
    s.frame(dt);
    s.ship.frame(0.2, false);
    this.chase.update(s.ship.sim, dt);
    this.surface?.frame(alpha, dt);
    if (this.onFoot) this.ui.hud.frame(this.camera);
    if (this.saveMenu && !this.saveMenu.isOpen && this.saveModal) { this.saveModal = false; this.closeSaveMenu(); }
    if (this.saveMenu?.isOpen) this.saveModal = true;
    for (const pl of this.plugins) pl.frame?.(alpha, dt);
    for (const pl of this.sessionPlugins) pl.frame?.(alpha, dt);
    this.stationPanel.frame(dt, this.onFoot ? null : s.stations.mySeat(), s.stations.isHopping());
    this.landingPanel.frame(dt);
    this.storyUi.frame(dt);
    const seat = s.stations.mySeat();
    const planetName = s.state.planet.replace('planet.', '');
    this.label.textContent = s.landing.active ? '' : s.state.phase === 'orbit'
      ? `Orbit over ${planetName} · ${seat ? STATION_LABEL[seat] : 'no seat'} · N next seat · M star map · G land · O worlds`
      : s.state.phase === 'planet' ? `${planetName} · WASD move · LMB fire · R reload · E talk · hold E revive · G crash parts · I inventory · J workbench · H build · B ${this.onFoot ? 'board' : 'get out'} · T take off` : '';
  }
}

const factory: SceneFactory = (game) => {
  // The lobby's Start sends everyone into the real game (test pages can still pick with ?start=).
  if (!new URLSearchParams(location.search).get('start')) setLobbyStartScene('game');
  return new MainGameScene(game);
};
export default factory;
