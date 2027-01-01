import * as THREE from 'three';
import type { Enemy } from '../Enemy';
import { BossFight, type BossPlayer } from './BossFight';
import { capLethal, gateHealth, rawKill } from './gate';
import type { BossHealthView } from './events';

/** Both wardens must fall within this many seconds of each other. */
export const TWIN_WINDOW = 10;
const REVIVE_FRAC = 0.4;

/**
 * Twin Kolm wardens (Obrun): a hammer warden (melee) and a seer warden (ranged). A warden brought to
 * 0 HP is knocked down instead of dying: it can't move, attack or be hurt. If the other falls within
 * 10 s, both die; otherwise the downed one gets back up at 40% health. Phase 2 starts when the first
 * warden goes down.
 */
export class KolmTwinsFight extends BossFight {
  readonly kind = 'kolm-twins';
  readonly bossId = 'boss.obrun.kolm-twins';
  readonly name = 'Twin Kolm Wardens';
  readonly planet = 'obrun';
  readonly lootTable = 'loot.boss.obrun';
  readonly trophy = 'trophy.obrun.kolm-wardens';
  readonly phases = 2;
  /** enemy id -> fight time it went down */
  private downedAt = new Map<string, number>();
  private killed = false;

  protected spawn(): void {
    const side = new THREE.Vector3(5, 0, 0);
    const a = this.spawnPart('dur', 'boss_kolm_warden_hammer', this.centre.clone().sub(side).setZ(this.centre.z - this.radius * 0.3));
    const b = this.spawnPart('ves', 'boss_kolm_warden_seer', this.centre.clone().add(side).setZ(this.centre.z - this.radius * 0.3));
    for (const e of [a, b]) {
      gateHealth(e.health, (amount, _src, apply) => {
        if (this.downedAt.has(e.id) || this.killed) return 0;
        const cap = capLethal(e.health, amount);
        const dealt = apply(cap.amount);
        if (cap.lethal) this.knockDown(e);
        return dealt;
      });
    }
    this.note = `Bring both down within ${TWIN_WINDOW} seconds`;
  }

  private other(e: Enemy): Enemy | undefined {
    const a = this.parts.get('dur');
    const b = this.parts.get('ves');
    return e === a ? b : a;
  }

  private knockDown(e: Enemy): void {
    this.downedAt.set(e.id, this.time);
    this.setDown(e, true);
    this.pin(e);
    const o = this.other(e);
    if (o && this.downedAt.has(o.id)) {
      this.killed = true;
      for (const w of [e, o]) rawKill(w.health);
      this.say('The wardens fall together', 'good');
      return;
    }
    this.setPhase(2);
    this.say(`${e.def.name} is down! ${TWIN_WINDOW} seconds to drop the other`, 'warn');
  }

  protected tick(_dt: number, _players: BossPlayer[]): void {
    if (this.killed) {
      this.win(this.centre);
      return;
    }
    for (const [id, at] of this.downedAt) {
      const e = [...this.parts.values()].find((p) => p.id === id);
      if (!e) continue;
      this.disarm(e);
      if (this.time - at >= TWIN_WINDOW) {
        this.downedAt.delete(id);
        this.setDown(e, false);
        this.unpin(e);
        e.health.heal(e.health.maxHp * REVIVE_FRAC - e.health.hp);
        this.say(`${e.def.name} rises again!`, 'warn');
      }
    }
    if (this.downedAt.size === 0 && this.phase === 2) this.setPhase(1);
    const first = [...this.downedAt.values()][0];
    this.note = first === undefined
      ? `Bring both down within ${TWIN_WINDOW} seconds`
      : `Drop the other warden: ${Math.max(0, Math.ceil(TWIN_WINDOW - (this.time - first)))} s`;
  }

  override begin(host: Parameters<BossFight['begin']>[0]): void {
    this.downedAt.clear();
    this.killed = false;
    super.begin(host);
  }

  health(): { hp: number; maxHp: number } {
    let hp = 0;
    let max = 0;
    for (const e of this.parts.values()) {
      hp += e.isDead ? 0 : this.downedAt.has(e.id) ? 0 : e.health.hp;
      max += e.health.maxHp;
    }
    return { hp, maxHp: Math.max(1, max) };
  }

  partBars(): BossHealthView['parts'] {
    return [...this.parts.values()].map((e) => ({
      label: e.def.name ?? e.def.id,
      hp: e.isDead || this.downedAt.has(e.id) ? 0 : e.health.hp,
      maxHp: e.health.maxHp,
      downed: this.downedAt.has(e.id) && !e.isDead,
    }));
  }
}
