import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { addToonLighting, assets, bus, type Game, type GameScene } from '../core';
import { defs } from '../data';
import { enemies, playerTarget } from '../enemies';
import { AmbientSystem, AmbientFx } from '../ambient';
import { GoonFx } from '../goons/fx';
import { GOON } from '../goons/defs';
import { Colony, ColonyView, type PieceKind } from '../building';
import { NpcWorld, type NpcPlayer } from '../npcs';
import type { NativePeople } from '../factions';
import { ACTORS, SpaceActor, type ActorType } from '../space/actors';
import { buildGunModel } from '../loot/GunModel';
import { buildShipModel } from '../ship/model';
import { PlayerController, PlayerRig, ShoulderCamera, createWorld, initPhysics, toPlayerInput, defaultRigConfig, type PlayerAnim, type RAPIER } from '../player';
import { AREA_LIST, buildArea, fakeState, type Area, type AreaId, type Spot } from './areas';
import { buildCatalog, type Catalog } from './catalog';
import { makeLabel } from './labels';
import { SandboxPanel } from './panel';

type Mode = 'walk' | 'fly';

interface Mannequin { rig: PlayerRig; state: ReturnType<typeof fakeState> }
interface Preview { obj: THREE.Object3D; mixer: THREE.AnimationMixer | null; clips: THREE.AnimationClip[]; clip: number; action: THREE.AnimationAction | null }

/** Settings that survive area changes. */
export interface SandboxSettings {
  timeOfDay: number;
  cycle: boolean;
  weather: string;
  sun: boolean;
  shadows: boolean;
  exposure: number;
  bloom: boolean;
  outlines: boolean;
  labels: boolean;
  ai: boolean;
  seeMe: boolean;
  flySpeed: number;
}

/**
 * `?scene=sandbox` — free-roam visual test world. Walk (G toggles) or fly anywhere, teleport to
 * every planet biome, a dungeon, a colony, the ship in space, the boss arena and a gallery of
 * every model; spawn anything; switch time of day, weather, lighting, outlines and goon attacks.
 *
 * URL: `&area=thessa&spot=hub&seed=42&fly=1&t=0.5&weather=rain&ui=0&cam=x,y,z&look=x,y,z&outline=1&ai=1`.
 * `window.sandbox` exposes `ready`, `goto(area, spot)`, `setCam(pos, look)` etc. for headless screenshots.
 */
export class SandboxScene implements GameScene {
  readonly id = 'sandbox';
  private current = new THREE.Scene();
  readonly flyCam = new THREE.PerspectiveCamera(70, innerWidth / Math.max(1, innerHeight), 0.1, 5000);
  private shoulder = new ShoulderCamera();
  mode: Mode = 'fly';
  private world: RAPIER.World | null = null;
  area: Area | null = null;
  areaId: AreaId = 'gallery';
  private player: PlayerController | null = null;
  private rig = new PlayerRig();
  private yaw = 0;
  private pitch = -0.2;
  private ambient: AmbientSystem | null = null;
  private ambientFx: AmbientFx | null = null;
  private goonFx: GoonFx | null = null;
  private npcs: NpcWorld | null = null;
  private mannequins: Mannequin[] = [];
  private previews: Preview[] = [];
  private spawned: THREE.Object3D[] = [];
  private actors: SpaceActor[] = [];
  private offTarget: (() => void) | null = null;
  private offs: Array<() => void> = [];
  catalog!: Catalog;
  panel!: SandboxPanel;
  seed = 42;
  busy = false;
  private readyResolve: () => void = () => undefined;
  ready: Promise<void> = new Promise((r) => (this.readyResolve = r));
  settings: SandboxSettings = {
    timeOfDay: 0.5, cycle: false, weather: 'clear', sun: true, shadows: true, exposure: 1,
    bloom: true, outlines: false, labels: true, ai: false, seeMe: false, flySpeed: 14,
  };
  fps = 0;
  private fpsAcc = 0;
  private fpsN = 0;
  private loader = new GLTFLoader();

  constructor(private game: Game) {}

  get scene(): THREE.Scene {
    return this.current;
  }

  get camera(): THREE.Camera {
    return this.flyCam;
  }

  get areas() {
    return AREA_LIST;
  }

  get renderer() {
    return this.game.renderer;
  }

  async enter(): Promise<void> {
    await initPhysics();
    this.catalog = buildCatalog();
    const q = new URLSearchParams(location.search);
    this.seed = Number(q.get('seed') ?? 42);
    if (q.has('t')) this.settings.timeOfDay = Number(q.get('t'));
    if (q.has('weather')) this.settings.weather = q.get('weather')!;
    if (q.get('outline') === '1') this.settings.outlines = true;
    if (q.get('ai') === '1') this.settings.ai = true;
    if (q.get('labels') === '0') this.settings.labels = false;
    this.mode = q.get('fly') === '0' ? 'walk' : 'fly';
    this.panel = new SandboxPanel(this);
    if (q.get('ui') === '0') this.panel.setVisible(false);
    window.addEventListener('keydown', this.onKey);
    this.offs.push(bus.on('player:downed', () => setTimeout(() => { this.player?.setDowned(false); this.player?.health.revive(100); }, 800)));
    (window as unknown as { sandbox: SandboxScene }).sandbox = this;
    const area = (q.get('area') ?? 'gallery') as AreaId;
    await this.goto(AREA_LIST.some((a) => a.id === area) ? area : 'gallery', q.get('spot') ?? undefined);
    const cam = q.get('cam')?.split(',').map(Number);
    const look = q.get('look')?.split(',').map(Number);
    if (cam?.length === 3) this.setCam(new THREE.Vector3(...(cam as [number, number, number])), look?.length === 3 ? new THREE.Vector3(...(look as [number, number, number])) : undefined);
    this.readyResolve();
  }

  exit(): void {
    window.removeEventListener('keydown', this.onKey);
    this.offs.forEach((f) => f());
    this.offs = [];
    this.teardown();
    this.panel.dispose();
  }

  // ------------------------------------------------------------ areas

  private teardown(): void {
    this.offTarget?.();
    this.offTarget = null;
    this.clearSpawned();
    enemies.clear();
    this.area?.dispose();
    this.area = null;
    this.ambientFx?.dispose();
    this.ambientFx = null;
    this.ambient = null;
    this.goonFx?.dispose();
    this.goonFx = null;
    this.npcs?.dispose();
    this.npcs = null;
    this.rig.root.removeFromParent();
    this.world?.free();
    this.world = null;
    this.player = null;
  }

  /** Build an area and put the camera on one of its spots (or its spawn point). */
  async goto(id: AreaId, spotId?: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.panel.setStatus(`Building ${id}…`);
    try {
      this.teardown();
      this.current = new THREE.Scene();
      this.current.name = `sandbox:${id}`;
      const gravity = defs.tryGet('planet', `planet.${id}`)?.gravity ?? 9.81;
      this.world = createWorld(gravity);
      enemies.attach(this.current);
      this.areaId = id;
      this.area = await buildArea(id, { scene: this.current, world: this.world, seed: this.seed, catalog: this.catalog });
      let lights = 0;
      this.current.traverse((o) => { if ((o as THREE.Light).isLight) lights++; });
      if (!lights) addToonLighting(this.current);
      this.player = new PlayerController('local', this.world, this.area.spawn);
      this.area.bindPlayer?.(this.player);
      this.current.add(this.rig.root);
      if (!this.rig.character) void this.rig.load(defaultRigConfig());
      const area = this.area;
      this.npcs = new NpcWorld(this.current, { ground: (x, z) => area.heightAt(x, z) });
      this.goonFx = new GoonFx(this.flyCam);
      this.current.add(this.goonFx.root);
      this.ambient = new AmbientSystem({ planet: this.area.planet, speed: 0, startTime: this.settings.timeOfDay, eventEvery: [1e9, 1e9], save: false });
      this.ambientFx = new AmbientFx(this.current, this.flyCam, this.ambient);
      this.applyWeather(this.settings.weather);
      if (!this.area.walkable) this.mode = 'fly';
      const s = spotId ? this.area.spots.find((x) => x.id === spotId) : undefined;
      if (s) this.gotoSpot(s);
      else this.setCam(this.area.spawn.clone().add(new THREE.Vector3(0, 3, 6)), this.area.spawn.clone().add(new THREE.Vector3(0, 1.5, -4)));
      this.setSeeMe(this.settings.seeMe);
      this.applyRender();
      this.game.renderer.setScene(this.current, this.flyCam);
      this.panel.onArea(this.area);
      this.panel.setStatus(`${id} ready`);
    } catch (err) {
      console.error('[sandbox] area failed', id, err);
      this.panel.setStatus(`${id} failed: ${String(err)}`);
    } finally {
      this.busy = false;
    }
  }

  gotoSpot(s: Spot): void {
    this.setCam(s.pos, s.look);
    if (this.mode === 'walk' && this.player && this.area) {
      const y = this.area.heightAt(s.pos.x, s.pos.z);
      this.player.teleport(new THREE.Vector3(s.pos.x, (y > -1e8 ? y : s.pos.y) + 0.5, s.pos.z));
    }
  }

  setCam(pos: THREE.Vector3, look?: THREE.Vector3): void {
    this.flyCam.position.copy(pos);
    if (look) {
      const d = look.clone().sub(pos);
      this.yaw = Math.atan2(-d.x, -d.z);
      this.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    }
    this.flyCam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    this.flyCam.updateMatrixWorld();
  }

  setMode(m: Mode): void {
    if (m === 'walk' && !this.area?.walkable) return;
    if (m === 'walk' && this.player && this.area) {
      const p = this.flyCam.position;
      const y = this.area.heightAt(p.x, p.z);
      this.player.teleport(new THREE.Vector3(p.x, y + 0.5, p.z));
    }
    this.mode = m;
    this.panel.refresh();
  }

  // ------------------------------------------------------------ toggles

  applyWeather(kind: string): void {
    this.settings.weather = kind;
    const a = this.ambient;
    if (!a) return;
    const w = a.profile.weather.find((x) => x.kind === kind) ?? a.profile.weather[0];
    if (w) a.setWeather(w);
    a.zones = [];
  }

  weatherKinds(): string[] {
    return this.ambient?.profile.weather.map((w) => w.kind) ?? ['clear'];
  }

  applyRender(): void {
    const s = this.settings;
    const r = this.game.renderer;
    r.webgl.shadowMap.enabled = s.shadows;
    r.webgl.toneMappingExposure = s.exposure;
    if (r.bloomPass) r.bloomPass.enabled = s.bloom;
    if (this.area?.sun) this.area.sun.visible = s.sun;
    this.current.traverse((o) => {
      if ((o as THREE.Sprite).isSprite && o.userData.sandboxLabel) o.visible = s.labels;
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true;
    });
    this.refreshOutlines();
  }

  private refreshOutlines(): void {
    if (!this.settings.outlines) {
      this.game.renderer.setOutlined([]);
      return;
    }
    const sel: THREE.Object3D[] = [];
    this.current.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.name !== 'sky' && !(m.geometry instanceof THREE.PlaneGeometry) && !(m.geometry instanceof THREE.SphereGeometry && m.geometry.parameters.radius >= 400)) sel.push(m);
    });
    this.game.renderer.setOutlined(sel);
  }

  setSeeMe(on: boolean): void {
    this.settings.seeMe = on;
    this.offTarget?.();
    this.offTarget = on && this.player ? enemies.registerTarget(playerTarget(this.player)) : null;
  }

  /** Goon attack: warning, camera shake and a wave of every goon type around you. */
  goonAttack(): void {
    const c = this.focus();
    bus.emit('goons:warning', { at: { x: c.x, y: c.y, z: c.z }, seconds: 3, big: true, trigger: 'random' as never });
    bus.emit('goons:cameraShake', { intensity: 0.6, seconds: 1.2 });
    setTimeout(() => {
      const wave = [GOON.goonling, GOON.goonling, GOON.goonling, GOON.goonling, GOON.spitter, GOON.spitter, GOON.brute, GOON.popper, GOON.popper];
      wave.forEach((id, i) => {
        const a = (i / wave.length) * Math.PI * 2;
        this.spawnEnemyAt(id, c.clone().add(new THREE.Vector3(Math.cos(a) * 12, 0, Math.sin(a) * 12)));
      });
    }, 3000);
  }

  // ------------------------------------------------------------ spawning

  /** Ground point ~8 m in front of the camera. */
  focus(dist = 8): THREE.Vector3 {
    const f = new THREE.Vector3();
    this.flyCam.getWorldDirection(f);
    f.y = 0;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const p = this.flyCam.position.clone().addScaledVector(f, dist);
    const h = this.area?.heightAt(p.x, p.z) ?? 0;
    p.y = h > -1e8 ? h : this.flyCam.position.y - 2;
    return p;
  }

  private spawnEnemyAt(id: string, p: THREE.Vector3): void {
    try {
      enemies.spawn(id, p, { patrolRadius: this.settings.ai ? 10 : 0, noScaling: true });
    } catch (err) {
      this.panel.setStatus(`Can't spawn ${id}: ${String(err)}`);
    }
  }

  spawnEnemy(id: string): void {
    this.spawnEnemyAt(id, this.focus());
  }

  private keep(o: THREE.Object3D, label?: string): void {
    this.current.add(o);
    this.spawned.push(o);
    if (label) {
      const l = makeLabel(label, { size: 0.3 });
      const box = new THREE.Box3().setFromObject(o);
      l.position.set(o.position.x, (isFinite(box.max.y) ? box.max.y : o.position.y) + 0.5, o.position.z);
      l.visible = this.settings.labels;
      this.current.add(l);
      this.spawned.push(l);
    }
  }

  spawnGun(id: string): void {
    const p = this.focus(4);
    const g = buildGunModel({ uid: `sandbox.${id}.${Date.now()}`, gun: id, parts: {} });
    g.position.set(p.x, p.y + 1.2, p.z);
    g.userData.spin = true;
    this.keep(g, defs.get('gun', id).name);
  }

  spawnShip(id: ActorType | 'crew'): void {
    const p = this.focus(id === 'crew' ? 14 : Math.max(10, ACTORS[id as ActorType]?.size ?? 10) * 1.5);
    if (id === 'crew') {
      const s = buildShipModel();
      s.root.position.set(p.x, p.y + 2.5, p.z);
      this.keep(s.root, 'Crew ship');
      return;
    }
    const a = new SpaceActor(`sandbox.${id}.${Date.now()}`, id, this.current);
    a.object.position.set(p.x, p.y + ACTORS[id].size / 2 + 0.5, p.z);
    this.actors.push(a);
  }

  spawnBuilding(kind: PieceKind): void {
    const p = this.focus(12);
    const c = new Colony(`sandbox.piece.${Date.now()}`, 'planet.thessa', 'piece');
    c.deposit({ 'mat.alloy': 999, 'mat.fiber': 999, 'mat.crystal': 999 });
    if (kind !== 'core') {
      const core = c.core();
      if (core) c.remove(core.id);
      c.place(kind, [7, 7], 0);
    }
    const v = new ColonyView(c);
    v.ground.visible = false;
    v.root.children.forEach((ch) => { if ((ch as THREE.GridHelper).isLine) ch.visible = false; });
    const centre = v.cellToWorld([7, 7]);
    v.root.position.set(p.x - centre.x, p.y, p.z - centre.z);
    v.sync();
    this.keep(v.root);
  }

  spawnCharacter(id: string, anim: PlayerAnim): void {
    const p = this.focus(4);
    const rig = new PlayerRig();
    void rig.load(defaultRigConfig(id));
    this.current.add(rig.root);
    this.spawned.push(rig.root);
    this.mannequins.push({ rig, state: fakeState(`sandbox.m${this.mannequins.length}`, [p.x, p.y + 0.9, p.z], this.yaw + Math.PI, anim) });
  }

  setMannequinAnim(anim: PlayerAnim): void {
    for (const m of this.mannequins) m.state.anim = anim;
  }

  spawnVillage(people: NativePeople | 'authority'): void {
    const p = this.focus(30);
    this.npcs?.addVillage({ id: `sandbox.village.${Date.now()}`, people: people === 'authority' ? 'veyari' : people, name: `Sandbox ${people}`, origin: [p.x, p.z], seed: Math.floor(Math.random() * 1e6), authorityTrader: people === 'authority' });
  }

  /** Raw model from the manifest at its own scale, with its clips (animation preview). */
  async previewModel(id: string): Promise<Preview | null> {
    const p = this.focus(5);
    try {
      const g = await this.loader.loadAsync(assets.url(id));
      const obj = cloneSkinned(g.scene);
      obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true; });
      obj.position.copy(p);
      obj.rotation.y = this.yaw;
      const mixer = g.animations.length ? new THREE.AnimationMixer(obj) : null;
      const pv: Preview = { obj, mixer, clips: g.animations, clip: -1, action: null };
      const box = new THREE.Box3().setFromObject(obj);
      this.keep(obj, `${id.split('.').slice(1).join('.')} · ${(box.max.y - box.min.y).toFixed(2)} m`);
      this.previews.push(pv);
      this.nextClip(pv);
      return pv;
    } catch (err) {
      this.panel.setStatus(`Can't load ${id}: ${String(err)}`);
      return null;
    }
  }

  nextClip(pv = this.previews[this.previews.length - 1]): string {
    if (!pv?.mixer || !pv.clips.length) return 'no clips';
    pv.clip = (pv.clip + 1) % pv.clips.length;
    pv.action?.fadeOut(0.2);
    pv.action = pv.mixer.clipAction(pv.clips[pv.clip]!).reset().fadeIn(0.2).play();
    return `${pv.clip + 1}/${pv.clips.length} ${pv.clips[pv.clip]!.name}`;
  }

  clearSpawned(): void {
    for (const o of this.spawned) o.removeFromParent();
    for (const m of this.mannequins) m.rig.dispose();
    for (const a of this.actors) a.dispose();
    for (const pv of this.previews) pv.mixer?.stopAllAction();
    this.spawned = [];
    this.mannequins = [];
    this.previews = [];
    this.actors = [];
  }

  clearEnemies(): void {
    enemies.clear();
  }

  // ------------------------------------------------------------ loop

  private onKey = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.code === 'Tab') {
      e.preventDefault();
      this.panel.toggle();
      if (this.panel.visible) this.game.input.unlock();
    }
    if (e.code === 'KeyG') this.setMode(this.mode === 'fly' ? 'walk' : 'fly');
    if (e.code === 'BracketRight') this.settings.flySpeed = Math.min(400, this.settings.flySpeed * 1.6);
    if (e.code === 'BracketLeft') this.settings.flySpeed = Math.max(2, this.settings.flySpeed / 1.6);
    if (e.code === 'KeyN' && this.area) {
      const i = Math.floor(Math.random() * this.area.spots.length);
      this.gotoSpot(this.area.spots[i]!);
    }
    if (e.code === 'KeyV') this.shoulder.swapShoulder();
  };

  update(dt: number): void {
    if (this.busy || !this.world || !this.player || !this.area) return;
    const f = this.game.input.consume();
    this.yaw -= f.look.x * 0.0022;
    this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0022, -1.45, 1.45);
    if (this.mode === 'fly') {
      const sp = this.settings.flySpeed * (f.held.sprint ? 4 : 1) * dt;
      const fwd = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      this.flyCam.position.addScaledVector(fwd, f.move.y * sp).addScaledVector(right, f.move.x * sp);
      if (f.held.jump) this.flyCam.position.y += sp;
      if (f.held.crouch) this.flyCam.position.y -= sp;
    } else {
      this.player.applyInput(toPlayerInput(f, this.yaw, this.pitch));
      this.player.step(dt);
    }
    const focus = this.mode === 'walk' ? this.player.position : this.flyCam.position;
    this.area.update?.(dt, focus);
    this.npcs?.update(dt, this.npcPlayers(focus));
    if (this.settings.ai) enemies.update(dt);
    this.world.step();
    if (this.settings.cycle && this.ambient) this.ambient.t = (this.ambient.t + dt / 120) % 1;
  }

  private npcPlayers(p: THREE.Vector3): NpcPlayer[] {
    return [{ id: 'local', x: p.x, y: p.y, z: p.z }];
  }

  frame(alpha: number, dt: number): void {
    if (this.busy || !this.player || !this.area) return;
    const walking = this.mode === 'walk';
    this.rig.root.visible = walking;
    if (walking) {
      this.rig.sync(this.player.state, this.player.currentHeight(), dt);
      this.shoulder.camera.aspect = this.flyCam.aspect;
      this.shoulder.update(this.player, dt);
      this.shoulder.camera.updateMatrixWorld();
      this.flyCam.position.setFromMatrixPosition(this.shoulder.camera.matrixWorld);
      this.flyCam.quaternion.setFromRotationMatrix(this.shoulder.camera.matrixWorld);
      this.flyCam.fov = this.shoulder.camera.fov;
      this.flyCam.updateProjectionMatrix();
    } else {
      this.flyCam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      if (this.flyCam.fov !== 70) { this.flyCam.fov = 70; this.flyCam.updateProjectionMatrix(); }
    }
    const focus = walking ? this.player.position : this.flyCam.position;
    const sun = this.area.sun;
    if (sun && this.area.walkable) {
      sun.position.copy(focus).add(new THREE.Vector3(60, 100, 40));
      sun.target.position.copy(focus);
      sun.target.updateMatrixWorld();
    }
    this.area.frame?.(dt, focus);
    this.npcs?.frame(dt, 'local', this.npcPlayers(focus));
    enemies.frame(alpha, dt);
    if (this.ambient && !this.settings.cycle) this.ambient.t = this.settings.timeOfDay;
    this.ambientFx?.frame(dt);
    if (this.area.sun && !this.settings.sun) this.area.sun.intensity = 0;
    this.goonFx?.frame(dt);
    for (const m of this.mannequins) m.rig.sync(m.state, 1.8, dt);
    for (const pv of this.previews) pv.mixer?.update(dt);
    for (const a of this.actors) a.frame(dt, false, focus);
    for (const o of this.spawned) if (o.userData.spin) o.rotation.y += dt * 0.8;
    this.fpsAcc += dt;
    this.fpsN++;
    if (this.fpsAcc > 0.5) {
      this.fps = this.fpsN / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsN = 0;
      this.panel.refreshStats();
    }
  }

  stats(): string {
    const info = this.game.renderer.webgl.info;
    const p = this.flyCam.position;
    const a = this.ambient;
    return [
      `${this.areaId} · ${this.mode} · ${this.fps.toFixed(0)} fps · ${info.render.calls} calls · ${(info.render.triangles / 1000).toFixed(0)}k tris`,
      `cam ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)} · enemies ${enemies.all().length}`,
      a ? `${a.clock()} ${a.isNight ? 'night' : 'day'} · ${a.weather.label}` : '',
    ].join('\n');
  }
}
