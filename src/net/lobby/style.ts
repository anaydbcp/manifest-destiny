/** Plain styles for the lobby and the net HUD. ui/ restyles these later. */
export const LOBBY_CSS = `
.md-lobby { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: auto; }
.md-lobby-panel { min-width: 340px; max-width: 420px; padding: 24px 28px; background: rgba(8, 12, 24, 0.88); border: 1px solid #2a3550; border-radius: 8px; display: flex; flex-direction: column; gap: 14px; }
.md-lobby-panel h2 { margin: 0; letter-spacing: 0.2em; font-size: 18px; }
.md-lobby-msg { padding: 8px 10px; background: #3a1d24; border: 1px solid #7a3340; border-radius: 4px; }
.md-lobby-row { display: flex; gap: 8px; align-items: center; }
.md-lobby-row > span { min-width: 80px; color: #9fb0cc; }
.md-lobby input { flex: 1; padding: 8px 10px; background: #0d1424; color: #e6f1ff; border: 1px solid #2a3550; border-radius: 4px; font: inherit; }
.md-lobby-code-input { text-transform: uppercase; letter-spacing: 0.3em; }
.md-lobby-code { display: flex; gap: 12px; align-items: center; }
.md-lobby-code strong { font-size: 28px; letter-spacing: 0.3em; font-family: ui-monospace, monospace; }
.md-lobby-hint { color: #9fb0cc; font-size: 13px; }
.md-lobby-players { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.md-lobby-players li { display: flex; gap: 8px; align-items: center; padding: 6px 10px; background: #0d1424; border-radius: 4px; }
.md-badge { font-size: 11px; padding: 1px 6px; border-radius: 3px; background: #4fd1ff; color: #05060a; font-weight: 700; }
.md-badge.you { background: #8be08b; }
.md-btn { padding: 8px 16px; border: 0; border-radius: 4px; font: inherit; font-weight: 700; cursor: pointer; background: #4fd1ff; color: #05060a; }
.md-btn.secondary { background: #24304a; color: #e6f1ff; }
.md-btn.small { margin-left: auto; padding: 2px 8px; font-size: 12px; background: #5a2530; color: #ffd6dc; }
.md-net-hud { position: fixed; top: 10px; left: 10px; padding: 8px 12px; background: rgba(8, 12, 24, 0.7); border-radius: 6px; font-size: 13px; pointer-events: auto; display: flex; flex-direction: column; gap: 6px; }
.md-net-hud .md-btn { padding: 4px 10px; font-size: 12px; }
`;
