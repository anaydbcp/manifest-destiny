import * as THREE from 'three';
import { BossFight, type BossPlayer } from './BossFight';
import { gateHealth, rawDamage, rawKill } from './gate';

/** Where the weak spot sits on the beast, relative to its facing (x right, z forward). */
const SPOTS: ReadonlyArray<{ x: number; z: number; label: string }> = [
  { x: 0, z: -3.0, label: 'rear' },
  { x: 2.4, z: -0.4, label: 'right flank' },
  { x: -2.4, z: -0.4, label: 'left flank' },
];
const WEAK_MULT = 3;
const HIDE_MULT = 0.15;

/**
 * Veyari Beastlord (Thessa): a rider on a giant Ultimate Monsters creature. The beast's hide takes
 * 15% damage. A glowing weak spot sits on its rear or a flank and moves every few seconds; it takes
 * 3x damage, except from whoever the beast is facing (its current target), so one player draws its
 * attention while the others hit the spot. Solo players get the spot at 1.5x. At half health the
 * Beastlord calls tamed hounds and the spot moves faster.
 */
export class BeastlordFight extends BossFight {
  readonly kind = 'beastlord';
  readonly bossId = 'boss.thessa.beastlord';
  readonly name = 'Veyari Beastlord';
  readonly planet = 'thessa';
  readonly lootTable = 'loot.boss.thessa';
  readonly trophy = 'trophy.thessa.beastlord';
  readonly phases = 2;
  private spot = 0;
  private spotTimer = 0;
  private lonePlayer = false;

  protected spawn(): void {
    const body = this.spawnPart('body', 'boss_beastlord', this.centre.clone().add(new THREE.Vector3(0, 0, -this.radius * 0.4)));
    const weak = this.spawnPart('weak', 'boss_beastlord_weakspot', body.position.clone(), 1);
    gateHealth(body.health, (amount, _src, apply) => apply(amount * HIDE_MULT));
    gateHealth(weak.health, (amount, src) => {
      const b = this.part('body');
      if (!b) return 0;
      const facing = b.target?.id;
      if (src && src === facing && !this.lonePlayer) return 0;
      const mult = src && src === facing ? 1.5 : WEAK_MULT;
      return rawDamage(b.health, amount * mult, src);
    });
    this.note = 'One player holds its gaze, the rest hit the glowing spot';
    this.spotTimer = 7;
  }

  protected tick(dt: number, players: BossPlayer[]): void {
    const body = this.part('body');
    const weak = this.part('weak');
    if (!body) {
      if (weak) rawKill(weak.health);
      this.win(this.parts.get('body')!.position);
      return;
    }
    this.lonePlayer = this.alive(players).length <= 1;

    this.spotTimer -= dt;
    if (this.spotTimer <= 0) {
      this.spot = (this.spot + 1) % SPOTS.length;
      this.spotTimer = this.phase === 1 ? 7 : 4.5;
      this.say(`The weak spot shifts to its ${SPOTS[this.spot].label}`);
    }
    if (weak) {
      const s = SPOTS[this.spot];
      const sin = Math.sin(body.yaw);
      const cos = Math.cos(body.yaw);
      weak.position.set(
        body.position.x + s.x * cos + s.z * sin,
        body.position.y + 2.2,
        body.position.z - s.x * sin + s.z * cos,
      );
      weak.yaw = body.yaw;
      weak.velocity.set(0, 0, 0);
    }

    if (this.phase === 1 && body.health.hp <= body.health.maxHp * 0.5) {
      this.setPhase(2, 'beastlord-enraged');
      this.say('The Beastlord calls its pack!', 'warn');
      this.spawnAdds('veyari_tamed_beast', body.position.clone().add(new THREE.Vector3(4, 0, 4)), 2);
      this.spotTimer = Math.min(this.spotTimer, 4.5);
    }
  }

  override begin(host: Parameters<BossFight['begin']>[0]): void {
    this.spot = 0;
    this.lonePlayer = false;
    super.begin(host);
  }

  health(): { hp: number; maxHp: number } {
    const b = this.parts.get('body');
    return b ? { hp: b.isDead ? 0 : b.health.hp, maxHp: b.health.maxHp } : { hp: 0, maxHp: 1 };
  }
}
