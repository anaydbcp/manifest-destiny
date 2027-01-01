import { bus } from '../core/EventBus';
import { h, uiRoot } from './dom';
import { injectStyles } from './styles';
import { ProgressBar } from './widgets';
import { uiSound } from './sound';
import type { ObjectiveStageView } from './events';
import './events';

/**
 * Objective side panel: planet name, current stage and its tasks with counters, finished
 * stages, planet progress. Only the current stage is shown; stages reveal one at a time.
 * Driven by `ui:objectiveChain` (full state) and `ui:objectiveProgress` (one counter).
 */
export class ObjectivePanel {
  readonly el: HTMLDivElement;
  private title = h('h3');
  private chain = h('div.md-label');
  private progress = new ProgressBar('#5ef08a', 6);
  private stageBox = h('div');
  private pastBox = h('div');
  private stage: ObjectiveStageView | null = null;
  private stageId: string | null = null;
  private offs: Array<() => void> = [];

  constructor() {
    injectStyles();
    this.el = h('div.md-obj.md-panel', null, this.title, this.chain, this.progress.el, this.stageBox, this.pastBox);
    this.el.style.display = 'none';
    this.offs.push(
      bus.on('ui:objectiveChain', (c) => {
        this.el.style.display = '';
        this.title.textContent = c.planet;
        this.chain.textContent = c.chainName;
        this.progress.set(c.progress, 1, `${Math.round(c.progress * 100)}%`);
        if (c.current && c.current.id !== this.stageId) uiSound('open');
        this.stage = c.current ? structuredClone(c.current) : null;
        this.stageId = c.current?.id ?? null;
        this.renderStage();
        this.pastBox.replaceChildren(...c.done.slice(-4).map((d) => h('div.past', null, d.title)));
      }),
      bus.on('ui:objectiveProgress', ({ taskId, have }) => {
        const t = this.stage?.tasks.find((x) => x.id === taskId);
        if (!t) return;
        const wasDone = t.have >= t.need;
        t.have = have;
        if (!wasDone && t.have >= t.need) uiSound('confirm');
        this.renderStage();
      }),
    );
  }

  mount(parent: HTMLElement = uiRoot()): this {
    parent.appendChild(this.el);
    return this;
  }

  private renderStage(): void {
    const s = this.stage;
    if (!s) {
      this.stageBox.replaceChildren(h('div.reveal', null, 'Planet secured.'));
      return;
    }
    this.stageBox.replaceChildren(
      h('div.stage', null, s.title),
      ...(s.reveal ? [h('div.reveal', null, s.reveal)] : []),
      ...s.tasks.map((t) => {
        const row = h('div.task', null, h('span', null, t.label), h('span', null, t.need > 1 ? `${Math.min(t.have, t.need)} / ${t.need}` : t.have >= t.need ? '✓' : ''));
        if (t.have >= t.need) row.classList.add('done');
        return row;
      }),
    );
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.el.remove();
  }
}
