import * as THREE from 'three';
import { addToonLighting, bus, toonMaterial, type Game, type GameScene, type SceneFactory } from '../core';
import { net } from '../net';
import { ShipEntity, ChaseCamera, CREW_SHIP_ID, shipInputFromFrame, buildStarfield } from '../ship';
import { StationSystem, StationPanel, STATIONS, STATION_LABEL } from '../ship/stations';
import { LandingSequence } from './LandingSequence';
import { LandingPanel } from './LandingPanel';
import { INSTALL_RANGE } from './RecoveryMission';

const WALK_SPEED = 7;

/**
 * `?scene=landing` (or from the lobby): the crew ship hovers over a landing pad.
 * G = land, T = take off (pilot or host), N = next free seat, B = get out / back in when landed,
 * E = pick up or install a part (crash recovery), U = hard autopilot (host, to test crashes solo),
 * H = hover over the pad again (host, test).
 */
export class LandingScene implements GameScene {
  readonly id = 'landing';
  readonly scene = new THREE.Scene();
  private chase = new ChaseCamera();
  private footCam = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 3000);
  private ship: ShipEntity;
  private sys: StationSystem;
  private seq: LandingSequence;
  private panel!: LandingPanel;
  private stationPanel!: StationPanel;
  private onFoot = false;
  private walker: THREE.Mesh;
  private yaw = 0;
  private partMeshes = new Map<string, THREE.Mesh>();
  private camp = new THREE.Group();
  private label = document.createElement('div');
  private offs: Array<() => void> = [];
  private pingT = 0;

  constructor(private game: Game) {
    this.scene.background = new THREE.Color('#7fb0d8');
    this.scene.fog = new THREE.Fog('#7fb0d8', 120, 700);
    this.scene.add(buildStarfield());
    addToonLighting(this.scene, '#fff1d0');
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), toonMaterial('#5d8a4e'));
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(9, 10, 0.6, 24), toonMaterial('#8a8f99'));
    pad.position.y = 0.3;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(7, 0.25, 6, 32), new THREE.MeshBasicMaterial({ color: '#5ef08a' }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.65;
    this.scene.add(pad, ring);
    for (let i = 0; i < 40; i++) {
      const a = i * 2.4, r = 30 + ((i * 53) % 260);
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1 + (i % 4)), toonMaterial('#6b6255'));
      rock.position.set(Math.cos(a) * r, 0.5, Math.sin(a) * r);
      this.scene.add(rock);
    }
    this.camp.visible = false;
    for (let i = 0; i < 5; i++) {
      const tent = new THREE.Mesh(new THREE.ConeGeometry(2.2, 3.5, 6), toonMaterial('#c98a5a'));
      tent.position.set(Math.cos(i * 1.26) * 6, 1.75, Math.sin(i * 1.26) * 6);
      this.camp.add(tent);
    }
    this.scene.add(this.camp);
    this.walker = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1, 4, 8), toonMaterial('#f2f2f2'));
    this.walker.visible = false;
    this.scene.add(this.walker);
    this.ship = new ShipEntity(CREW_SHIP_ID, this.scene);
    this.sys = new StationSystem(this.ship);
    this.seq = new LandingSequence(this.ship, this.sys, { pad: new THREE.Vector3(0, 0, 0) });
  }

  get camera(): THREE.Camera {
    return this.onFoot ? this.footCam : this.chase.camera;
  }

  enter(): void {
    this.ship.owner = undefined;
    net.entities.register(this.ship);
    this.seq.hover();
    this.panel = new LandingPanel(this.seq).mount();
    this.stationPanel = new StationPanel(this.sys).mount();
    Object.assign(this.label.style, { position: 'fixed', left: '50%', bottom: '18px', transform: 'translateX(-50%)', font: '600 13px system-ui', color: '#e6f1ff', textShadow: '0 1px 3px #000', pointerEvents: 'none' });
    document.getElementById('ui')?.appendChild(this.label);
    window.addEventListener('keydown', this.onKey);
    this.offs.push(
      bus.on('net:peerLeft', ({ id }) => { this.sys.release(id); this.seq.recovery.drop(id); }),
      bus.on('landing:start', () => this.setFoot(false)),
      bus.on('landing:recovery', (v) => this.syncParts(v.parts, v.camp)),
    );
    if (!net.isOnline) void this.sys.claim('pilot');
  }

  exit(): void {
    this.offs.forEach((f) => f());
    window.removeEventListener('keydown', this.onKey);
    this.panel.dispose();
    this.stationPanel.dispose();
    this.label.remove();
    this.seq.dispose();
    this.sys.dispose();
  }

  private toast(text: string, kind: 'info' | 'warn' | 'bad' | 'good' = 'warn'): void {
    bus.emit('ui:toast', { text, kind });
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (this.seq.local) return; // minigame keys belong to the panel
    if (e.code === 'KeyG') this.seq.request('landing').catch((err: Error) => this.toast(err.message));
    if (e.code === 'KeyT') {
      this.setFoot(false);
      this.seq.request('takeoff').catch((err: Error) => this.toast(err.message));
    }
    if (e.code === 'KeyN') {
      const cur = this.sys.mySeat();
      const start = cur ? STATIONS.indexOf(cur) : -1;
      for (let k = 1; k <= STATIONS.length; k++) {
        const s = STATIONS[(start + k) % STATIONS.length]!;
        if (this.sys.seats[s] === null) {
          this.sys.claim(s).then(() => this.toast(`Moving to ${STATION_LABEL[s]}`, 'info')).catch((err: Error) => this.toast(err.message));
          break;
        }
      }
    }
    if (e.code === 'KeyB') {
      if (!this.seq.landed || this.seq.active) this.toast('You can only get out on the ground');
      else this.setFoot(!this.onFoot);
    }
    if (e.code === 'KeyE' && this.onFoot) this.interact();
    if (e.code === 'KeyU' && net.isAuthority) {
      this.seq.autoScale = this.seq.autoScale === 1 ? 0.4 : 1;
      this.toast(this.seq.autoScale === 1 ? 'Autopilot: normal' : 'Autopilot: hard (test crashes)', 'info');
    }
    if (e.code === 'KeyH' && net.isAuthority && !this.seq.recovery.active) this.seq.hover();
  };

  private setFoot(on: boolean): void {
    if (on === this.onFoot) return;
    this.onFoot = on;
    this.walker.visible = on;
    if (on) {
      const side = new THREE.Vector3(1, 0, 0).applyQuaternion(this.ship.sim.quat).setY(0).normalize();
      this.walker.position.copy(this.ship.sim.pos).addScaledVector(side, 7).setY(1);
      this.yaw = 0;
    } else {
      const carried = this.seq.recovery.carriedBy(this.sys.me);
      if (carried) this.seq.recovery.install(this.walker.position).catch(() => undefined);
    }
  }

  private interact(): void {
    const rec = this.seq.recovery;
    const pos = this.walker.position;
    if (rec.carriedBy(this.sys.me)) {
      rec.install(pos).then((r) => this.toast(`Installed ${(r as { name: string }).name}`, 'good')).catch((err: Error) => this.toast(err.message));
      return;
    }
    const p = rec.nearest(pos);
    if (p) rec.pickup(p.id, pos).then((r) => this.toast(`Picked up ${(r as { name: string }).name}`, 'info')).catch((err: Error) => this.toast(err.message));
  }

  private syncParts(parts: Array<{ id: string; state: string; pos: [number, number, number] }>, camp: [number, number, number] | null): void {
    for (const p of parts) {
      let m = this.partMeshes.get(p.id);
      if (!m) {
        m = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.8, 1.2), toonMaterial('#ff9a3a', { emissive: '#5a2a00' }));
        this.scene.add(m);
        this.partMeshes.set(p.id, m);
      }
      m.position.set(p.pos[0], 0.6, p.pos[2]);
      m.visible = p.state === 'ground' || p.state === 'camp';
    }
    this.camp.visible = !!camp && this.seq.recovery.active;
    if (camp) this.camp.position.set(camp[0], 0, camp[2]);
  }

  update(dt: number): void {
    const f = this.game.input.consume();
    const seat = this.sys.mySeat();
    if (!this.onFoot && seat === 'pilot' && !this.seq.active && !this.seq.landed) this.sys.send('pilot', shipInputFromFrame(f));
    if (this.onFoot) {
      this.yaw -= f.look.x * 0.003;
      const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      this.walker.position.addScaledVector(fwd, f.move.y * WALK_SPEED * dt).addScaledVector(right, f.move.x * WALK_SPEED * dt);
    }
    this.sys.update(dt);
    this.seq.update(dt, this.panel.takeInput());
    net.update(dt);
  }

  frame(_a: number, dt: number): void {
    net.frame();
    this.ship.frame(0.2, false);
    this.chase.update(this.ship.sim, dt);
    if (this.onFoot) {
      const back = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(6);
      this.footCam.position.copy(this.walker.position).add(back).add(new THREE.Vector3(0, 3, 0));
      this.footCam.lookAt(this.walker.position.clone().add(new THREE.Vector3(0, 1.2, 0)));
      this.footCam.aspect = innerWidth / innerHeight;
      this.footCam.updateProjectionMatrix();
    }
    const rec = this.seq.recovery;
    const carried = rec.carriedBy(this.sys.me);
    if (carried) {
      const m = this.partMeshes.get(carried.id);
      if (m) { m.visible = true; m.position.copy(this.walker.position).add(new THREE.Vector3(0, 1.6, 0)); }
    }
    this.pingT -= dt;
    if (rec.active && this.pingT <= 0) {
      this.pingT = 2;
      for (const p of rec.state.parts) if (p.state === 'ground' || p.state === 'camp') bus.emit('ui:ping', { id: `part:${p.id}`, point: [p.pos[0], 1, p.pos[2]], label: p.name, color: '#ff9a3a', ttl: 2.2 });
    }
    if (this.onFoot && rec.active) {
      const near = rec.nearest(this.walker.position);
      const atShip = this.walker.position.distanceTo(this.ship.sim.pos) <= INSTALL_RANGE;
      bus.emit('ui:prompt', carried && atShip ? { key: 'E', text: `Install ${carried.name}` } : !carried && near ? { key: 'E', text: `Pick up ${near.name}` } : null);
    }
    this.stationPanel.frame(dt, this.onFoot ? null : this.sys.mySeat(), this.sys.isHopping());
    this.panel.frame(dt);
    const seat = this.sys.mySeat();
    this.label.textContent = this.seq.active ? '' : [
      seat ? `Seat: ${STATION_LABEL[seat]}` : 'No seat',
      this.seq.landed ? (this.onFoot ? 'B board · E pick up / install' : 'T take off · B get out') : 'G land',
      'N next seat',
      net.isAuthority ? `U autopilot ${this.seq.autoScale === 1 ? 'normal' : 'hard'}` : '',
    ].filter(Boolean).join(' · ');
  }
}

const factory: SceneFactory = (game) => new LandingScene(game);
export default factory;
