import * as THREE from 'three';
import { addToonLighting, bus, makeSkyPlaceholder, toonMaterial, type Game, type GameScene, type SceneFactory } from '../core';
import { net } from '../net';
import { DemoPlayer, type DemoPlayerInput, type DemoPlayerState } from '../net/demo/DemoPlayer';
import { setLobbyStartScene } from '../net/lobby/LobbyScene';
import { createUI, type GameUI } from '../ui';
import { FACTIONS, FACTION_INFO, reputation } from '../factions';
import { NpcWorld, npcPlayerId, type NpcPlayer } from './NpcWorld';

const KIND = 'net-demo-player';

/**
 * `?scene=npcs`: a Veyari village on Thessa with an Authority trader. E talks (1-9 pick a line),
 * ask the elder or a farmer for work. Debug (host): T +3 hours, K hurt the nearest villager,
 * B burn the village, G start a goon attack, H end it cleared. Together: `?scene=lobby&start=npcs`.
 */
class NpcTestScene implements GameScene {
  readonly id = 'npcs';
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
  private world = new THREE.Group();
  private npcs: NpcWorld | null = null;
  private ui: GameUI | null = null;
  private hud = document.createElement('div');
  private yaw = 0;
  private pitch = -0.35;
  private offs: Array<() => void> = [];
  private lastPrompt = '';
  private sun: THREE.DirectionalLight;

  constructor(private game: Game) {
    this.scene.add(makeSkyPlaceholder('#1d4a3a', '#b8c98a'));
    this.scene.fog = new THREE.Fog('#5a7a5a', 80, 300);
    this.sun = addToonLighting(this.scene);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), toonMaterial('#4d7a4a'));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground, this.world);
  }

  enter(): void {
    net.entities.define<DemoPlayerState>(KIND, (init) => new DemoPlayer(init, this.world, net.peers.get(init.owner ?? '')?.name ?? 'You', Math.max(0, net.peerList.findIndex((p) => p.id === init.owner))));
    this.npcs = new NpcWorld(this.world);
    this.npcs.addVillage({ id: 'thessa.village.1', people: 'veyari', name: 'Rootfall', origin: [0, -10], seed: 11, authorityTrader: true });
    if (net.isAuthority) {
      for (const id of net.isOnline ? net.peerList.map((p) => p.id) : ['']) this.spawnFor(id);
      this.offs.push(
        bus.on('net:peerJoined', ({ peer }) => net.isHost && this.spawnFor(peer.id)),
        bus.on('net:peerLeft', ({ id }) => net.isHost && net.entities.despawn(playerEntity(id))),
      );
    }
    this.ui = createUI(this.game.input, () => net.isAuthority);
    this.offs.push(
      bus.on('npcs:questStarted', (e) => bus.emit('ui:toast', { text: `Quest: ${e.title}`, kind: 'info' })),
      bus.on('npcs:questDone', (e) => bus.emit('ui:toast', { text: `Quest done (${e.type})`, kind: 'good' })),
      bus.on('npcs:questFailed', (e) => bus.emit('ui:toast', { text: `Quest failed: ${e.reason}`, kind: 'bad' })),
      bus.on('npcs:raidWave', (e) => bus.emit('ui:toast', { text: `Raiders incoming (${e.count})`, kind: 'warn' })),
      bus.on('npcs:alliesJoin', (e) => bus.emit('ui:toast', { text: `${e.count} ${e.people} guards join the fight`, kind: 'good' })),
      bus.on('factions:changed', (e) => bus.emit('ui:toast', { text: `${FACTION_INFO[e.faction].name} ${e.delta > 0 ? '+' : ''}${e.delta} (${e.reason})`, kind: e.delta > 0 ? 'good' : 'bad', ms: 1500 })),
    );
    Object.assign(this.hud.style, { position: 'fixed', left: '12px', top: '12px', font: '12px monospace', color: '#e6f1ff', textShadow: '0 1px 2px #000', pointerEvents: 'none', whiteSpace: 'pre', zIndex: '25' });
    (document.getElementById('ui') ?? document.body).appendChild(this.hud);
    window.addEventListener('keydown', this.onKey);
  }

  exit(): void {
    for (const off of this.offs) off();
    this.offs = [];
    window.removeEventListener('keydown', this.onKey);
    this.npcs?.dispose();
    this.npcs = null;
    this.ui?.dispose();
    this.ui = null;
    this.hud.remove();
    bus.emit('ui:prompt', null);
    for (const e of net.entities.all()) if (e.kind === KIND) net.entities.despawn(e.id);
  }

  private onKey = (e: KeyboardEvent): void => {
    const w = this.npcs;
    if (!w || !net.isAuthority) return;
    const me = this.players().find((p) => p.id === npcPlayerId(net.selfId));
    if (e.code === 'KeyT') w.setHour(w.hour + 3);
    if (e.code === 'KeyB') w.burnVillage('thessa.village.1');
    if (e.code === 'KeyG') bus.emit('goons:waveStarted', { wave: 1, waves: 1, total: 6, big: false });
    if (e.code === 'KeyH') bus.emit('goons:attackEnded', { cleared: true, cleanSweep: false, waves: 1 });
    if (e.code === 'KeyK' && me) {
      const n = w.npcs().filter((x) => x.alive).sort((a, b) => Math.hypot(a.s.x - me.x, a.s.z - me.z) - Math.hypot(b.s.x - me.x, b.s.z - me.z))[0];
      if (n) w.damageNpc(n.id, 40, 'debug');
    }
  };

  private players(): NpcPlayer[] {
    return net.entities
      .all()
      .filter((e): e is DemoPlayer => e.kind === KIND && e instanceof DemoPlayer)
      .map((e) => ({ id: npcPlayerId(e.owner), x: e.position.x, y: e.position.y, z: e.position.z }));
  }

  update(dt: number): void {
    const f = this.game.input.consume();
    this.yaw -= f.look.x * 0.0025;
    this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0025, -1.2, 0.4);
    const input: DemoPlayerInput = { mx: f.move.x, my: f.move.y, yaw: Math.round(this.yaw * 1000) / 1000, jump: !!f.held.jump, sprint: !!f.held.sprint };
    net.entities.submitInput(playerEntity(net.selfId ?? ''), input, dt);
    const players = this.players();
    this.npcs?.update(dt, players);
    const me = players.find((p) => p.id === npcPlayerId(net.selfId));
    if (me && f.pressed.interact) void this.npcs?.interact(me);
    net.update(dt);
  }

  frame(_alpha: number, dt: number): void {
    net.frame();
    const w = this.npcs;
    if (!w) return;
    const players = this.players();
    const localId = npcPlayerId(net.selfId);
    w.frame(dt, localId, players);
    const meEnt = net.entities.get(playerEntity(net.selfId ?? '')) as DemoPlayer | undefined;
    const t = meEnt ? meEnt.position : new THREE.Vector3();
    const back = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(7 * Math.cos(this.pitch));
    this.camera.position.set(t.x + back.x, t.y + 2.2 - Math.sin(this.pitch) * 7, t.z + back.z);
    this.camera.lookAt(t.x, t.y + 1.4, t.z);
    const day = w.hour >= 6 && w.hour < 19;
    this.sun.intensity = day ? 2 : 0.4;
    const me = players.find((p) => p.id === localId);
    const text = me ? w.promptFor(me) ?? '' : '';
    if (text !== this.lastPrompt) {
      this.lastPrompt = text;
      bus.emit('ui:prompt', text ? { key: 'E', text } : null);
    }
    const reps = FACTIONS.map((f) => `${FACTION_INFO[f].name.padEnd(28)} ${String(reputation.get(f)).padStart(6)}  ${reputation.tier(f)}`).join('\n');
    const quests = w.quests.map((q) => `· ${q.title}${q.type === 'defend' ? ` (${Math.ceil(q.timer)}s)` : q.type === 'repair' ? ` (${q.progress}/${q.need})` : ''}`).join('\n') || '· none (talk to a villager)';
    this.hud.textContent = `Hour ${w.hour.toFixed(1)} (${day ? 'day' : 'night'})  credits ${w.credits(localId)}\n\n${reps}\n\nQuests\n${quests}\n\nE talk · 1-9 choose · host debug: T +3h, K hurt villager, B burn, G goons, H goons cleared`;
  }

  private spawnFor(peerId: string): void {
    const id = playerEntity(peerId);
    if (net.entities.get(id)) return;
    const i = Math.max(0, net.peerList.findIndex((p) => p.id === peerId));
    net.entities.spawn<DemoPlayerState>(KIND, { id, owner: peerId || undefined, state: { x: -4 + i * 2, y: 0, z: 18, yaw: 0, vy: 0 } });
  }
}

function playerEntity(peerId: string): string {
  return `npc-test-player:${peerId || 'local'}`;
}

const factory: SceneFactory = (game) => {
  if (new URLSearchParams(location.search).get('start') === 'npcs') setLobbyStartScene('npcs');
  return new NpcTestScene(game);
};
export default factory;
