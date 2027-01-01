import type { DefKind, DefKinds } from './types';

/** Stores defs by kind and id. Call `register` from content/ to add or override defs. */
export class DefRegistry {
  private stores: { [K in DefKind]: Map<string, DefKinds[K]> } = {
    item: new Map(), gun: new Map(), gunPart: new Map(), enemy: new Map(),
    planet: new Map(), loot: new Map(), chain: new Map(), goonWave: new Map(),
  };

  register<K extends DefKind>(kind: K, defs: DefKinds[K] | DefKinds[K][]): void {
    for (const d of Array.isArray(defs) ? defs : [defs]) this.stores[kind].set(d.id, d);
  }

  get<K extends DefKind>(kind: K, id: string): DefKinds[K] {
    const d = this.stores[kind].get(id);
    if (!d) throw new Error(`[data] unknown ${kind} "${id}"`);
    return d;
  }

  tryGet<K extends DefKind>(kind: K, id: string): DefKinds[K] | undefined {
    return this.stores[kind].get(id);
  }

  has(kind: DefKind, id: string): boolean {
    return this.stores[kind].has(id);
  }

  all<K extends DefKind>(kind: K): DefKinds[K][] {
    return [...this.stores[kind].values()];
  }

  /** Returns a list of problems (dangling references). Empty = valid. */
  validate(): string[] {
    const errs: string[] = [];
    const need = (kind: DefKind, id: string, from: string) => {
      if (!this.has(kind, id)) errs.push(`${from} -> missing ${kind} "${id}"`);
    };
    for (const e of this.all('enemy')) need('loot', e.lootTable, `enemy ${e.id}`);
    for (const p of this.all('planet')) need('chain', p.chain, `planet ${p.id}`);
    for (const c of this.all('chain')) {
      need('planet', c.planet, `chain ${c.id}`);
      need('loot', c.reward, `chain ${c.id}`);
    }
    for (const g of this.all('goonWave')) {
      need('loot', g.lootTable, `goonWave ${g.id}`);
      for (const w of g.waves) for (const x of w.goons) need('enemy', x.enemy, `goonWave ${g.id}`);
    }
    for (const t of this.all('loot')) {
      for (const e of [...t.entries, ...(t.guaranteed ?? [])]) {
        if (e.item.startsWith('table:')) need('loot', e.item.slice(6), `loot ${t.id}`);
        else need('item', e.item, `loot ${t.id}`);
      }
    }
    for (const i of this.all('item')) {
      if (i.category === 'gun' && i.ref) need('gun', i.ref, `item ${i.id}`);
      if (i.category === 'gunPart' && i.ref) need('gunPart', i.ref, `item ${i.id}`);
    }
    return errs;
  }
}

export const defs = new DefRegistry();
