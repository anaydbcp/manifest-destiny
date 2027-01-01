import { assets } from '../core/Assets';
import { bus } from '../core/EventBus';
import { settings } from './settings';
import { setPanelTexture } from './styles';

/** Okabe-Ito palette: tells apart for the common kinds of colour blindness. */
export const SAFE_COLORS = ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7', '#FFFFFF'];

/** Map any ping/team colour to the colorblind-safe palette (same input, same output). */
export function safeColor(color: string | undefined, index?: number): string {
  if (!settings.value.colorblindSafe) return color ?? SAFE_COLORS[0]!;
  if (index !== undefined) return SAFE_COLORS[index % SAFE_COLORS.length]!;
  if (!color) return SAFE_COLORS[0]!;
  let h = 0;
  for (const c of color.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return SAFE_COLORS[h % SAFE_COLORS.length]!;
}

const FONT_PATH = 'assets/third_party/kenney-ui-pack-sci-fi/font/Kenney_Future.ttf';
const FONT_NARROW_PATH = 'assets/third_party/kenney-ui-pack-sci-fi/font/Kenney_Future_Narrow.ttf';
const PANEL = 'kenney-ui-pack-sci-fi.extra.default.panel_glass_notches';

/**
 * One look for every screen: the Kenney UI Pack Sci-Fi glass panel and Kenney Future font on the
 * HUD, menus, goon meter, station panels, and the lobby (restyled from here, not in src/net/).
 */
const THEME_CSS = (font: string, narrow: string) => `
@font-face { font-family: 'Kenney Future'; src: url('${font}') format('truetype'); font-display: swap; }
@font-face { font-family: 'Kenney Future Narrow'; src: url('${narrow}') format('truetype'); font-display: swap; }
:root { --md-head: 'Kenney Future', var(--md-font); --md-narrow: 'Kenney Future Narrow', var(--md-font); --md-panel: rgba(6,12,24,0.78); }
.md-ui h2, .md-ui h3, .md-goon .title, .md-ammo .mag, .md-obj .stage, .md-lobby-panel h2, .md-lobby-code strong { font-family: var(--md-head); }
.md-label, .md-ammo .gun, .md-feed, .md-toast, .md-team .mate, .md-lobby-hint, .md-lobby-row > span { font-family: var(--md-narrow); letter-spacing: .06em; }
.md-panel, .md-lobby-panel, .md-net-hud, .md-menu .md-panel {
  background: var(--md-panel); border: 12px solid transparent; border-image: var(--md-panel-tex, none) 16 fill / 12px stretch;
  border-radius: 0; box-shadow: 0 0 18px rgba(79,209,255,0.18);
}
.md-lobby { font-family: var(--md-font); color: var(--md-text); background: radial-gradient(ellipse at center, rgba(14,28,52,0.55), rgba(3,6,12,0.85)); }
.md-lobby input { background: rgba(8,16,30,0.9); border: 1px solid var(--md-edge); border-radius: 2px; font-family: var(--md-narrow); }
.md-lobby-players li { background: rgba(79,209,255,0.08); border-left: 3px solid var(--md-accent); border-radius: 0; }
.md-btn, .md-menu button { font-family: var(--md-narrow); letter-spacing: .08em; text-transform: uppercase; border-radius: 2px; clip-path: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px); transition: filter .12s, transform .06s; }
.md-btn { background: var(--md-accent); color: #04101c; }
.md-btn.secondary { background: rgba(79,209,255,0.14); color: var(--md-text); box-shadow: inset 0 0 0 1px var(--md-edge); }
.md-btn:hover, .md-menu button:hover { filter: brightness(1.15); }
.md-btn:active, .md-menu button:active { transform: translateY(1px); }
.md-badge { border-radius: 0; font-family: var(--md-narrow); }
.md-bar { border-radius: 0; box-shadow: inset 0 0 0 1px rgba(79,209,255,0.25); }
.md-goon .md-bar { border-radius: 0; }
.md-toast { border-left-width: 4px; font-size: 13px; }
.md-key { font-family: var(--md-narrow); border-radius: 2px; border-color: var(--md-accent); color: var(--md-accent); }
.md-subs { position: fixed; left: 50%; bottom: 14%; transform: translateX(-50%); max-width: min(720px, 90vw); display: flex; flex-direction: column; gap: 4px; align-items: center; pointer-events: none; z-index: 40; }
.md-subs div { background: rgba(0,0,0,0.72); color: #fff; padding: 4px 12px; font: 16px/1.35 var(--md-font); text-align: center; animation: md-in .15s; transition: opacity .4s; }
.md-subs b { color: #F0E442; font-family: var(--md-narrow); margin-right: 6px; letter-spacing: .05em; }
`;

let installed = false;

/** Inject the theme once (ui/ calls this on import, so it also covers the lobby at boot). */
export function installTheme(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const base = import.meta.env.BASE_URL;
  const style = document.createElement('style');
  style.id = 'md-ui-theme';
  style.textContent = THEME_CSS(`${base}${FONT_PATH}`, `${base}${FONT_NARROW_PATH}`);
  // Added after any other style tag so it wins over the lobby's plain styles.
  const put = () => document.head.appendChild(style);
  put();
  // The lobby injects its own styles later; keep the theme last.
  new MutationObserver(() => {
    if (document.head.lastElementChild !== style) put();
  }).observe(document.head, { childList: true });
  const panel = () => setPanelTexture(assets.has(PANEL) ? assets.url(PANEL) : `${base}assets/third_party/kenney-ui-pack-sci-fi/png/Extra/Default/panel_glass_notches.png`);
  panel();
  bus.on('core:ready', panel);
}
