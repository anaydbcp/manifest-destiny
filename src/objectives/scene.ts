import * as THREE from 'three';
import { bus, type Game, type GameScene, type SceneFactory } from '../core';
import { net } from '../net';
import { setLobbyStartScene } from '../net/lobby/LobbyScene';
import { enemies } from '../enemies';
import { EnemyNetArena } from '../enemies/netScene';
import type { CombatSystem } from '../combat/CombatSystem';
import { saves } from '../save';
import { ObjectivePanel, toast } from '../ui';
import { ObjectiveRunner } from './ObjectiveRunner';
import { ObjectivePlaceholders } from './placeholders';

/**
 * `?scene=objectives` — Thessa's Milestone 1 chain on the networked arena, with placeholder targets:
 * walk over the 3 glowing drone parts, then stand on both gate plates (alone: hold one for 8 s),
 * hold the uplink ring while wardens attack, then kill the Rootmother.
 * Multiplayer: `?scene=lobby&start=objectives` in each browser, host, join, Start.
 *
 * Host keys: O skip the stage · X crew wipe (back to checkpoint) · J save · U load
 */
class ObjectiveTestScene implements GameScene {
  readonly id = 'objectives';
  private arena: EnemyNetArena;
  private runner!: ObjectiveRunner;
  private ph!: ObjectivePlaceholders;
  private panel: ObjectivePanel | null = null;
  private offs: Array<() => void> = [];

  constructor(game: Game) {
    this.arena = new EnemyNetArena(game);
    if (new URLSearchParams(location.search).get('start') === this.id) setLobbyStartScene(this.id);
  }

  get scene(): THREE.Scene {
    return this.arena.scene;
  }

  get camera(): THREE.PerspectiveCamera {
    return this.arena.camera;
  }

  private get combat(): CombatSystem {
    // The arena keeps its combat system private; this test scene only reads it.
    return (this.arena as unknown as { combat: CombatSystem }).combat;
  }

  async enter(): Promise<void> {
    await this.arena.enter();
    if (net.isAuthority) enemies.clear();
    this.panel = new ObjectivePanel().mount();
    this.runner = new ObjectiveRunner({
      chain: 'chain.thessa.m1',
      crew: () => this.combat.targets.all().filter((t) => t.isPlayer && !this.combat.isDead(t.id)).map((t) => ({ id: t.id, position: t.position() })),
      zones: { 'zone.thessa.uplink': { x: 0, y: 0, z: -30, radius: 6 }, 'boss.thessa.rootmother': { x: 0, y: 0, z: -44, radius: 4 } },
    });
    this.runner.linkUi();
    this.ph = new ObjectivePlaceholders(this.runner, {
      pickups: { 'item.drone-part': [{ x: 10, y: 0, z: -6 }, { x: -12, y: 0, z: 2 }, { x: 5, y: 0, z: 18 }] },
      plates: { 'puzzle.thessa.gate': [{ x: -3, y: 0, z: -19 }, { x: 3, y: 0, z: -19 }] },
      gate: { x: 0, z: -23, width: 14 },
    });
    this.scene.add(this.ph.root);
    this.offs.push(
      bus.on('ui:toast', (t) => toast(t.text, t.kind, t.ms)),
      bus.on('objectives:planetConquered', ({ planet }) => console.info('[objectives] conquered', planet)),
    );
    window.addEventListener('keydown', this.onKey);
    if (net.isAuthority) this.runner.start();
  }

  exit(): void {
    window.removeEventListener('keydown', this.onKey);
    this.offs.forEach((f) => f());
    this.offs = [];
    this.runner.dispose();
    this.ph.dispose();
    this.panel?.dispose();
    this.arena.exit();
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!net.isAuthority || e.ctrlKey || e.metaKey || e.altKey) return;
    const s = this.runner.current;
    if (e.code === 'KeyO' && s) {
      for (const t of s.targets) bus.emit('objectives:credit', { targetId: t.id, count: t.count });
      if (s.type === 'defend') this.runner.setState({ ...this.runner.getState(), progress: { [s.targets[0]!.id]: s.targets[0]!.count } });
    }
    if (e.code === 'KeyX') bus.emit('combat:crewWiped', { at: Date.now() });
    if (e.code === 'KeyJ') void saves.save('manual').then(() => toast('Saved', 'good')).catch((err) => toast(String(err), 'bad'));
    if (e.code === 'KeyU') void saves.load().then((w) => toast(w ? 'Loaded' : 'No save yet', w ? 'good' : 'warn')).catch((err) => toast(String(err), 'bad'));
  };

  update(dt: number): void {
    this.arena.update(dt);
    this.runner.update(dt);
    this.ph.update(dt);
  }

  frame(alpha: number, dt: number): void {
    this.arena.frame(alpha, dt);
    this.ph.frame(dt);
  }
}

const factory: SceneFactory = (game) => new ObjectiveTestScene(game);
export default factory;
