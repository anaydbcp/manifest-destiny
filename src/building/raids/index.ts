import { colonies } from '../index';
import { RaidDirector } from './RaidDirector';

export * from './types';
export { RaidApi } from './api';
export { RaidDirector, type RaidNet } from './RaidDirector';
export { RaidPanel } from './RaidPanel';

/** Raids between hosts for the crew's colonies. Call `raids.attach()` once connected. */
export const raids = new RaidDirector(colonies);
