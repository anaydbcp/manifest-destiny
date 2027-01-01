import * as THREE from 'three';
import type { SceneFactory } from '../core/sceneRegistry';
import type { GameScene } from '../core/SceneManager';
import type { Game } from '../core/Game';
import { addToonLighting, toonMaterial } from '../core/Renderer';
import { makeSkyPlaceholder, mulberry32 } from '../core/TestScene';
import { HealthComponent } from '../core/Health';
import { bus } from '../core/EventBus';
import { enemies } from './index';
import { EnemyManager } from './EnemyManager';
import type { EnemyTarget } from './types';
import { EnemyNetArena } from './netScene';
import { BossArenaScene } from './bosses/scene';

/** Stand-in player for the arena until the W2 player controller and W3 combat cards merge. */
interface ArenaPlayer extends EnemyTarget {
  mesh: THREE.Mesh;
  downed: boolean;
  downedFor: number;
  cd: number;
}

/**
 * `?scene=enemies` — test arena. You (P1) and a bot teammate (P2) fight every enemy family.
 * The host runs the AI; a second "client" EnemyManager is fed JSON snapshots at 20 Hz, the way
 * src/net/ will, and the overlay shows how far the client view drifts from the host.
 *
 * Keys: 1 Veyari riders + tamed beasts · 2 pirate gunners · 3 grazers · 4 stalker · 5 all
 *       [ / ] player count (HP and squad size scaling) · V show the client's view · K clear
 *       WASD move · mouse look · left click shoot (click the canvas to lock the pointer)
 */
class EnemyArena implements GameScene {
  readonly id = 'enemies';
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
  private mirror = new EnemyManager({ emitEvents: false });
  private players: ArenaPlayer[] = [];
  private yaw = Math.PI;
  private pitch = -0.25;
  private overlay: HTMLDivElement | null = null;
  private offs: Array<() => void> = [];
  private tracers: { line: THREE.Line; life: number }[] = [];
  private tick = 0;
  private drift = 0;
  private showClient = false;
  private log: string[] = [];
  private botAngle = 0;

  constructor(private game: Game) {
    this.scene.add(makeSkyPlaceholder('#12254a', '#d9a066'));
    this.scene.fog = new THREE.Fog('#7a6a82', 60, 260);
    addToonLighting(this.scene);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), toonMaterial('#5b8a4f'));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const rocks = new THREE.Group();
    const rng = mulberry32(21);
    for (let i = 0; i < 26; i++) {
      const s = 1.2 + rng() * 2.5;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), toonMaterial(rng() > 0.5 ? '#8b7d6b' : '#6e6a80'));
      const a = rng() * Math.PI * 2;
      const r = 10 + rng() * 45;
      rock.position.set(Math.sin(a) * r, s * 0.5, Math.cos(a) * r);
      rock.castShadow = rock.receiveShadow = true;
      rocks.add(rock);
    }
    this.scene.add(rocks);
    enemies.nav.obstacles = [rocks];
    enemies.nav.ground = [];

    this.players.push(this.makePlayer('p1', '#4fd1ff', new THREE.Vector3(0, 0, 0)));
    this.players.push(this.makePlayer('p2', '#ffd14f', new THREE.Vector3(3, 0, 1)));
    this.mirror.setAuthority(false);
    this.mirror.root.visible = false;
  }

  private makePlayer(id: string, color: string, pos: THREE.Vector3): ArenaPlayer {
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1, 3, 8), toonMaterial(color));
    mesh.position.copy(pos).setY(0.9);
    mesh.castShadow = true;
    this.scene.add(mesh);
    const p: ArenaPlayer = {
      id,
      kind: 'player',
      position: pos.clone(),
      health: new HealthComponent(id, 100),
      radius: 0.4,
      mesh,
      downed: false,
      downedFor: 0,
      cd: 0,
      isDowned: () => p.downed,
    };
    p.health.events.on('died', () => {
      p.downed = true;
      p.downedFor = 0;
      this.note(`${id} is downed`);
    });
    return p;
  }

  enter(): void {
    enemies.clear();
    enemies.setAuthority(true);
    enemies.attach(this.scene);
    this.scene.add(this.mirror.root);
    enemies.setPlayerCount(2);
    for (const p of this.players) {
      this.offs.push(enemies.registerTarget(p));
      this.mirror.registerTarget(p);
      p.health.revive(100);
      p.downed = false;
    }
    this.spawnAll();

    this.offs.push(bus.on('enemies:attack', (a) => {
      if (a.kind === 'ranged') this.tracer(a.from, a.to, a.hit ? '#ff6a3a' : '#ffd9a0');
    }));
    this.offs.push(bus.on('enemies:enemyKilled', (k) => this.note(`killed ${k.defId} (loot: ${k.lootTable ?? 'none'})`)));
    const onKey = (e: KeyboardEvent) => this.onKey(e);
    window.addEventListener('keydown', onKey);
    this.offs.push(() => window.removeEventListener('keydown', onKey));

    this.overlay = document.createElement('div');
    Object.assign(this.overlay.style, {
      position: 'fixed', left: '12px', top: '12px', padding: '10px 12px', background: 'rgba(10,12,20,0.7)',
      color: '#e8ecf4', font: '12px/1.45 ui-monospace, monospace', whiteSpace: 'pre', pointerEvents: 'none', zIndex: '10',
    });
    document.body.appendChild(this.overlay);
  }

  exit(): void {
    for (const off of this.offs) off();
    this.offs = [];
    enemies.clear();
    this.mirror.clear();
    enemies.root.removeFromParent();
    this.overlay?.remove();
    this.overlay = null;
  }

  private spawnAll(): void {
    this.spawn('1');
    this.spawn('2');
    this.spawn('3');
    this.spawn('4');
  }

  private spawn(key: string): void {
    const around = (deg: number, r: number) => {
      const a = this.yaw + Math.PI + (deg * Math.PI) / 180;
      return new THREE.Vector3(this.players[0].position.x + Math.sin(a) * r, 0, this.players[0].position.z + Math.cos(a) * r);
    };
    if (key === '1') enemies.spawnGroup(['veyari_beast_rider', 'veyari_tamed_beast', 'veyari_tamed_beast'], around(-50, 38), 3);
    if (key === '2') enemies.spawnGroup('pirate_gunner', around(10, 45), 3);
    if (key === '3') enemies.spawnGroup('wildlife_grazer', around(60, 18), 4, { patrolRadius: 10 });
    if (key === '4') enemies.spawnGroup('wildlife_stalker', around(120, 30), 1);
    if (key === '5') this.spawnAll();
  }

  private onKey(e: KeyboardEvent): void {
    if ('12345'.includes(e.key) && e.key.length === 1) this.spawn(e.key);
    if (e.key === '[') enemies.setPlayerCount(enemies.playerCount - 1);
    if (e.key === ']') enemies.setPlayerCount(enemies.playerCount + 1);
    if (e.key === 'k' || e.key === 'K') enemies.clear();
    if (e.key === 'v' || e.key === 'V') {
      this.showClient = !this.showClient;
      enemies.root.visible = !this.showClient;
      this.mirror.root.visible = this.showClient;
    }
  }

  private note(s: string): void {
    this.log.unshift(s);
    this.log.length = Math.min(this.log.length, 6);
  }

  private tracer(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, color: string): void {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(from.x, from.y, from.z), new THREE.Vector3(to.x, to.y, to.z)]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true }));
    this.scene.add(line);
    this.tracers.push({ line, life: 0.12 });
  }

  update(dt: number): void {
    this.tick++;
    const f = this.game.input.consume();
    this.yaw -= f.look.x * 0.0025;
    this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0025, -1.2, 0.5);
    const [p1, p2] = this.players;

    for (const p of this.players) {
      if (p.downed) {
        p.downedFor += dt;
        if (p.downedFor > 8) {
          p.downed = false;
          p.health.revive(100);
          this.note(`${p.id} revived`);
        }
      }
      p.cd -= dt;
    }

    // P1: you.
    if (!p1.downed) {
      const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const speed = (f.held.sprint ? 9 : 5.5) * dt;
      p1.position.addScaledVector(fwd, f.move.y * speed).addScaledVector(right, f.move.x * speed);
      if (f.held.fire && p1.cd <= 0) {
        p1.cd = 0.18;
        this.shootFromCamera();
      }
    }

    // P2: a bot teammate standing in for the second networked player.
    if (!p2.downed) {
      this.botAngle += dt * 0.4;
      const goal = new THREE.Vector3(p1.position.x + Math.sin(this.botAngle) * 4, 0, p1.position.z + Math.cos(this.botAngle) * 4);
      p2.position.lerp(goal, Math.min(1, dt * 2));
      if (p2.cd <= 0) {
        p2.cd = 0.5;
        let best: { id: string; pos: THREE.Vector3 } | null = null;
        let bd = 22;
        for (const e of enemies.all()) {
          if (e.isDead || e.tuning.behavior === 'passive') continue;
          const d = e.position.distanceTo(p2.position);
          if (d < bd) { bd = d; best = { id: e.id, pos: e.position }; }
        }
        if (best) {
          enemies.damage(best.id, 8, 'p2');
          this.tracer({ x: p2.position.x, y: 1.3, z: p2.position.z }, { x: best.pos.x, y: 1, z: best.pos.z }, '#fff3a0');
        }
      }
    }

    enemies.update(dt);
    this.mirror.update(dt);

    // 20 Hz snapshots through JSON, like the network will carry them.
    if (this.tick % 3 === 0) this.mirror.setState(JSON.parse(JSON.stringify(enemies.getState())));
  }

  private shootFromCamera(): void {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    ray.far = 80;
    const hits = ray.intersectObjects([...enemies.hitboxes(), ...enemies.nav.obstacles], true);
    const hit = hits[0];
    const from = { x: this.players[0].position.x, y: 1.3, z: this.players[0].position.z };
    const end = hit ? hit.point : ray.ray.at(80, new THREE.Vector3());
    this.tracer(from, end, '#a0f0ff');
    const target = hit ? enemies.findByObject(hit.object) : undefined;
    if (target) enemies.damage(target.id, 20, 'p1');
  }

  frame(alpha: number, dt: number): void {
    enemies.frame(alpha, dt);
    this.mirror.frame(alpha, dt);
    for (const p of this.players) {
      p.mesh.position.set(p.position.x, p.downed ? 0.4 : 0.9, p.position.z);
      p.mesh.rotation.z = p.downed ? Math.PI / 2 : 0;
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      (t.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, t.life / 0.12);
      if (t.life <= 0) {
        t.line.removeFromParent();
        t.line.geometry.dispose();
        this.tracers.splice(i, 1);
      }
    }

    // Third-person camera behind P1.
    const p1 = this.players[0].position;
    const back = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    this.camera.position.set(p1.x, 1.8, p1.z).addScaledVector(back, 6).add(new THREE.Vector3(Math.cos(this.yaw) * 0.8, 0.6, -Math.sin(this.yaw) * 0.8));
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');

    if (this.tick % 10 === 0) {
      let drift = 0;
      for (const e of enemies.all()) {
        const c = this.mirror.get(e.id);
        if (c && !e.isDead) drift = Math.max(drift, c.position.distanceTo(e.position));
      }
      this.drift = drift;
    }
    if (this.overlay && this.tick % 6 === 0) {
      const byState = new Map<string, number>();
      for (const e of enemies.all()) byState.set(e.state, (byState.get(e.state) ?? 0) + 1);
      const fam = new Map<string, number>();
      for (const e of enemies.all()) if (!e.isDead) fam.set(e.def.id, (fam.get(e.def.id) ?? 0) + 1);
      this.overlay.textContent = [
        'ENEMY ARENA (host)',
        `players: ${this.players.map((p) => `${p.id} ${p.downed ? 'DOWNED' : Math.ceil(p.health.hp) + 'hp'}`).join('   ')}`,
        `scaling for ${enemies.playerCount} players   alive ${enemies.aliveCount}`,
        `states: ${[...byState].map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`,
        `families: ${[...fam].map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`,
        `client mirror: ${this.mirror.all().length} enemies, max drift ${this.drift.toFixed(2)} m${this.showClient ? '  (showing client view)' : ''}`,
        '',
        ...this.log,
        '',
        '1 Veyari  2 pirates  3 grazers  4 stalker  5 all   [ ] players   V client view   K clear',
      ].join('\n');
    }
  }
}

const factory: SceneFactory = (game) => [new EnemyArena(game), new EnemyNetArena(game), new BossArenaScene(game)];
export default factory;
