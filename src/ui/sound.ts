import { audio, type Cue } from '../audio';

/** UI sound by short name (click, confirm, error, open, close, toggle, alarm, tick, ping, pickup, reveal, hover).
 *  Plays through the audio manager's UI bus (Kenney Interface Sounds and UI Audio). */
export function uiSound(name: string): void {
  const cue = `ui.${name}` as Cue;
  audio.play(cue);
}
