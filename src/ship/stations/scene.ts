import * as THREE from 'three';
import { addToonLighting, bus, mulberry32, toonMaterial, type Game, type GameScene } from '../../core';
import { net, type NetEntity } from '../../net';
import { ShipEntity } from '../ShipEntity';
import { ChaseCamera } from '../ChaseCamera';
import { buildAsteroidField, buildStarfield } from '../model';
import { shipInputFromFrame, CREW_SHIP_ID } from '../controls';
import { StationSystem, type TurretInput } from './StationSystem';
import { StationPanel } from './StationPanel';
import { HOTSPOTS, STATIONS, STATION_LABEL, type SpaceTarget, type StationId } from './types';

/** Target drone / missile synced from the host. */
class Drone implements NetEntity<{ x: number; y: number; z: number; hp: number }>, SpaceTarget {
  readonly kind;
  readonly mesh: THREE.Mesh;
  pos = new THREE.Vector3();
  hp: number;
  vel = new THREE.Vector3();
  constructor(readonly id: string, readonly name: string, kind: 'drone' | 'missile', readonly radius: number, parent: THREE.Object3D) {
    this.kind = kind;
    this.hp = kind === 'missile' ? 20 : 80;
    this.mesh = new THREE.Mesh(kind === 'missile' ? new THREE.ConeGeometry(0.6, 2.4, 6) : new THREE.OctahedronGeometry(radius), toonMaterial(kind === 'missile' ? '#ff5a5a' : '#b6ff3b', { emissive: kind === 'missile' ? '#661111' : '#2d5a0a' }));
    parent.add(this.mesh);
  }
  position() { return this.pos; }
  alive() { return this.hp > 0; }
  damage(n: number) { this.hp = Math.max(0, this.hp - n); }
  getState() { return { x: Math.round(this.pos.x * 100) / 100, y: Math.round(this.pos.y * 100) / 100, z: Math.round(this.pos.z * 100) / 100, hp: Math.round(this.hp) }; }
  setState(s: { x: number; y: number; z: number; hp: number }) { this.pos.set(s.x, s.y, s.z); this.hp = s.hp; }
  frame() {
    this.mesh.position.copy(this.pos);
    this.mesh.visible = this.alive();
    if (this.kind === 'missile' && this.vel.lengthSq() > 0) this.mesh.lookAt(this.pos.clone().add(this.vel)), this.mesh.rotateX(Math.PI / 2);
    else this.mesh.rotation.y += 0.03;
  }
}

/**
 * `?scene=stations` (or from the lobby): Tab shows seat hotspots on the ship; click one to take it
 * (about 1.5 s to move). Empty seats run on autopilot. L locks/unlocks seats (host, test).
 */
export class StationsScene implements GameScene {
  readonly id = 'stations';
  readonly scene = new THREE.Scene();
  readonly chase = new ChaseCamera();
  readonly camera = this.chase.camera;
  private ship: ShipEntity;
  private sys: StationSystem;
  private panel!: StationPanel;
  private drones: Drone[] = [];
  private hotspots = new Map<StationId, THREE.Mesh>();
  private seatView = false;
  private mouse = new THREE.Vector2(9, 9);
  private aim = { yaw: 0, pitch: 0 };
  private fx: Array<{ o: THREE.Object3D; t: number }> = [];
  private label = document.createElement('div');
  private offs: Array<() => void> = [];
  private missileT = 10;
  private missileSeq = 0;
  private scanTarget: string | null = null;

  constructor(private game: Game) {
    this.scene.background = new THREE.Color('#04050b');
    this.scene.add(buildStarfield());
    addToonLighting(this.scene, '#ffe6c0');
    const rng = mulberry32(99);
    const field = buildAsteroidField(99, 160, 600, rng);
    this.scene.add(field.mesh);
    this.ship = new ShipEntity(CREW_SHIP_ID, this.scene);
    this.ship.sim.obstacles = field.spheres;
    this.sys = new StationSystem(this.ship);
    for (const s of STATIONS) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 8), new THREE.MeshBasicMaterial({ color: '#4fd1ff', transparent: true, opacity: 0.85 }));
      m.position.set(...HOTSPOTS[s]);
      m.userData.station = s;
      m.visible = false;
      this.ship.object.add(m);
      this.hotspots.set(s, m);
    }
    for (let i = 0; i < 6; i++) {
      const d = new Drone(`drone:${i}`, `Drone ${i + 1}`, 'drone', 2.2, this.scene);
      d.pos.set(Math.cos(i) * 80, (i % 3 - 1) * 20, Math.sin(i) * 80);
      this.drones.push(d);
    }
    for (let i = 0; i < 3; i++) this.drones.push(new Drone(`missile:${i}`, 'Missile', 'missile', 1.4, this.scene));
    for (const m of this.drones.filter((d) => d.kind === 'missile')) m.hp = 0;
  }

  enter(): void {
    this.ship.owner = undefined; // host steps it through the pilot station
    net.entities.register(this.ship);
    for (const d of this.drones) { net.entities.register(d); this.sys.targets.set(d.id, d); }
    this.panel = new StationPanel(this.sys).mount();
    Object.assign(this.label.style, { position: 'fixed', left: '50%', top: '40%', transform: 'translate(-50%,-50%)', font: '600 14px system-ui', color: '#e6f1ff', textShadow: '0 1px 3px #000', pointerEvents: 'none' });
    document.getElementById('ui')?.appendChild(this.label);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    this.offs.push(
      bus.on('stations:turretFire', (f) => this.tracer(new THREE.Vector3(...f.from), new THREE.Vector3(...f.dir), f.hit !== null, f.auto)),
      bus.on('stations:countermeasure', () => this.flares()),
      bus.on('net:peerLeft', ({ id }) => this.sys.release(id)),
    );
    // Offline: start in the pilot seat.
    if (!net.isOnline) void this.sys.claim('pilot');
  }

  exit(): void {
    this.offs.forEach((f) => f());
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    this.panel.dispose();
    this.label.remove();
    this.sys.dispose();
  }

  private setSeatView(on: boolean): void {
    this.seatView = on;
    for (const m of this.hotspots.values()) m.visible = on;
    if (on) this.game.input.unlock();
    else this.game.input.lock();
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.code === 'Tab') { e.preventDefault(); this.setSeatView(!this.seatView); }
    if (e.code === 'KeyL' && net.isAuthority) (this.sys.locked ? this.sys.unlockSeats() : this.sys.lockSeats());
    const seat = this.sys.mySeat();
    if (seat === 'engineer') {
      const p = this.panel.power;
      if (e.code === 'Digit1') p.engines += 0.5;
      if (e.code === 'Digit2') p.guns += 0.5;
      if (e.code === 'Digit3') p.shields += 0.5;
      if (e.code === 'Digit0') Object.assign(p, { engines: 1, guns: 1, shields: 1 });
      const sum = p.engines + p.guns + p.shields;
      for (const k of ['engines', 'guns', 'shields'] as const) p[k] = (p[k] / sum) * 3;
      this.sys.send('engineer', { ...p, vent: e.code === 'KeyV' }, true);
    }
    if (seat === 'damageControl') {
      if (e.code === 'Space') {
        const first = this.sys.breaches.keys().next().value ?? null;
        if (this.panel.pressTiming() && first) this.sys.send('damageControl', { patch: first, countermeasure: false }, true);
      }
      if (e.code === 'KeyF') this.sys.send('damageControl', { patch: null, countermeasure: true }, true);
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    this.mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  };

  private onMouseDown = (e: MouseEvent) => {
    if (!this.seatView || e.button !== 0) return;
    const rc = new THREE.Raycaster();
    rc.setFromCamera(this.mouse, this.camera);
    const hit = rc.intersectObjects([...this.hotspots.values()])[0];
    if (hit) {
      const st = hit.object.userData.station as StationId;
      this.sys.claim(st).then(() => this.setSeatView(false)).catch((err: Error) => bus.emit('stations:callout', { text: err.message, level: 'warn' }));
    }
  };

  private tracer(from: THREE.Vector3, dir: THREE.Vector3, hit: boolean, auto: boolean): void {
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, from.clone().addScaledVector(dir, 300)]), new THREE.LineBasicMaterial({ color: hit ? '#fff36a' : auto ? '#6a7a8a' : '#4fd1ff' }));
    this.scene.add(l);
    this.fx.push({ o: l, t: 0.05 });
  }

  private flares(): void {
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.4, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffd23f' }));
      m.position.copy(this.ship.sim.pos).add(new THREE.Vector3().randomDirection().multiplyScalar(4));
      m.userData.vel = new THREE.Vector3().randomDirection().multiplyScalar(15);
      this.scene.add(m);
      this.fx.push({ o: m, t: 1.5 });
    }
  }

  update(dt: number): void {
    const f = this.game.input.consume();
    const seat = this.seatView ? null : this.sys.mySeat();
    if (seat === 'pilot') this.sys.send('pilot', shipInputFromFrame(f));
    if (seat === 'rearGunner' || seat === 'topGunner') {
      this.aim.yaw -= f.look.x * 0.003;
      this.aim.pitch = THREE.MathUtils.clamp(this.aim.pitch - f.look.y * 0.003, seat === 'topGunner' ? -0.2 : -0.8, 1.2);
      const ti: TurretInput = { yaw: this.aim.yaw, pitch: this.aim.pitch, fire: !!f.held.fire };
      this.sys.send(seat, ti);
    }
    if (seat === 'navigator') {
      // Scan the contact closest to screen center while holding fire.
      let best: string | null = null, bestD = 0.25;
      if (f.held.fire) for (const d of this.drones) {
        if (!d.alive()) continue;
        const p = d.pos.clone().project(this.camera);
        const dd = Math.hypot(p.x, p.y);
        if (p.z < 1 && dd < bestD) { best = d.id; bestD = dd; }
      }
      if (best !== this.scanTarget) { this.scanTarget = best; this.sys.send('navigator', { scan: best }, true); }
    }
    if (net.isAuthority) this.hostDrones(dt);
    this.sys.update(dt);
    net.update(dt);
  }

  private hostDrones(dt: number): void {
    const t = performance.now() / 1000;
    const ship = this.ship.sim;
    this.drones.forEach((d, i) => {
      if (d.kind === 'drone') {
        if (!d.alive()) { d.hp -= dt; if (d.hp < -6) { d.hp = 80; d.pos.copy(ship.pos).add(new THREE.Vector3().randomDirection().multiplyScalar(150)); } return; }
        const a = t * 0.3 + i;
        const target = ship.pos.clone().add(new THREE.Vector3(Math.cos(a) * 70, Math.sin(a * 1.3) * 25, Math.sin(a) * 70));
        d.pos.lerp(target, 1 - Math.exp(-0.6 * dt));
      } else if (d.alive()) {
        const to = ship.pos.clone().sub(d.pos);
        d.vel.lerp(to.normalize().multiplyScalar(45), 1 - Math.exp(-2 * dt));
        d.pos.addScaledVector(d.vel, dt);
        if (d.pos.distanceTo(ship.pos) < 5) { ship.damage(60, 'engine'); d.hp = 0; bus.emit('stations:callout', { text: 'Missile hit!', level: 'danger' }); }
      }
    });
    this.missileT -= dt;
    if (this.missileT <= 0) {
      this.missileT = 14;
      const m = this.drones.filter((d) => d.kind === 'missile')[this.missileSeq++ % 3]!;
      m.hp = 20;
      m.pos.copy(ship.pos).addScaledVector(ship.forward, -160).add(new THREE.Vector3(0, 10, 0));
      m.vel.set(0, 0, 0);
    }
  }

  frame(_a: number, dt: number): void {
    net.frame();
    this.ship.frame(0.3, false);
    for (const d of this.drones) d.frame();
    this.chase.update(this.ship.sim, dt);
    const seat = this.sys.mySeat();
    for (const [s, m] of this.hotspots) (m.material as THREE.MeshBasicMaterial).color.set(this.sys.seats[s] ? (this.sys.seats[s] === this.sys.me ? '#5ef08a' : '#ff8a5a') : '#4fd1ff');
    this.panel.frame(dt, seat, this.sys.isHopping());
    this.label.textContent = this.seatView
      ? `Pick a station: ${STATIONS.map((s) => `${STATION_LABEL[s]}${this.sys.seats[s] ? ' (taken)' : ''}`).join(' · ')}${this.sys.locked ? ' · SEATS LOCKED' : ''}`
      : this.sys.isHopping() ? 'Moving…' : '';
    this.fx = this.fx.filter((x) => {
      x.t -= dt;
      const v = x.o.userData.vel as THREE.Vector3 | undefined;
      if (v) x.o.position.addScaledVector(v, dt);
      if (x.t <= 0) x.o.removeFromParent();
      return x.t > 0;
    });
  }
}
