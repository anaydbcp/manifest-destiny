import type { LootEntry, LootTable } from './types';
import type { DefRegistry } from './registry';

export interface LootRoll {
  item: string;
  count: number;
}

/** Roll a loot table (resolves nested `table:` entries). `rng` returns 0..1. */
export function rollLoot(reg: DefRegistry, tableId: string, rng: () => number = Math.random, depth = 0): LootRoll[] {
  if (depth > 5) return [];
  const table: LootTable = reg.get('loot', tableId);
  const out: LootRoll[] = [];
  const add = (e: LootEntry) => {
    if (e.item.startsWith('table:')) {
      out.push(...rollLoot(reg, e.item.slice(6), rng, depth + 1));
      return;
    }
    const min = e.min ?? 1;
    const max = e.max ?? min;
    out.push({ item: e.item, count: min + Math.floor(rng() * (max - min + 1)) });
  };
  for (const g of table.guaranteed ?? []) add(g);
  const total = table.entries.reduce((s, e) => s + e.weight, 0);
  for (let r = 0; r < table.rolls && total > 0; r++) {
    if (table.emptyChance && rng() < table.emptyChance) continue;
    let pick = rng() * total;
    for (const e of table.entries) {
      pick -= e.weight;
      if (pick <= 0) {
        add(e);
        break;
      }
    }
  }
  return out;
}

/** Goons in a wave scaled for the crew size (1..6). */
export function scaleGoonCount(base: number, players: number, perPlayerScale: number): number {
  const p = Math.max(1, Math.min(6, players));
  return Math.max(1, Math.round(base * (1 + perPlayerScale * (p - 1))));
}
