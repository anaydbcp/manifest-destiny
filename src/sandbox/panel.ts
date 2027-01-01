import type { PlayerAnim } from '../player';
import type { PieceKind } from '../building';
import type { ActorType } from '../space/actors';
import type { NativePeople } from '../factions';
import { AREA_LIST, type Area, type AreaId } from './areas';
import type { SandboxScene } from './SandboxScene';

const CSS = `
#sandbox-panel { position: fixed; top: 10px; right: 10px; width: 300px; max-height: calc(100vh - 20px); overflow-y: auto; z-index: 50;
  background: rgba(8, 12, 24, 0.88); color: #e6f1ff; font: 12px/1.4 ui-monospace, Menlo, monospace; border: 1px solid #2b3b5a;
  border-radius: 8px; padding: 10px; pointer-events: auto; box-shadow: 0 6px 24px rgba(0,0,0,0.5); }
#sandbox-panel h3 { margin: 10px 0 4px; font-size: 11px; letter-spacing: 0.12em; color: #ffd34f; text-transform: uppercase; }
#sandbox-panel h3:first-child { margin-top: 0; }
#sandbox-panel select, #sandbox-panel button, #sandbox-panel input[type=range] { width: 100%; box-sizing: border-box; margin: 2px 0; }
#sandbox-panel select, #sandbox-panel button { background: #15203a; color: #e6f1ff; border: 1px solid #2f4470; border-radius: 4px; padding: 4px 6px; font: inherit; cursor: pointer; }
#sandbox-panel button:hover { background: #1f2f55; }
#sandbox-panel .row { display: flex; gap: 4px; }
#sandbox-panel .row > * { flex: 1; }
#sandbox-panel label { display: flex; align-items: center; gap: 6px; cursor: pointer; }
#sandbox-panel .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0 8px; }
#sandbox-panel .status { color: #8fb3e0; margin-top: 6px; white-space: pre-wrap; }
#sandbox-stats { position: fixed; left: 10px; top: 10px; z-index: 50; pointer-events: none; color: #e6f1ff; font: 12px/1.4 ui-monospace, monospace;
  text-shadow: 0 1px 2px #000; white-space: pre; }
#sandbox-help { position: fixed; left: 10px; bottom: 10px; z-index: 50; pointer-events: none; color: #c8d6ea; font: 12px/1.4 ui-monospace, monospace; text-shadow: 0 1px 2px #000; white-space: pre; }
`;

const ANIMS: PlayerAnim[] = ['idle', 'walk', 'run', 'jump', 'fall', 'crouch', 'crouchWalk', 'dodge', 'aim', 'downed', 'revive', 'jetpack', 'climb'];

/** DOM side panel for the sandbox: teleport, spawn, toggles. Tab shows or hides it. */
export class SandboxPanel {
  readonly el = document.createElement('div');
  private stats = document.createElement('div');
  private help = document.createElement('div');
  private style = document.createElement('style');
  private status!: HTMLDivElement;
  private spots!: HTMLSelectElement;
  private weather!: HTMLSelectElement;
  private mode!: HTMLButtonElement;
  private clipOut!: HTMLSpanElement;
  visible = true;

  constructor(private sb: SandboxScene) {
    this.el.id = 'sandbox-panel';
    this.stats.id = 'sandbox-stats';
    this.help.id = 'sandbox-help';
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    const host = document.getElementById('ui') ?? document.body;
    host.append(this.el, this.stats, this.help);
    this.help.textContent = 'Click to look · WASD move · Space/C up/down (fly) · Shift fast · [ ] fly speed\nG walk/fly · N random spot · Tab panel · V shoulder';
    this.build();
  }

  private h(title: string): void {
    const h = document.createElement('h3');
    h.textContent = title;
    this.el.appendChild(h);
  }

  private select(options: Array<{ value: string; label: string }>, onChange?: (v: string) => void, parent: HTMLElement = this.el): HTMLSelectElement {
    const s = document.createElement('select');
    for (const o of options) {
      const opt = document.createElement('option');
      opt.value = o.value;
      opt.textContent = o.label;
      s.appendChild(opt);
    }
    if (onChange) s.addEventListener('change', () => onChange(s.value));
    parent.appendChild(s);
    return s;
  }

  private button(label: string, onClick: () => void, parent: HTMLElement = this.el): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    parent.appendChild(b);
    return b;
  }

  private row(): HTMLDivElement {
    const r = document.createElement('div');
    r.className = 'row';
    this.el.appendChild(r);
    return r;
  }

  private check(label: string, value: boolean, onChange: (v: boolean) => void, parent: HTMLElement): void {
    const l = document.createElement('label');
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.checked = value;
    c.addEventListener('change', () => onChange(c.checked));
    l.append(c, document.createTextNode(label));
    parent.appendChild(l);
  }

  private slider(label: string, min: number, max: number, step: number, value: number, onInput: (v: number) => void): void {
    const l = document.createElement('div');
    l.textContent = label;
    const r = document.createElement('input');
    r.type = 'range';
    r.min = String(min);
    r.max = String(max);
    r.step = String(step);
    r.value = String(value);
    r.addEventListener('input', () => onInput(Number(r.value)));
    this.el.append(l, r);
  }

  private build(): void {
    const sb = this.sb;
    const c = sb.catalog;

    this.h('Go to');
    this.select(AREA_LIST.map((a) => ({ value: a.id, label: a.label })), (v) => void sb.goto(v as AreaId)).value = sb.areaId;
    this.spots = this.select([], (v) => {
      const s = sb.area?.spots.find((x) => x.id === v);
      if (s) sb.gotoSpot(s);
    });
    const r0 = this.row();
    this.mode = this.button('Mode: fly', () => sb.setMode(sb.mode === 'fly' ? 'walk' : 'fly'), r0);
    this.button('New seed', () => { sb.seed = Math.floor(Math.random() * 1e6); void sb.goto(sb.areaId); }, r0);

    this.h('Spawn in front of you');
    const enemySel = this.select([...c.enemies, ...c.goons, ...c.bosses].map((d) => ({ value: d.id, label: `${d.name ?? d.id} (${d.faction ?? '?'})` })));
    this.button('Spawn enemy / goon / boss', () => sb.spawnEnemy(enemySel.value));
    const npcSel = this.select(['veyari', 'kolm', 'aurek', 'authority'].map((p) => ({ value: p, label: `${p} village` })));
    this.button('Spawn village + NPCs', () => sb.spawnVillage(npcSel.value as NativePeople | 'authority'));
    const gunSel = this.select(c.guns.map((g) => ({ value: g.id, label: g.name })));
    this.button('Spawn gun', () => sb.spawnGun(gunSel.value));
    const shipSel = this.select([{ value: 'crew', label: 'Crew ship' }, ...c.ships.map((s) => ({ value: s.id, label: s.name }))]);
    this.button('Spawn ship', () => sb.spawnShip(shipSel.value as ActorType | 'crew'));
    const pieceSel = this.select(c.pieces.map((p) => ({ value: p.id, label: p.name })));
    this.button('Spawn building', () => sb.spawnBuilding(pieceSel.value as PieceKind));

    this.h('Characters and animation');
    const charSel = this.select(c.characters.map((id) => ({ value: id, label: id.split('.').pop() ?? id })));
    const animSel = this.select(ANIMS.map((a) => ({ value: a, label: `anim: ${a}` })), (v) => sb.setMannequinAnim(v as PlayerAnim));
    this.button('Spawn character', () => sb.spawnCharacter(charSel.value, animSel.value as PlayerAnim));
    const modelSel = this.select(c.animated.map((id) => ({ value: id, label: id.replace(/^quaternius-/, '') })));
    const r1 = this.row();
    this.button('Preview raw model', () => void sb.previewModel(modelSel.value).then((pv) => { if (pv) this.clipOut.textContent = pv.clips.length ? `1/${pv.clips.length} ${pv.clips[0]!.name}` : 'no clips'; }), r1);
    this.button('Next clip', () => (this.clipOut.textContent = sb.nextClip()), r1);
    this.clipOut = document.createElement('span');
    this.el.appendChild(this.clipOut);
    const r2 = this.row();
    this.button('Clear spawned', () => sb.clearSpawned(), r2);
    this.button('Clear enemies', () => sb.clearEnemies(), r2);

    this.h('World');
    this.slider('Time of day', 0, 1, 0.01, sb.settings.timeOfDay, (v) => { sb.settings.timeOfDay = v; sb.settings.cycle = false; });
    this.weather = this.select([], (v) => sb.applyWeather(v));
    this.button('GOON ATTACK', () => sb.goonAttack());
    const g = document.createElement('div');
    g.className = 'grid';
    this.el.appendChild(g);
    const s = sb.settings;
    this.check('Day cycle', s.cycle, (v) => (s.cycle = v), g);
    this.check('Enemy AI', s.ai, (v) => (s.ai = v), g);
    this.check('They see me', s.seeMe, (v) => sb.setSeeMe(v), g);
    this.check('Labels', s.labels, (v) => { s.labels = v; sb.applyRender(); }, g);

    this.h('Lighting');
    const g2 = document.createElement('div');
    g2.className = 'grid';
    this.el.appendChild(g2);
    this.check('Sun', s.sun, (v) => { s.sun = v; sb.applyRender(); }, g2);
    this.check('Shadows', s.shadows, (v) => { s.shadows = v; sb.applyRender(); }, g2);
    this.check('Bloom', s.bloom, (v) => { s.bloom = v; sb.applyRender(); }, g2);
    this.check('Outline all', s.outlines, (v) => { s.outlines = v; sb.applyRender(); }, g2);
    this.slider('Exposure', 0.3, 2.5, 0.05, s.exposure, (v) => { s.exposure = v; sb.applyRender(); });

    this.status = document.createElement('div');
    this.status.className = 'status';
    this.el.appendChild(this.status);
  }

  onArea(area: Area): void {
    this.spots.innerHTML = '';
    const first = document.createElement('option');
    first.textContent = `Spots in ${area.id} (${area.spots.length})`;
    first.value = '';
    this.spots.appendChild(first);
    for (const s of area.spots) {
      const o = document.createElement('option');
      o.value = s.id;
      o.textContent = s.label;
      this.spots.appendChild(o);
    }
    this.weather.innerHTML = '';
    for (const k of this.sb.weatherKinds()) {
      const o = document.createElement('option');
      o.value = k;
      o.textContent = `weather: ${k}`;
      this.weather.appendChild(o);
    }
    this.weather.value = this.sb.settings.weather;
    this.refresh();
  }

  refresh(): void {
    this.mode.textContent = `Mode: ${this.sb.mode} (G)`;
  }

  refreshStats(): void {
    this.stats.textContent = this.sb.stats();
  }

  setStatus(text: string): void {
    if (this.status) this.status.textContent = text;
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.el.style.display = v ? '' : 'none';
    this.stats.style.display = v ? '' : 'none';
    this.help.style.display = v ? '' : 'none';
  }

  toggle(): void {
    this.setVisible(!this.visible);
  }

  dispose(): void {
    this.el.remove();
    this.stats.remove();
    this.help.remove();
    this.style.remove();
  }
}
