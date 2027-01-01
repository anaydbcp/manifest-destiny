import * as THREE from 'three';
import { bus, type Game, type GameScene, addToonLighting, makeSkyPlaceholder, toonMaterial } from '../../core';
import { net } from '../index';
import { LOBBY_CSS } from '../lobby/style';
import { DemoPlayer, type DemoPlayerInput, type DemoPlayerState } from './DemoPlayer';

const KIND = 'net-demo-player';

/**
 * Multiplayer test scene (`?scene=net-test`, or Start in the lobby): every player is a capsule.
 * WASD to move, Shift to sprint, Space to jump, mouse to look (click to lock the pointer).
 * Shows the pattern later cards follow: define a kind, spawn on the host, submit inputs.
 */
export class NetTestScene implements GameScene {
  readonly id = 'net-test';
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
  private world = new THREE.Group();
  private yaw = 0;
  private pitch = -0.25;
  private offs: Array<() => void> = [];
  private hud: HTMLDivElement | null = null;

  constructor(private game: Game) {
    this.scene.add(makeSkyPlaceholder());
    this.scene.fog = new THREE.Fog('#6a5a78', 60, 260);
    addToonLighting(this.scene);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), toonMaterial('#4d7a4a'));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    const grid = new THREE.GridHelper(200, 50, '#2f4a2e', '#3c5e3b');
    grid.position.y = 0.01;
    this.scene.add(grid);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 4, 1.5), toonMaterial('#6e6a80'));
      pillar.position.set(Math.cos(a) * 30, 2, Math.sin(a) * 30);
      pillar.castShadow = pillar.receiveShadow = true;
      this.scene.add(pillar);
    }
    this.scene.add(this.world);

    // Every machine can build a demo player from a snapshot.
    net.entities.define<DemoPlayerState>(KIND, (init) => {
      const owner = init.owner ?? '';
      const name = net.peers.get(owner)?.name ?? (owner ? 'Player' : 'You');
      return new DemoPlayer(init, this.world, name, this.colorFor(owner));
    });
  }

  enter(): void {
    this.yaw = 0;
    if (net.isAuthority) {
      const peers = net.isOnline ? net.peerList.map((p) => p.id) : [''];
      for (const id of peers) this.spawnFor(id);
      this.offs.push(
        bus.on('net:peerJoined', ({ peer }) => net.isHost && this.spawnFor(peer.id)),
        bus.on('net:peerLeft', ({ id }) => net.isHost && net.entities.despawn(playerId(id))),
      );
    }
    this.offs.push(bus.on('net:peers', () => this.renderHud()));
    this.mountHud();
  }

  exit(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.hud?.remove();
    this.hud = null;
    for (const e of net.entities.all()) if (e.kind === KIND) net.entities.despawn(e.id);
  }

  update(dt: number): void {
    const f = this.game.input.consume();
    this.yaw -= f.look.x * 0.0025;
    this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0025, -1.2, 0.6);
    const input: DemoPlayerInput = {
      mx: f.move.x,
      my: f.move.y,
      yaw: Math.round(this.yaw * 1000) / 1000,
      jump: !!f.held.jump,
      sprint: !!f.held.sprint,
    };
    net.entities.submitInput(playerId(net.selfId ?? ''), input, dt);
    net.update(dt);
  }

  frame(): void {
    net.frame();
    const me = net.entities.get(playerId(net.selfId ?? '')) as DemoPlayer | undefined;
    const target = me ? me.position : new THREE.Vector3();
    const back = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(6 * Math.cos(this.pitch));
    this.camera.position.set(target.x + back.x, target.y + 2.2 - Math.sin(this.pitch) * 6, target.z + back.z);
    this.camera.lookAt(target.x, target.y + 1.4, target.z);
  }

  private spawnFor(peerId: string): void {
    const id = playerId(peerId);
    if (net.entities.get(id)) return;
    const n = this.colorFor(peerId);
    const a = (n / 6) * Math.PI * 2;
    net.entities.spawn<DemoPlayerState>(KIND, {
      id,
      owner: peerId || undefined,
      state: { x: Math.cos(a) * 4, y: 0, z: Math.sin(a) * 4, yaw: 0, vy: 0 },
    });
  }

  /** Same colour for a player on every machine: their place in the host's join order. */
  private colorFor(peerId: string): number {
    const i = net.peerList.findIndex((p) => p.id === peerId);
    if (i >= 0) return i;
    let h = 0;
    for (const c of peerId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return h;
  }

  private mountHud(): void {
    if (!document.getElementById('md-lobby-style')) {
      const style = document.createElement('style');
      style.id = 'md-lobby-style';
      style.textContent = LOBBY_CSS;
      document.head.appendChild(style);
    }
    this.hud = document.createElement('div');
    this.hud.className = 'md-net-hud';
    (document.getElementById('ui') ?? document.body).appendChild(this.hud);
    this.renderHud();
  }

  private renderHud(): void {
    const hud = this.hud;
    if (!hud) return;
    hud.replaceChildren();
    const line = document.createElement('div');
    line.textContent = net.isOnline
      ? `Room ${net.code} · ${net.peers.size} player${net.peers.size === 1 ? '' : 's'}${net.isHost ? ' · you host' : ''}`
      : 'Offline test (open ?scene=lobby to play together)';
    hud.appendChild(line);
    const help = document.createElement('div');
    help.textContent = 'Click to look around · WASD, Shift, Space · Esc frees the mouse';
    help.style.opacity = '0.7';
    hud.appendChild(help);
    if (net.isOnline) {
      const leave = document.createElement('button');
      leave.className = 'md-btn secondary';
      leave.textContent = 'Leave game';
      leave.addEventListener('click', () => net.leave());
      hud.appendChild(leave);
    }
  }
}

function playerId(peerId: string): string {
  return `demo-player:${peerId || 'local'}`;
}
