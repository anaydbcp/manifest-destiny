import { EventBus, bus } from './EventBus';

export interface HealthEvents {
  healthChanged: { hp: number; maxHp: number; delta: number; source?: string };
  died: { source?: string };
}

/** Hit points for any entity. Emits local events and mirrors them on the global bus. */
export class HealthComponent {
  readonly events = new EventBus<HealthEvents>();
  private _hp: number;
  private _dead = false;

  constructor(public readonly entityId: string, private _maxHp = 100, hp = _maxHp) {
    this._hp = Math.min(hp, _maxHp);
  }

  get hp(): number {
    return this._hp;
  }
  get maxHp(): number {
    return this._maxHp;
  }
  get isDead(): boolean {
    return this._dead;
  }

  takeDamage(amount: number, source?: string): number {
    if (this._dead || amount <= 0) return 0;
    const before = this._hp;
    this._hp = Math.max(0, this._hp - amount);
    const dealt = before - this._hp;
    this.changed(-dealt, source);
    if (this._hp === 0) {
      this._dead = true;
      this.events.emit('died', { source });
      bus.emit('health:died', { entityId: this.entityId, source });
    }
    return dealt;
  }

  heal(amount: number, source?: string): number {
    if (this._dead || amount <= 0) return 0;
    const before = this._hp;
    this._hp = Math.min(this._maxHp, this._hp + amount);
    const healed = this._hp - before;
    if (healed > 0) this.changed(healed, source);
    return healed;
  }

  setMaxHp(maxHp: number, fill = false): void {
    this._maxHp = Math.max(1, maxHp);
    this._hp = fill ? this._maxHp : Math.min(this._hp, this._maxHp);
    this.changed(0);
  }

  /** Bring back from death (revive/respawn). */
  revive(hp = this._maxHp): void {
    this._dead = false;
    this._hp = Math.min(Math.max(1, hp), this._maxHp);
    this.changed(0, 'revive');
  }

  /** For net sync and saves. */
  getState(): { hp: number; maxHp: number; dead: boolean } {
    return { hp: this._hp, maxHp: this._maxHp, dead: this._dead };
  }
  setState(s: { hp: number; maxHp: number; dead: boolean }): void {
    this._hp = s.hp;
    this._maxHp = s.maxHp;
    this._dead = s.dead;
    this.changed(0, 'sync');
  }

  private changed(delta: number, source?: string): void {
    const p = { hp: this._hp, maxHp: this._maxHp, delta, source };
    this.events.emit('healthChanged', p);
    bus.emit('health:changed', { entityId: this.entityId, ...p });
  }
}
