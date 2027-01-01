/** Sci-fi HUD styling. Kenney UI Pack Sci-Fi panel textures can be set with `setPanelTexture(url)`. */
const CSS = `
:root { --md-accent:#4fd1ff; --md-good:#5ef08a; --md-warn:#ffd23f; --md-bad:#ff5a5a; --md-panel:rgba(8,14,26,0.72); --md-edge:rgba(79,209,255,0.45); --md-text:#e6f1ff; --md-font: 'Segoe UI', system-ui, sans-serif; }
.md-ui { position:fixed; inset:0; pointer-events:none; font-family:var(--md-font); color:var(--md-text); user-select:none; z-index:10; }
.md-ui * { box-sizing:border-box; }
.md-panel { background:var(--md-panel); border:1px solid var(--md-edge); border-radius:6px; padding:8px 10px; box-shadow:0 0 12px rgba(79,209,255,0.15); }
.md-panel.tex { border-image: var(--md-panel-tex) 12 fill / 12px stretch; background:none; border-radius:0; }
.md-bar { position:relative; height:10px; background:rgba(255,255,255,0.08); border-radius:3px; overflow:hidden; }
.md-bar > i { position:absolute; inset:0 auto 0 0; width:0; background:var(--md-accent); transition:width .15s; }
.md-bar > b { position:absolute; inset:0; font-size:9px; line-height:10px; text-align:center; font-weight:600; text-shadow:0 1px 1px #000; }
.md-label { font-size:11px; letter-spacing:.08em; text-transform:uppercase; opacity:.8; }
.md-vitals { position:absolute; left:20px; bottom:20px; width:260px; display:flex; flex-direction:column; gap:5px; }
.md-ammo { position:absolute; right:24px; bottom:20px; text-align:right; }
.md-ammo .mag { font-size:40px; font-weight:700; line-height:1; }
.md-ammo .res { font-size:16px; opacity:.7; }
.md-ammo .gun { font-size:12px; opacity:.8; letter-spacing:.1em; text-transform:uppercase; }
.md-cross { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:28px; height:28px; display:flex; align-items:center; justify-content:center; }
.md-cross img { width:100%; height:100%; image-rendering:pixelated; }
.md-hit { position:absolute; left:50%; top:50%; width:26px; height:26px; transform:translate(-50%,-50%); opacity:0; transition:opacity .2s; color:#fff; }
.md-hit.kill { color:var(--md-bad); }
.md-hit svg { width:100%; height:100%; }
.md-team { position:absolute; left:20px; top:20px; display:flex; flex-direction:column; gap:6px; width:190px; }
.md-team .mate { display:flex; flex-direction:column; gap:2px; font-size:12px; }
.md-team .mate.downed .md-bar > i { background:var(--md-bad); animation: md-blink 0.8s infinite; }
.md-feed { position:absolute; right:20px; top:20px; display:flex; flex-direction:column; gap:4px; align-items:flex-end; font-size:13px; }
.md-feed div { background:var(--md-panel); padding:3px 8px; border-radius:4px; animation: md-in .2s; }
.md-feed .ff { color:var(--md-warn); }
.md-pings { position:absolute; inset:0; }
.md-ping { position:absolute; transform:translate(-50%,-100%); font-size:11px; text-align:center; text-shadow:0 1px 2px #000; }
.md-ping::after { content:'◆'; display:block; font-size:18px; color:var(--c,var(--md-warn)); }
.md-obj { position:absolute; right:20px; top:40%; width:270px; transform:translateY(-50%); display:flex; flex-direction:column; gap:6px; }
.md-obj h3 { margin:0; font-size:15px; letter-spacing:.12em; text-transform:uppercase; }
.md-obj .stage { font-weight:600; font-size:14px; color:var(--md-accent); }
.md-obj .reveal { font-size:12px; font-style:italic; opacity:.8; }
.md-obj .task { display:flex; justify-content:space-between; font-size:13px; }
.md-obj .task.done { color:var(--md-good); text-decoration:line-through; opacity:.7; }
.md-obj .past { font-size:11px; opacity:.55; }
.md-obj .past::before { content:'✓ '; color:var(--md-good); }
.md-goon { position:absolute; left:50%; top:18px; transform:translateX(-50%) translateY(-140%); width:min(560px,70vw); text-align:center; transition:transform .35s cubic-bezier(.2,1.4,.4,1); }
.md-goon.on { transform:translateX(-50%) translateY(0); }
.md-goon .title { font-size:30px; font-weight:900; letter-spacing:.25em; color:#b6ff3b; text-shadow:0 0 14px rgba(140,255,40,.7), 0 2px 0 #163; }
.md-goon .md-bar { height:16px; border:1px solid rgba(182,255,59,.6); }
.md-goon .md-bar > i { background:linear-gradient(90deg,#4bd32a,#b6ff3b); transition:width .25s; }
.md-goon .sub { font-size:14px; margin-top:4px; opacity:.9; }
.md-goon .cleared { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font-size:40px; font-weight:900; letter-spacing:.3em; color:var(--md-good); opacity:0; text-shadow:0 0 20px rgba(94,240,138,.9); pointer-events:none; }
.md-goon .cleared.flash { animation: md-cleared 1.6s ease-out; }
.md-toasts { position:absolute; left:50%; top:30%; transform:translateX(-50%); display:flex; flex-direction:column; gap:6px; align-items:center; }
.md-toast { background:var(--md-panel); border-left:3px solid var(--md-accent); padding:6px 14px; font-size:14px; animation: md-in .2s; transition:opacity .4s; }
.md-toast.good { border-color:var(--md-good); } .md-toast.warn { border-color:var(--md-warn); } .md-toast.bad { border-color:var(--md-bad); }
.md-prompt { position:absolute; left:50%; top:62%; transform:translateX(-50%); display:flex; gap:8px; align-items:center; font-size:14px; }
.md-key { display:inline-block; min-width:24px; padding:2px 6px; border:1px solid var(--md-text); border-radius:4px; text-align:center; font-weight:700; font-size:12px; background:rgba(0,0,0,.4); }
.md-timing { position:relative; width:260px; height:18px; background:rgba(255,255,255,.08); border:1px solid var(--md-edge); }
.md-timing .zone { position:absolute; top:0; bottom:0; background:rgba(94,240,138,.5); }
.md-timing .needle { position:absolute; top:-3px; bottom:-3px; width:3px; background:#fff; }
.md-menu { position:absolute; inset:0; background:rgba(3,6,12,.75); display:none; align-items:center; justify-content:center; pointer-events:auto; }
.md-menu.open { display:flex; }
.md-menu .md-panel { width:min(520px,90vw); max-height:85vh; overflow:auto; padding:18px 22px; }
.md-menu h2 { margin:0 0 12px; letter-spacing:.2em; font-size:18px; }
.md-menu .row { display:flex; align-items:center; justify-content:space-between; gap:10px; margin:6px 0; font-size:13px; }
.md-menu .row input[type=range] { width:180px; }
.md-menu button { pointer-events:auto; background:transparent; color:var(--md-text); border:1px solid var(--md-edge); border-radius:4px; padding:6px 14px; cursor:pointer; font:inherit; }
.md-menu button:hover { background:rgba(79,209,255,.15); }
.md-menu button.primary { background:var(--md-accent); color:#05060a; border-color:var(--md-accent); font-weight:700; }
.md-menu .keys button { min-width:90px; padding:3px 8px; font-size:12px; }
.md-menu .tabs { display:flex; gap:6px; margin-bottom:10px; }
.md-menu .tabs button.on { background:rgba(79,209,255,.25); }
.md-menu .host-only { opacity:.45; }
@keyframes md-in { from { opacity:0; transform:translateY(-4px); } }
@keyframes md-blink { 50% { opacity:.35; } }
@keyframes md-cleared { 0% { opacity:0; transform:scale(.6); } 15% { opacity:1; transform:scale(1.1); } 70% { opacity:1; transform:scale(1); } 100% { opacity:0; } }
`;

let injected = false;
export function injectStyles(): void {
  if (injected) return;
  injected = true;
  const el = document.createElement('style');
  el.id = 'md-ui-styles';
  el.textContent = CSS;
  document.head.appendChild(el);
}

/** Use a Kenney UI Pack Sci-Fi 9-slice panel image for `.md-panel.tex`. */
export function setPanelTexture(url: string): void {
  document.documentElement.style.setProperty('--md-panel-tex', `url("${url}")`);
}
