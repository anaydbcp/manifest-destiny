import * as THREE from 'three';
import { addToonLighting, bus, makeSkyPlaceholder, toonMaterial, type Game, type GameScene, type SceneFactory } from '../core';
import { net } from '../net';
import { DemoPlayer, type DemoPlayerInput, type DemoPlayerState } from '../net/demo/DemoPlayer';
import { setLobbyStartScene } from '../net/lobby/LobbyScene';
import { createUI, type GameUI } from '../ui';
import { PuzzleManager, puzzlePlayerId } from './PuzzleManager';
import { PUZZLE_TYPES, type PuzzlePlayer } from './types';
import { Label } from './visuals';

const KIND = 'net-demo-player';
const SLOTS: Array<[number, number]> = [[-66, -42], [-22, -42], [22, -42], [66, -42], [-66, 42], [-22, 42], [22, 42], [66, 42]];

/**
 * `?scene=puzzles`: all eight co-op puzzles in one field. Offline it runs solo. To play together,
 * open `?scene=lobby&start=puzzles` in two tabs and press Start. E uses what's in front of you.
 */
class PuzzleTestScene implements GameScene {
  readonly id = 'puzzles';
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
  private world = new THREE.Group();
  private mgr: PuzzleManager | null = null;
  private ui: GameUI | null = null;
  private yaw = 0;
  private pitch = -0.35;
  private offs: Array<() => void> = [];
  private lastPrompt = '';

  constructor(private game: Game) {
    this.scene.add(makeSkyPlaceholder());
    this.scene.fog = new THREE.Fog('#6a5a78', 80, 320);
    addToonLighting(this.scene);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), toonMaterial('#4d6a5a'));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground, this.world);
  }

  enter(): void {
    net.entities.define<DemoPlayerState>(KIND, (init) => new DemoPlayer(init, this.world, net.peers.get(init.owner ?? '')?.name ?? 'You', this.colorFor(init.owner ?? '')));
    const crew = net.isOnline ? Math.max(1, net.peers.size) : 1;
    this.mgr = new PuzzleManager(this.world);
    PUZZLE_TYPES.forEach((type, i) => {
      const [x, z] = SLOTS[i]!;
      this.mgr!.add(type, { id: `test-puzzle:${type}`, seed: 1000 + i, origin: [x, 0, z], crew, tag: type === 'powerRouting' ? 'kessrel' : undefined });
    });
    if (net.isAuthority) {
      for (const id of net.isOnline ? net.peerList.map((p) => p.id) : ['']) this.spawnFor(id);
      this.offs.push(
        bus.on('net:peerJoined', ({ peer }) => net.isHost && this.spawnFor(peer.id)),
        bus.on('net:peerLeft', ({ id }) => net.isHost && net.entities.despawn(playerEntity(id))),
      );
    }
    this.ui = createUI(this.game.input, () => net.isAuthority);
    this.offs.push(
      bus.on('puzzles:solved', (e) => bus.emit('ui:toast', { text: `${e.type} solved${e.solo ? ' (solo route)' : ''}: ${e.reward.lootRolls} loot rolls, ${e.reward.materials} materials`, kind: 'good' })),
      bus.on('puzzles:spawnEnemies', (e) => bus.emit('ui:toast', { text: `Enemies incoming (${e.count})`, kind: 'warn', ms: 1200 })),
      bus.on('puzzles:mistake', () => bus.emit('ui:toast', { text: 'Wrong! Reset.', kind: 'bad', ms: 1200 })),
    );
    const help = new Label('E to interact · Shift sprint', 1.2);
    help.sprite.position.set(0, 3, 0);
    this.world.add(help.sprite);
  }

  exit(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.mgr?.dispose();
    this.mgr = null;
    this.ui?.dispose();
    this.ui = null;
    bus.emit('ui:prompt', null);
    for (const e of net.entities.all()) if (e.kind === KIND) net.entities.despawn(e.id);
  }

  private players(): PuzzlePlayer[] {
    return net.entities
      .all()
      .filter((e): e is DemoPlayer => e.kind === KIND && e instanceof DemoPlayer)
      .map((e) => ({ id: puzzlePlayerId(e.owner), x: e.position.x, y: e.position.y, z: e.position.z }));
  }

  update(dt: number): void {
    const f = this.game.input.consume();
    this.yaw -= f.look.x * 0.0025;
    this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0025, -1.2, 0.4);
    const input: DemoPlayerInput = { mx: f.move.x, my: f.move.y, yaw: Math.round(this.yaw * 1000) / 1000, jump: !!f.held.jump, sprint: !!f.held.sprint };
    net.entities.submitInput(playerEntity(net.selfId ?? ''), input, dt);
    const players = this.players();
    this.mgr?.update(dt, players);
    const me = players.find((p) => p.id === puzzlePlayerId(net.selfId));
    if (me && f.pressed.interact) void this.mgr?.interact(me);
    net.update(dt);
  }

  frame(_alpha: number, dt: number): void {
    net.frame();
    const players = this.players();
    const localId = puzzlePlayerId(net.selfId);
    this.mgr?.frame(localId, players, dt);
    const meEnt = net.entities.get(playerEntity(net.selfId ?? '')) as DemoPlayer | undefined;
    const t = meEnt ? meEnt.position : new THREE.Vector3();
    const back = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(7 * Math.cos(this.pitch));
    this.camera.position.set(t.x + back.x, t.y + 2.2 - Math.sin(this.pitch) * 7, t.z + back.z);
    this.camera.lookAt(t.x, t.y + 1.4, t.z);
    const me = players.find((p) => p.id === localId);
    const near = me ? this.mgr?.nearest(me) : null;
    const text = near?.target.label ?? '';
    if (text !== this.lastPrompt) {
      this.lastPrompt = text;
      bus.emit('ui:prompt', text ? { key: 'E', text } : null);
    }
  }

  private spawnFor(peerId: string): void {
    const id = playerEntity(peerId);
    if (net.entities.get(id)) return;
    const a = (this.colorFor(peerId) / 6) * Math.PI * 2;
    net.entities.spawn<DemoPlayerState>(KIND, { id, owner: peerId || undefined, state: { x: Math.cos(a) * 4, y: 0, z: Math.sin(a) * 4, yaw: 0, vy: 0 } });
  }

  private colorFor(peerId: string): number {
    const i = net.peerList.findIndex((p) => p.id === peerId);
    return i >= 0 ? i : 0;
  }
}

function playerEntity(peerId: string): string {
  return `puzzle-test-player:${peerId || 'local'}`;
}

const factory: SceneFactory = (game) => {
  // `?scene=lobby&start=puzzles` makes the lobby's Start button open this scene.
  if (new URLSearchParams(location.search).get('start') === 'puzzles') setLobbyStartScene('puzzles');
  return new PuzzleTestScene(game);
};
export default factory;
