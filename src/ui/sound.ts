import { assets } from '../core/Assets';
import { settings } from './settings';

/**
 * UI sounds from Kenney Interface Sounds / UI Audio. Looks up manifest ids tagged `ui-sound`
 * whose id contains the name (click, confirm, error, open, close, toggle). Silent if missing.
 */
const cache = new Map<string, string | null>();
const KEYWORDS: Record<string, string[]> = {
  click: ['click', 'tick', 'select'],
  confirm: ['confirmation', 'confirm', 'success'],
  error: ['error', 'wrong', 'fail'],
  open: ['open', 'maximize', 'switch'],
  close: ['close', 'minimize', 'back'],
  toggle: ['toggle', 'switch', 'click'],
  alarm: ['alarm', 'warning', 'alert'],
};

function resolve(name: string): string | null {
  if (cache.has(name)) return cache.get(name)!;
  const ids = [...assets.find({ tag: 'ui-sound' }), ...assets.find({ type: 'audio' })];
  const keys = KEYWORDS[name] ?? [name];
  let found: string | null = null;
  for (const k of keys) {
    found = ids.find((id) => id.toLowerCase().includes(k)) ?? null;
    if (found) break;
  }
  const url = found ? assets.url(found) : null;
  cache.set(name, url);
  return url;
}

export function uiSound(name: string): void {
  const url = resolve(name);
  if (!url) return;
  const a = new Audio(url);
  a.volume = settings.value.masterVolume * settings.value.uiVolume;
  void a.play().catch(() => undefined);
}
