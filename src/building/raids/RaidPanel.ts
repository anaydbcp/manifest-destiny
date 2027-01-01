import { bus } from '../../core/EventBus';
import { h, uiRoot } from '../../ui/dom';
import { injectStyles } from '../../ui/styles';
import type { RaidDirector } from './RaidDirector';
import type { RaidChallenge } from './types';

/**
 * Raid controls for the host: a form to challenge another world by join code, the status of
 * that challenge, and the accept/decline prompt when another crew challenges this world.
 */
export class RaidPanel {
  readonly el: HTMLDivElement;
  private status = h<'div'>('div');
  private prompt = h<'div'>('div');
  private offs: Array<() => void> = [];

  constructor(private raids: RaidDirector) {
    injectStyles();
    const code = h<'input'>('input', { placeholder: 'Their join code', maxlength: '6' });
    const crew = h<'input'>('input', { type: 'number', min: '1', max: '5', value: '2' });
    crew.style.width = '48px';
    const go = h<'button'>('button', null, 'Challenge');
    go.onclick = () => {
      this.status.textContent = 'Sending challenge…';
      this.raids.challenge(code.value.trim().toUpperCase(), Number(crew.value) || 1).catch((e: Error) => (this.status.textContent = e.message));
    };
    this.el = h<'div'>('div.md-panel', null, h('b', null, 'Colony raid'), h('div', null, code, ' crew ', crew, ' ', go), this.status, this.prompt);
    Object.assign(this.el.style, { position: 'fixed', right: '12px', top: '12px', width: '280px', padding: '10px', zIndex: '25', font: '13px system-ui, sans-serif', color: '#e6f1ff', pointerEvents: 'auto' });
    for (const c of this.el.children) (c as HTMLElement).style.margin = '4px 0';
    uiRoot().appendChild(this.el);
    this.offs.push(
      bus.on('raids:challengeStatus', ({ raid }) => (this.status.textContent = statusLine(raid))),
      bus.on('raids:challenged', ({ raid }) => this.showPrompt(raid)),
      bus.on('raids:started', ({ endsIn }) => (this.status.textContent = `Raid on your colony! ${Math.round(endsIn / 60)} minutes to hold the core.`)),
      bus.on('raids:ended', ({ outcome, loot }) => (this.status.textContent = `Raid over: ${outcome === 'fallen' ? 'the colony fell' : 'defended'}. Raiders took ${lootLine(loot)}.`)),
      bus.on('raids:lootReturned', ({ items }) => (this.status.textContent = `Back home with ${lootLine(items)}.`)),
      bus.on('raids:error', ({ message }) => (this.status.textContent = message)),
    );
  }

  private showPrompt(raid: RaidChallenge): void {
    const yes = h<'button'>('button', null, 'Accept');
    const no = h<'button'>('button', null, 'Decline');
    const clear = () => this.prompt.replaceChildren();
    yes.onclick = () => {
      clear();
      this.raids.accept(raid.id).then(() => (this.status.textContent = `Accepted. ${raid.fromName} is on the way.`)).catch((e: Error) => (this.status.textContent = e.message));
    };
    no.onclick = () => {
      clear();
      void this.raids.decline(raid.id);
    };
    this.prompt.replaceChildren(h('div', null, `${raid.fromName} (${raid.crew} raiders) wants to raid your colony. Raiders can take a share of stored materials, never gear.`), yes, ' ', no);
  }

  dispose(): void {
    this.offs.forEach((o) => o());
    this.el.remove();
  }
}

function statusLine(r: RaidChallenge): string {
  switch (r.status) {
    case 'pending': return 'Waiting for their host to answer…';
    case 'accepted': return 'Accepted! Moving your crew to their world.';
    case 'declined': return 'They declined the raid.';
    case 'expired': return 'No answer in time.';
    default: return `Raid ${r.status}.`;
  }
}

function lootLine(l: Record<string, number>): string {
  const parts = Object.entries(l).map(([k, n]) => `${n} ${k.replace(/^\w+\./, '')}`);
  return parts.length ? parts.join(', ') : 'nothing';
}
