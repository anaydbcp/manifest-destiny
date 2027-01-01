import * as THREE from 'three';
import { bus, type Game, type GameScene, type SceneFactory } from '../core';
import { createWorld, initPhysics, type RAPIER } from '../player/physics';
import { PlayerController } from '../player/PlayerController';
import { PlayerRig } from '../player/PlayerRig';
import { ShoulderCamera } from '../player/ShoulderCamera';
import { toPlayerInput } from '../player/types';
import { generateDungeon } from './generate';
import { Dungeon } from './Dungeon';
import type { Modifier } from './types';

/**
 * `?scene=dungeon&seed=7&mod=darkness` — clear a seeded dungeon to the vault. F strikes the nearest
 * sentinel (stand-in enemies until combat/ and enemies/ are wired), crouch to spot traps from further,
 * hold E on a spotted trap to disarm it, E on a cracked wall opens a secret room, E on the chest opens the vault.
 */
class DungeonTestScene implements GameScene {
  readonly id = 'dungeon';
  readonly scene = new THREE.Scene();
  readonly cam = new ShoulderCamera();
  readonly camera = this.cam.camera;
  private world!: RAPIER.World;
  private d!: Dungeon;
  private player!: PlayerController;
  private rig = new PlayerRig();
  private yaw = 0;
  private pitch = 0;
  private hud = document.createElement('div');
  private log: string[] = [];
  private offs: Array<() => void> = [];
  private disarm = 0;

  constructor(private game: Game) {}

  async enter(): Promise<void> {
    await initPhysics();
    this.world = createWorld();
    const q = new URLSearchParams(location.search);
    const mods = q.get('mod') ? (q.get('mod')!.split(',') as Modifier[]) : undefined;
    const def = generateDungeon('dungeon:test', Number(q.get('seed') ?? 7), { modifiers: mods });
    this.d = new Dungeon(def, this.world, this.scene);
    this.player = new PlayerController('local', this.world, { x: 0, y: 1.5, z: 4 });
    this.d.actors = [{ id: 'local', health: this.player.health, position: () => this.player.position, teleport: (p) => this.player.teleport(p), crouching: () => this.player.state.crouching }];
    this.scene.add(this.rig.root);
    const L = (s: string) => { this.log.unshift(s); this.log.length = Math.min(this.log.length, 6); };
    this.offs.push(
      bus.on('dungeons:roomEntered', ({ roomId, type }) => L(`Entered ${roomId} (${type})`)),
      bus.on('dungeons:roomLocked', () => L('Doors sealed! Clear the room')),
      bus.on('dungeons:roomCleared', ({ roomId }) => L(`${roomId} cleared, doors open`)),
      bus.on('dungeons:checkpoint', () => L('Checkpoint reached')),
      bus.on('dungeons:trapSpotted', ({ kind }) => L(`Spotted a ${kind} trap`)),
      bus.on('dungeons:trapDisarmed', () => L('Trap disarmed')),
      bus.on('dungeons:trapTriggered', ({ kind, damage }) => L(`${kind} trap hit you for ${Math.round(damage)}`)),
      bus.on('dungeons:goonAttack', ({ reason }) => L(`GOON ATTACK (${reason})`)),
      bus.on('dungeons:secretFound', () => L('Secret room found!')),
      bus.on('dungeons:puzzleSolved', () => L('Puzzle solved')),
      bus.on('dungeons:vaultOpened', ({ rolls }) => L(`VAULT OPEN · ${rolls}x loot + fuel + ship part`)),
      bus.on('dungeons:timerExpired', () => L('Time is up!')),
      bus.on('player:downed', () => setTimeout(() => { this.player.setDowned(false); this.player.health.revive(100); this.player.teleport(this.d.checkpoint); L('Back at the checkpoint'); }, 1500)),
    );
    window.addEventListener('keydown', this.onKey);
    Object.assign(this.hud.style, { position: 'fixed', left: '12px', bottom: '12px', font: '13px monospace', color: '#e6f1ff', textShadow: '0 1px 2px #000', pointerEvents: 'none', whiteSpace: 'pre' });
    document.getElementById('ui')?.appendChild(this.hud);
    L(`Modifiers: ${def.modifiers.join(', ') || 'none'} · ${def.rooms.map((r) => r.type).join(' → ')}`);
  }

  exit(): void {
    this.offs.forEach((f) => f());
    window.removeEventListener('keydown', this.onKey);
    this.hud.remove();
    this.d.dispose();
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.code === 'KeyF') this.d.hitSentinel(this.player.position.add(new THREE.Vector3(0, 1, 0)), 3.5, 30);
  };

  update(dt: number): void {
    const f = this.game.input.consume();
    this.yaw -= f.look.x * 0.0022;
    this.pitch = THREE.MathUtils.clamp(this.pitch - f.look.y * 0.0022, -1.3, 1.3);
    this.player.applyInput(toPlayerInput(f, this.yaw, this.pitch));
    this.player.step(dt);
    this.disarm = this.d.disarm(this.d.actors[0]!, !!f.held.interact, dt);
    this.d.update(dt);
    this.world.step();
  }

  frame(_a: number, dt: number): void {
    this.rig.sync(this.player.state, this.player.currentHeight(), dt);
    this.cam.update(this.player, dt);
    const t = this.d.timeLeft;
    this.hud.textContent = [
      ...this.log,
      '',
      `HP ${Math.ceil(this.player.state.hp)}${t !== null ? ` · time ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : ''}${this.disarm > 0 ? ` · disarming ${Math.round(this.disarm * 100)}%` : ''}`,
      'F strike · C crouch (spot traps) · hold E disarm · E secret wall / chest',
    ].join('\n');
  }
}

const factory: SceneFactory = (game) => new DungeonTestScene(game);
export default factory;
