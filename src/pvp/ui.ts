import { bus } from '../core/EventBus';
import { h, uiRoot } from '../ui/dom';
import { injectStyles } from '../ui/styles';
import type { Match } from './Match';
import type { MatchResult, PvpMode } from './types';

const MODE_NAMES: Record<PvpMode, string> = { ships: 'Crew vs crew (ships)', 'arena-ffa': 'Arena: free-for-all', 'arena-teams': 'Arena: teams' };

function panel(): HTMLDivElement {
  injectStyles();
  const el = h<'div'>('div.md-panel');
  Object.assign(el.style, { position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', minWidth: '320px', padding: '16px', zIndex: '30', font: '14px system-ui, sans-serif', color: '#e6f1ff', pointerEvents: 'auto' });
  uiRoot().appendChild(el);
  return el;
}

/** Host's lobby: mode, loadout, goon drops, start. Clients see the same panel read-only. */
export class PvpLobby {
  readonly el = panel();
  constructor(private match: Match, private isHost: () => boolean, private onStart: () => void) {
    this.render();
  }
  render(): void {
    const m = this.match;
    const host = this.isHost();
    const rows: HTMLElement[] = [h('h3', null, 'PvP lobby')];
    const mode = h<'select'>('select');
    for (const k of Object.keys(MODE_NAMES) as PvpMode[]) {
      const o = h<'option'>('option', { value: k }, MODE_NAMES[k]);
      if (k === m.config.mode) o.selected = true;
      mode.append(o);
    }
    mode.disabled = !host;
    mode.onchange = () => {
      m.setMode(mode.value as PvpMode);
      this.render();
    };
    rows.push(mode);
    if (m.config.mode !== 'ships') {
      const lo = h<'button'>('button', null, `Loadout: ${m.config.loadout === 'own' ? 'own gear' : 'equal loadouts'}`);
      lo.disabled = !host;
      lo.onclick = () => {
        m.setMode(m.config.mode, { loadout: m.config.loadout === 'own' ? 'equal' : 'own', goonDrops: m.config.goonDrops });
        this.render();
      };
      const gd = h<'button'>('button', null, `Goon drop-ins: ${m.config.goonDrops ? 'on' : 'off'}`);
      gd.disabled = !host;
      gd.onclick = () => {
        m.setMode(m.config.mode, { goonDrops: !m.config.goonDrops, loadout: m.config.loadout });
        this.render();
      };
      rows.push(lo, gd);
    }
    rows.push(h('div', null, `${m.config.roundSeconds / 60} min rounds, first to ${m.config.scoreLimit}. No gear is lost in PvP.`));
    for (const p of m.players) rows.push(h('div', null, `${p.name}${m.config.mode === 'arena-ffa' ? '' : ` · ${p.team}`}`));
    const start = h<'button'>('button', null, host ? 'Start match' : 'Waiting for host');
    start.disabled = !host || m.players.length < 2;
    start.onclick = () => this.onStart();
    rows.push(start);
    for (const r of rows) Object.assign(r.style, { display: 'block', margin: '6px 0' });
    this.el.replaceChildren(...rows);
  }
  show(v: boolean): void {
    this.el.style.display = v ? 'block' : 'none';
    if (v) this.render();
  }
  dispose(): void {
    this.el.remove();
  }
}

/** Top bar: time left and score. */
export class PvpHud {
  readonly el = h<'div'>('div');
  private offs: Array<() => void> = [];
  constructor(private match: Match) {
    Object.assign(this.el.style, { position: 'fixed', top: '10px', left: '50%', transform: 'translateX(-50%)', font: 'bold 16px system-ui, sans-serif', color: '#fff', textShadow: '0 1px 3px #000', pointerEvents: 'none', zIndex: '25' });
    uiRoot().appendChild(this.el);
    this.offs.push(bus.on('pvp:score', () => this.render()), bus.on('pvp:tick', () => this.render()), bus.on('pvp:phase', () => this.render()));
  }
  render(): void {
    const m = this.match;
    if (m.phase === 'lobby' || m.phase === 'results') {
      this.el.textContent = '';
      return;
    }
    if (m.phase === 'countdown') {
      this.el.textContent = `Starting in ${Math.ceil(m.countdown)}`;
      return;
    }
    const t = Math.ceil(m.timeLeft);
    const clock = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    const score = m.config.mode === 'arena-ffa'
      ? m.players.map((p) => `${p.name} ${m.score[p.id] ?? 0}`).join(' · ')
      : `Red ${m.score.red ?? 0}  ·  Blue ${m.score.blue ?? 0}`;
    this.el.textContent = `${clock}   ${score}`;
  }
  dispose(): void {
    this.offs.forEach((o) => o());
    this.el.remove();
  }
}

/** End-of-round results: winner, standings and each player's kills and deaths. */
export class ResultsScreen {
  readonly el = panel();
  constructor(result: MatchResult, onClose: () => void) {
    const win = result.winner ? result.standings.find((s) => s.id === result.winner)?.name ?? result.winner : 'Draw';
    const table = h<'table'>('table');
    table.append(h('tr', null, h('th', null, 'Player'), h('th', null, 'Kills'), h('th', null, 'Deaths')));
    for (const p of [...result.players].sort((a, b) => b.kills - a.kills))
      table.append(h('tr', null, h('td', null, `${p.name}${result.mode === 'arena-ffa' ? '' : ` (${p.team})`}`), h('td', null, String(p.kills)), h('td', null, String(p.deaths))));
    table.querySelectorAll('td,th').forEach((c) => ((c as HTMLElement).style.padding = '2px 10px'));
    const close = h<'button'>('button', null, 'Back to lobby');
    close.onclick = () => {
      this.el.remove();
      onClose();
    };
    const rows = [
      h('h3', null, result.winner ? `${win} wins` : 'Draw'),
      h('div', null, `${MODE_NAMES[result.mode]} · ${result.reason === 'scoreLimit' ? 'score limit' : result.reason === 'time' ? 'time up' : 'ended by host'} · ${Math.floor(result.seconds / 60)}:${String(result.seconds % 60).padStart(2, '0')}`),
      h('div', null, result.standings.map((s) => `${s.name} ${s.score}`).join('  ·  ')),
      table,
      h('div', null, 'No gear was lost.'),
      close,
    ];
    for (const r of rows) Object.assign(r.style, { margin: '6px 0' });
    this.el.replaceChildren(...rows);
  }
}
