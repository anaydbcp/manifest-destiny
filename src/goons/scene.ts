import * as THREE from 'three';
import { bus, type Game, type GameScene, type SceneFactory } from '../core';
import { net } from '../net';
import { setLobbyStartScene } from '../net/lobby/LobbyScene';
import { enemies } from '../enemies';
import { EnemyNetArena } from '../enemies/netScene';
import type { CombatSystem } from '../combat/CombatSystem';
import { GoonMeter, toast } from '../ui';
import { GoonDirector, fastGoonRules, DEFAULT_GOON_RULES } from './GoonDirector';
import { GoonFx } from './fx';

/**
 * `?scene=goons` — goon attacks on the networked enemies arena (players, combat, net sync).
 * Quiet times are cut to seconds here (`&rules=real` for the real 3 min / 4 min / 60 s).
 * Multiplayer: `?scene=lobby&start=goons` in each browser, host, join, Start.
 *
 * Host keys: L loot a chest (+pressure) · B booby trap (+pressure) · T always-trigger trap
 *            M vault opened (big attack with the Goon Mother) · N toggle boss fight · K clear
 * Random chance starts attacks on its own once quiet time is over.
 */
class GoonTestScene implements GameScene {
  readonly id = 'goons';
  private arena: EnemyNetArena;
  private director!: GoonDirector;
  private fx!: GoonFx;
  private meter: GoonMeter | null = null;
  private hud = document.createElement('div');
  private boss = false;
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
    const real = new URLSearchParams(location.search).get('rules') === 'real';
    this.director = new GoonDirector({
      rules: real ? DEFAULT_GOON_RULES : fastGoonRules(),
      combat: this.combat,
      crew: () => this.combat.targets.all().filter((t) => t.isPlayer && !this.combat.isDead(t.id)).map((t) => ({ id: t.id, position: t.position() })),
    });
    this.director.linkUi();
    this.fx = new GoonFx(this.camera);
    this.scene.add(this.fx.root);
    this.meter = new GoonMeter().mount();
    this.offs.push(
      bus.on('ui:toast', (t) => toast(t.text, t.kind, t.ms)),
      bus.on('goons:knockback', ({ targetId, dir, force }) => {
        const p = net.entities.get(targetId) as unknown as { ctrl?: { position: THREE.Vector3; teleport(p: THREE.Vector3Like): void } } | undefined;
        if (p?.ctrl) p.ctrl.teleport(p.ctrl.position.clone().add(new THREE.Vector3(dir.x, 0.3, dir.z).multiplyScalar(force * 0.12)));
      }),
      bus.on('goons:reward', (r) => console.info('[goons] reward', r)),
    );
    bus.emit('goons:landed', { planet: 'planet.thessa' });
    window.addEventListener('keydown', this.onKey);
    Object.assign(this.hud.style, { position: 'fixed', right: '12px', bottom: '12px', font: '13px monospace', color: '#e9d6ff', textShadow: '0 1px 2px #000', pointerEvents: 'none', whiteSpace: 'pre', textAlign: 'right' });
    (document.getElementById('ui') ?? document.body).appendChild(this.hud);
  }

  exit(): void {
    window.removeEventListener('keydown', this.onKey);
    this.offs.forEach((f) => f());
    this.offs = [];
    this.director.reset();
    this.director.dispose();
    this.fx.dispose();
    this.meter?.dispose();
    this.hud.remove();
    this.arena.exit();
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!net.isAuthority || e.ctrlKey || e.metaKey || e.altKey) return;
    const at = this.combat.targets.all().find((t) => t.isPlayer)?.position();
    switch (e.code) {
      case 'KeyL': bus.emit('goons:pressure', { amount: 3, reason: 'loot', at }); toast('Chest looted'); break;
      case 'KeyB': bus.emit('goons:pressure', { amount: 2, reason: 'trap', at }); toast('Booby trap tripped'); break;
      case 'KeyT': bus.emit('goons:force', { trigger: 'trap', at }); break;
      case 'KeyM': bus.emit('goons:force', { trigger: 'vault', big: true, at }); break;
      case 'KeyN': this.boss = !this.boss; bus.emit('goons:bossFight', { active: this.boss }); toast(this.boss ? 'Boss fight: goons hold off' : 'Boss fight over'); break;
    }
  };

  update(dt: number): void {
    this.arena.update(dt);
    this.director.update(dt);
  }

  frame(alpha: number, dt: number): void {
    this.arena.frame(alpha, dt);
    this.fx.frame(dt);
    const d = this.director;
    const q = d.quietLeft();
    this.hud.textContent = net.isAuthority
      ? [
        `goon pressure ${d.pressure.toFixed(0)} / ${d.rules.threshold}`,
        d.active ? 'ATTACK IN PROGRESS' : q === Infinity ? 'boss fight: no attacks' : q > 0 ? `quiet for ${q.toFixed(0)} s` : 'attacks possible (random chance on)',
        'L loot · B booby trap · T trap (always) · M vault + Goon Mother · N boss fight',
      ].join('\n')
      : 'goons are run by the host';
  }
}

const factory: SceneFactory = (game) => new GoonTestScene(game);
export default factory;
