import { bus } from '../../core/EventBus';
import { defs } from '../../data';
import { h, uiRoot, injectStyles, toast } from '../../ui';
import type { GunPartSlot } from '../../data/types';
import { Inventory } from '../Inventory';
import { Workbench } from '../Workbench';
import type { LootSystem } from '../LootSystem';

const RARITY_COLOR: Record<string, string> = { common: '#c0c4cc', uncommon: '#5ef08a', rare: '#4fd1ff', epic: '#c88bff', legendary: '#ffb347' };
const SLOTS: GunPartSlot[] = ['barrel', 'stock', 'scope', 'magazine', 'core'];

/** Inventory (I) and workbench (B) screens built from src/ui styles. Toggle with `toggle('inventory' | 'workbench')`. */
export class LootScreens {
  readonly el: HTMLDivElement;
  private panel = h('div.md-panel', { style: 'width:min(640px,92vw);max-height:85vh;overflow:auto;pointer-events:auto' });
  private mode: 'inventory' | 'workbench' | null = null;
  private selGun: string | null = null;
  private offs: Array<() => void> = [];

  constructor(private loot: LootSystem, private onOpenChange: (open: boolean) => void = () => undefined) {
    injectStyles();
    this.el = h('div.md-menu', null, this.panel);
    uiRoot().appendChild(this.el);
    this.offs.push(
      bus.on('loot:inventory', () => this.mode && this.render()),
      bus.on('loot:message', ({ playerId, text }) => { if (!playerId || playerId === this.loot.me) toast(text, text.startsWith('LEGENDARY') ? 'warn' : 'good', 2200); }),
    );
  }

  get isOpen(): boolean {
    return this.mode !== null;
  }

  toggle(mode: 'inventory' | 'workbench'): void {
    const was = this.mode !== null;
    this.mode = this.mode === mode ? null : mode;
    this.el.classList.toggle('open', this.mode !== null);
    // Tell the pause menu first, so freeing the pointer for this screen doesn't open it.
    if (was !== (this.mode !== null)) bus.emit('ui:modal', { id: 'loot', open: this.mode !== null });
    this.onOpenChange(this.mode !== null);
    if (this.mode) this.render();
  }

  private itemLine(id: string, count: number, extra?: HTMLElement): HTMLElement {
    const d = defs.get('item', id);
    const name = h('span', null, `${d.name}${count > 1 ? ` ×${count}` : ''}`);
    name.style.color = RARITY_COLOR[d.rarity] ?? '';
    return h('div.row', null, name, extra ?? h('span', { style: 'opacity:.6;font-size:11px' }, d.category));
  }

  private btn(label: string, fn: () => void): HTMLButtonElement {
    const b = h<"button">("button", null, label);
    b.addEventListener('click', fn);
    return b;
  }

  private render(): void {
    const g = this.loot.inv.gear(this.loot.me);
    if (this.mode === 'inventory') {
      const guns = g.guns.map((b) => {
        const gun = defs.get('gun', b.gun);
        const parts = SLOTS.map((s) => b.parts[s]).filter(Boolean).map((p) => defs.get('gunPart', p!).name).join(', ');
        return h('div.row', null, h('span', null, `${b.uid === g.equipped ? '▶ ' : ''}${gun.name}${parts ? ` [${parts}]` : ''}`), this.btn('Equip', () => void this.loot.equip(b.uid)));
      });
      const ups = Object.entries(g.upgrades).map(([id, n]) => this.itemLine(id, n, h('span', null, 'applied')));
      this.panel.replaceChildren(
        h('h2', null, 'INVENTORY'),
        h('div.md-label', null, `Backpack ${g.backpack.length} / ${g.capacity} slots`),
        ...g.backpack.map((s) => this.itemLine(s.item, s.count)),
        h('div.md-label', { style: 'margin-top:10px' }, 'Guns'), ...guns,
        h('div.md-label', { style: 'margin-top:10px' }, 'Permanent upgrades'), ...(ups.length ? ups : [h('div', { style: 'opacity:.6' }, 'None yet')]),
        h('div.md-label', { style: 'margin-top:10px' }, 'Ship hold (shared)'), ...this.loot.inv.hold.map((s) => this.itemLine(s.item, s.count)),
        h('div', { style: 'margin-top:12px;text-align:right' }, this.btn('Close (I)', () => this.toggle('inventory'))),
      );
      return;
    }
    // Workbench.
    const gunBuild = g.guns.find((b) => b.uid === this.selGun) ?? g.guns[0];
    this.selGun = gunBuild?.uid ?? null;
    const gunPick = h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' }, ...g.guns.map((b) => {
      const x = this.btn(defs.get('gun', b.gun).name, () => { this.selGun = b.uid; this.render(); });
      if (b.uid === this.selGun) x.classList.add('primary');
      return x;
    }));
    const rows: HTMLElement[] = [];
    if (gunBuild) {
      const st = Workbench.stats(gunBuild);
      rows.push(h('div', { style: 'font-size:12px;opacity:.85;margin:6px 0' }, `damage ${st.damage.toFixed(1)} · rate ${st.fireRate.toFixed(1)}/s · spread ${st.spread.toFixed(2)}° · mag ${st.magazine} · reload ${st.reload.toFixed(2)}s · range ${Math.round(st.range)} m · element ${st.element}`));
      for (const slot of SLOTS) {
        const cur = gunBuild.parts[slot];
        const avail = g.backpack.filter((s) => s.item.startsWith('item.part.') && defs.get('gunPart', s.item.slice(5)).slot === slot);
        rows.push(h('div.row', null, h('span', null, `${slot}: ${cur ? defs.get('gunPart', cur).name : '—'}`),
          h('span', { style: 'display:flex;gap:4px' },
            ...avail.map((s) => this.btn(`+ ${defs.get('item', s.item).name}`, () => this.op('attach', { gun: gunBuild.uid, part: s.item.slice(5) }))),
            ...(cur ? [this.btn('Remove', () => this.op('detach', { gun: gunBuild.uid, slot }))] : []))));
      }
    }
    const craftable = defs.all('gunPart').filter((p) => p.cost).map((p) => {
      const cost = Object.entries(p.cost!).map(([id, n]) => `${n} ${defs.get('item', id).name} (${Inventory.count(g.backpack, id) + Inventory.count(this.loot.inv.hold, id)})`).join(', ');
      return h('div.row', null, h('span', null, `${p.name} — ${cost}`), this.btn('Craft', () => this.op('craft', { part: p.id })));
    });
    this.panel.replaceChildren(h('h2', null, 'WORKBENCH'), gunPick, ...rows, h('div.md-label', { style: 'margin-top:10px' }, 'Craft cores (goon jelly)'), ...craftable,
      h('div', { style: 'margin-top:12px;text-align:right' }, this.btn('Close (B)', () => this.toggle('workbench'))));
  }

  private op(op: 'attach' | 'detach' | 'craft', args: { gun?: string; part?: string; slot?: GunPartSlot }): void {
    this.loot.workbench(op, args).catch((e: Error) => toast(e.message, 'bad'));
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    if (this.mode !== null) bus.emit('ui:modal', { id: 'loot', open: false });
    this.el.remove();
  }
}
