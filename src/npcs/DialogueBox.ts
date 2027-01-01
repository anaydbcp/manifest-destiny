/** Subtitle and choice box at the bottom of the screen (DOM). Number keys pick options. */
export class DialogueBox {
  private el: HTMLDivElement | null = null;
  private options: Array<{ label: string; run: () => void | Promise<void> }> = [];

  show(speaker: string, text: string, options: Array<{ label: string; run: () => void | Promise<void> }>): void {
    if (!this.el) {
      this.el = document.createElement('div');
      Object.assign(this.el.style, {
        position: 'fixed', left: '50%', bottom: '90px', transform: 'translateX(-50%)', width: 'min(640px, 90vw)',
        background: 'rgba(10,14,24,0.88)', border: '1px solid #4fd1ff', borderRadius: '8px', padding: '12px 16px',
        color: '#e6f1ff', font: '15px system-ui, sans-serif', zIndex: '30', pointerEvents: 'none',
      });
      (document.getElementById('ui') ?? document.body).appendChild(this.el);
    }
    this.options = options;
    this.el.replaceChildren();
    const who = document.createElement('div');
    who.textContent = speaker;
    Object.assign(who.style, { color: '#ffd34f', fontWeight: 'bold', marginBottom: '4px' });
    const line = document.createElement('div');
    line.textContent = text;
    this.el.append(who, line);
    options.forEach((o, i) => {
      const d = document.createElement('div');
      d.textContent = `${i + 1}. ${o.label}`;
      Object.assign(d.style, { marginTop: '4px', color: '#9fb4d8' });
      this.el!.appendChild(d);
    });
  }

  pick(i: number): void {
    const o = this.options[i];
    if (o) void o.run();
  }

  hide(): void {
    this.el?.remove();
    this.el = null;
    this.options = [];
  }
}
