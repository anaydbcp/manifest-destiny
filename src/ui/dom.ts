/** Tiny DOM helper: h('div.md-panel', { style }, children). */
export function h<K extends keyof HTMLElementTagNameMap = 'div'>(
  sel: string,
  attrs: Partial<Record<string, string>> | null = null,
  ...children: Array<Node | string | null | undefined>
): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = sel.split('.');
  const el = document.createElement(tag || 'div') as HTMLElementTagNameMap[K];
  if (classes.length) el.className = classes.join(' ');
  if (attrs) for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  for (const c of children) if (c != null) el.append(c);
  return el;
}

export function uiRoot(): HTMLElement {
  let root = document.getElementById('md-ui');
  if (!root) {
    root = h('div.md-ui', { id: 'md-ui' });
    (document.getElementById('ui') ?? document.body).appendChild(root);
  }
  return root;
}
