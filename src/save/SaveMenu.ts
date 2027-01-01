import { h, uiRoot, injectStyles, toast } from '../ui';
import { saves } from './SaveManager';

/** Host save slots screen: new world, continue, load, delete, export, import. */
export class SaveMenu {
  readonly el: HTMLDivElement;
  private panel = h('div.md-panel', { style: 'width:min(560px,92vw);pointer-events:auto' });

  constructor() {
    injectStyles();
    this.el = h('div.md-menu', null, this.panel);
    uiRoot().appendChild(this.el);
  }

  get isOpen(): boolean {
    return this.el.classList.contains('open');
  }

  async open(): Promise<void> {
    this.el.classList.add('open');
    await this.render();
  }
  close(): void {
    this.el.classList.remove('open');
  }

  private btn(label: string, fn: () => void | Promise<void>, primary = false): HTMLButtonElement {
    const b = h<'button'>('button', primary ? { class: 'primary' } : null, label);
    b.addEventListener('click', () => void Promise.resolve(fn()).catch((e: Error) => toast(e.message, 'bad')));
    return b;
  }

  private async render(): Promise<void> {
    if (!saves.canSave) {
      this.panel.replaceChildren(h('h2', null, 'WORLD'), h('div', null, 'Only the host can save or load this world.'), h('div', { style: 'margin-top:10px;text-align:right' }, this.btn('Close', () => this.close())));
      return;
    }
    const slots = await saves.listSlots();
    const name = h<'input'>('input', { placeholder: 'World name', style: 'flex:1;padding:6px;background:#0b1220;color:#e6f1ff;border:1px solid var(--md-edge);border-radius:4px' });
    const io = h<'textarea'>('textarea', { style: 'width:100%;height:70px;margin-top:6px;background:#0b1220;color:#e6f1ff;border:1px solid var(--md-edge);font:11px monospace', placeholder: 'Paste an exported save here to import' });
    this.panel.replaceChildren(
      h('h2', null, 'WORLDS'),
      h('div.row', null, name, this.btn('New world', () => { saves.newWorld(name.value); toast('New world started', 'good'); this.close(); }, true)),
      slots.length ? this.btn(`Continue (${slots[0]!.slot})`, async () => { await saves.load(slots[0]!.slot); toast('World loaded', 'good'); this.close(); }, true) : h('div', { style: 'opacity:.6' }, 'No saves yet'),
      ...slots.map((s) => h('div.row', null, h('span', null, `${s.slot} · v${s.version} · ${new Date(s.updatedAt).toLocaleString()} · ${s.where}`),
        h('span', { style: 'display:flex;gap:4px' }, this.btn('Load', async () => { await saves.load(s.slot); toast('Loaded', 'good'); this.close(); }), this.btn('Delete', async () => { await saves.deleteSlot(s.slot); await this.render(); })))),
      h('div.md-label', { style: 'margin-top:10px' }, 'Export / import'),
      h('div', { style: 'display:flex;gap:6px' },
        this.btn('Save now', async () => { const r = await saves.save('manual'); toast(`Saved v${r.version}`, 'good'); await this.render(); }),
        this.btn('Export JSON', () => { io.value = saves.exportJson(); void navigator.clipboard?.writeText(io.value).catch(() => undefined); toast('Copied to clipboard', 'good'); }),
        this.btn('Import', () => { saves.importJson(io.value); toast('Imported', 'good'); })),
      io,
      h('div', { style: 'margin-top:10px;text-align:right' }, this.btn('Close', () => this.close())),
    );
  }
}
