import { BossFight, type BossPlayer } from './BossFight';

/**
 * Mech mini-boss: one Aurek Warden Mech (Animated Mech Pack) with a boss bar. At half health it
 * calls two guard mechs. Good for dungeon mini-boss rooms and Aurek outposts.
 */
export class MechWardenFight extends BossFight {
  readonly kind = 'mech-warden';
  readonly bossId = 'boss.aurek.mech-warden';
  readonly name = 'Aurek Warden Mech';
  readonly planet = 'kessrel';
  readonly lootTable = 'loot.vault';
  readonly trophy = '';
  readonly phases = 2;

  protected spawn(): void {
    this.spawnPart('mech', 'aurek_mech_warden', this.centre.clone().setZ(this.centre.z - this.radius * 0.3));
    this.note = '';
  }

  protected tick(_dt: number, _players: BossPlayer[]): void {
    const mech = this.part('mech');
    if (!mech) {
      this.win(this.parts.get('mech')!.position);
      return;
    }
    if (this.phase === 1 && mech.health.hp <= mech.health.maxHp * 0.5) {
      this.setPhase(2);
      this.say('The Warden Mech calls for backup!', 'warn');
      this.spawnAdds('aurek_mech_guard', mech.position.clone().setX(mech.position.x + 5), 2);
    }
  }

  health(): { hp: number; maxHp: number } {
    const m = this.parts.get('mech');
    return m ? { hp: m.isDead ? 0 : m.health.hp, maxHp: m.health.maxHp } : { hp: 0, maxHp: 1 };
  }
}
