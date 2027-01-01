import * as THREE from 'three';
import type { Enemy } from '../Enemy';
import { BossFight, dist2, type BossPlayer } from './BossFight';
import { capLethal, gateHealth, rawKill } from './gate';

/** Pylons must all break within this many seconds of the first one. */
export const PYLON_WINDOW = 4;
/** Seconds of holding interact to pull the core. */
export const CORE_PULL_TIME = 2.5;
/** How close (metres, flat) a player must be to climb on the kneeling Titan. */
export const CORE_REACH = 4.5;
const PHASE2_AT = 0.66;

/**
 * Aurek Titan (Kessrel), a mech from the Animated Mech Pack, in three phases:
 * 1. Vulnerable until 66% HP.
 * 2. Shielded (no damage). Three shield pylons rise; they must all be broken within 4 s of the
 *    first break, or the broken ones recharge. Arena layout `titan-pylons`.
 * 3. Shield down, guard mechs join, arena layout `titan-collapse`. At 0 HP the Titan kneels and
 *    one player climbs on (gets within 4.5 m) and holds interact for 2.5 s to pull its core.
 */
export class AurekTitanFight extends BossFight {
  readonly kind = 'aurek-titan';
  readonly bossId = 'boss.kessrel.aurek-titan';
  readonly name = 'Aurek Titan';
  readonly planet = 'kessrel';
  readonly lootTable = 'loot.boss.kessrel';
  readonly trophy = 'trophy.kessrel.titan-core';
  readonly phases = 3;
  private pending: 'pylons' | 'kneel' | null = null;
  private kneeling = false;
  private brokenAt = new Map<string, number>();
  private pylons: Enemy[] = [];
  private pulled = false;

  protected spawn(): void {
    const titan = this.spawnPart('titan', 'boss_aurek_titan', this.centre.clone().add(new THREE.Vector3(0, 0, -this.radius * 0.35)));
    gateHealth(titan.health, (amount, _src, apply) => {
      if (this.invulnerable || this.kneeling || this.pending) return 0;
      if (this.phase === 1) {
        const floor = titan.health.maxHp * PHASE2_AT;
        const dealt = apply(Math.min(amount, Math.max(0, titan.health.hp - floor)));
        if (titan.health.hp <= floor) this.pending = 'pylons';
        return dealt;
      }
      const cap = capLethal(titan.health, amount);
      const dealt = apply(cap.amount);
      if (cap.lethal) this.pending = 'kneel';
      return dealt;
    });
    this.note = 'Break its armour';
  }

  private raisePylons(): void {
    const titan = this.part('titan')!;
    this.invulnerable = true;
    this.setShield(titan, true);
    this.setPhase(2, 'titan-pylons');
    this.note = `Shielded: destroy all three pylons within ${PYLON_WINDOW} s of each other`;
    this.say('The Titan raises its shield. Break the pylons together!', 'warn');
    this.pylons = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
      const at = new THREE.Vector3(this.centre.x + Math.sin(a) * this.radius * 0.6, 0, this.centre.z + Math.cos(a) * this.radius * 0.6);
      const p = this.spawnPart(`pylon${i}`, 'boss_aurek_pylon', at);
      this.pin(p);
      this.pylons.push(p);
      gateHealth(p.health, (amount, _src, apply) => {
        if (this.brokenAt.has(p.id)) return 0;
        const cap = capLethal(p.health, amount);
        const dealt = apply(cap.amount);
        if (cap.lethal) {
          this.brokenAt.set(p.id, this.time);
          this.setDown(p, true);
        }
        return dealt;
      });
    }
  }

  private dropShield(): void {
    const titan = this.part('titan')!;
    for (const p of this.pylons) rawKill(p.health);
    this.pylons = [];
    this.brokenAt.clear();
    this.invulnerable = false;
    this.setShield(titan, false);
    this.setPhase(3, 'titan-collapse');
    this.note = 'Shield down! Finish it';
    this.say('The shield collapses! Guard mechs incoming', 'good');
    this.spawnAdds('aurek_mech_guard', this.centre.clone().add(new THREE.Vector3(-this.radius * 0.5, 0, 0)), 1);
    this.spawnAdds('aurek_mech_striker', this.centre.clone().add(new THREE.Vector3(this.radius * 0.5, 0, 0)), 1);
  }

  private kneel(): void {
    const titan = this.part('titan')!;
    this.kneeling = true;
    this.invulnerable = true;
    this.setDown(titan, true);
    this.pin(titan);
    const core = this.spawnPart('core', 'boss_aurek_core', titan.position.clone(), 1);
    gateHealth(core.health, () => 0);
    this.pin(core, titan.position.clone().add(new THREE.Vector3(0, 3.2, 0)));
    this.note = 'Climb on and hold interact to pull its core';
    this.say('The Titan kneels. Climb on and pull its core!', 'warn');
  }

  protected tick(dt: number, players: BossPlayer[]): void {
    const titan = this.part('titan');
    if (!titan) {
      this.win(this.parts.get('titan')!.position);
      return;
    }
    if (this.pending === 'pylons') { this.pending = null; this.raisePylons(); }
    else if (this.pending === 'kneel') { this.pending = null; this.kneel(); }

    if (this.phase === 2 && this.brokenAt.size) {
      const times = [...this.brokenAt.values()];
      const first = Math.min(...times);
      if (this.brokenAt.size === this.pylons.length && Math.max(...times) - first <= PYLON_WINDOW) {
        this.dropShield();
      } else if (this.time - first > PYLON_WINDOW) {
        for (const p of this.pylons) {
          if (!this.brokenAt.has(p.id)) continue;
          this.brokenAt.delete(p.id);
          this.setDown(p, false);
          p.health.heal(p.health.maxHp);
        }
        this.say('Too slow: the pylons recharge', 'warn');
      }
    }

    if (this.kneeling) {
      this.disarm(titan);
      const climbers = players.filter((p) => !p.down && p.interacting && dist2(p.position, titan.position) <= CORE_REACH * CORE_REACH);
      this.coreProgress = climbers.length
        ? Math.min(1, this.coreProgress + dt / CORE_PULL_TIME)
        : Math.max(0, this.coreProgress - dt * 0.25);
      if (this.coreProgress >= 1 && !this.pulled) {
        this.pulled = true;
        const at = titan.position.clone();
        rawKill(titan.health);
        const core = this.parts.get('core');
        if (core) rawKill(core.health);
        this.say('Core pulled! The Titan falls', 'good');
        this.win(at);
      }
    }
  }

  health(): { hp: number; maxHp: number } {
    const t = this.parts.get('titan');
    if (!t) return { hp: 0, maxHp: 1 };
    return { hp: t.isDead ? 0 : t.health.hp, maxHp: t.health.maxHp };
  }

  override begin(host: Parameters<BossFight['begin']>[0]): void {
    this.pending = null;
    this.kneeling = false;
    this.pulled = false;
    this.brokenAt.clear();
    this.pylons = [];
    super.begin(host);
  }
}
