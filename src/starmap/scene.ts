import * as THREE from 'three';
import { addToonLighting, assets, bus, type Game, type GameScene, type SceneFactory } from '../core';
import { buildShipModel, buildStarfield } from '../ship/model';
import { toast } from '../ui/widgets';
import { MapScreen } from './MapScreen';
import { stubHandlers } from './StarMap';
import { starmap } from './index';

/**
 * `?scene=starmap` — the sector map with stand-in travel: pick a planet, Travel, and watch
 * takeoff, each leg (zone shown), any encounter, arrival, landing and planet load play out on
 * timers. K marks where you are conquered and founds a colony with a beacon, R refuels,
 * M toggles the map. Real takeoff, flight, encounters and planet loading plug in through
 * `starmap.handlers` once src/landing, src/space and src/planets export them.
 */
class StarMapScene implements GameScene {
  readonly id = 'starmap';
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 4000);
  private ship = new THREE.Group();
  private screen!: MapScreen;
  private tank = { value: 100 };
  private speed = 0;
  private offs: Array<() => void> = [];

  constructor(_game: Game) {}

  async enter(): Promise<void> {
    this.scene.background = new THREE.Color('#05040c');
    this.scene.add(buildStarfield());
    addToonLighting(this.scene);
    this.camera.position.set(0, 3, 12);
    this.camera.lookAt(0, 0, 0);
    this.scene.add(this.ship);
    const fallback = buildShipModel().root;
    this.ship.add(fallback);
    const shipId = assets.find({ tag: 'ship' })[0];
    if (shipId) {
      try {
        await assets.loadGLTF(shipId);
        const model = await assets.instance(shipId);
        const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).length();
        if (size > 0.01) {
          model.scale.multiplyScalar(6 / size);
          fallback.removeFromParent();
          this.ship.add(model);
        }
      } catch {
        /* keep the primitive ship */
      }
    }

    starmap.handlers = stubHandlers({ ms: 1500, fuel: this.tank });
    this.screen = new MapScreen(starmap);
    this.screen.open();
    window.addEventListener('keydown', this.onKey);
    this.offs.push(
      bus.on('starmap:phase', ({ phase }) => {
        this.speed = phase === 'flight' ? 60 : phase === 'encounter' ? 15 : 0;
        if (phase === 'takeoff') toast('Takeoff', 'info');
        if (phase === 'landing') toast('Landing', 'info');
        if (phase === 'done') toast(`Arrived at ${starmap.node(starmap.at).name}`, 'good');
      }),
      bus.on('starmap:zoneEntered', ({ zone, radarJammed }) => toast(`Entering ${zone}${radarJammed ? ' (radar jammed)' : ''}`, 'info')),
      bus.on('starmap:encounter', ({ kind }) => toast(`Encounter: ${kind}`, 'warn')),
      bus.on('starmap:loadPlanet', ({ planet }) => toast(`Loading ${planet}`, 'info')),
      bus.on('starmap:travelFailed', ({ reason }) => toast(`Can't travel: ${reason}`, 'bad')),
    );
  }

  exit(): void {
    window.removeEventListener('keydown', this.onKey);
    this.offs.forEach((o) => o());
    this.screen.dispose();
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.code === 'KeyM') this.screen.toggle();
    if (e.code === 'KeyR') {
      this.tank.value = 100;
      bus.emit('starmap:changed', { at: starmap.at });
    }
    if (e.code === 'KeyK') {
      const n = starmap.node(starmap.at);
      if (n.planet) {
        bus.emit('starmap:conquered', { planet: n.planet });
        bus.emit('starmap:colonyFounded', { colony: { id: `colony.${n.id}`, node: n.id, name: `${n.name} Landing`, beacon: true, warnings: [] } });
        bus.emit('starmap:colonyWarning', { colony: `colony.${n.id}`, warning: { kind: 'request', text: 'Settlers need medical supplies' } });
        toast(`${n.name} conquered, colony founded`, 'good');
      }
    }
  };

  frame(_alpha: number, dt: number): void {
    this.ship.rotation.z = Math.sin(performance.now() / 900) * 0.08;
    this.ship.rotation.y += dt * (this.speed ? 0 : 0.2);
    const stars = this.scene.children.find((c) => c instanceof THREE.Points);
    if (stars) stars.position.z = (stars.position.z + dt * this.speed) % 1800;
  }
}

const factory: SceneFactory = (game) => new StarMapScene(game);
export default factory;
