import { registerSaveable } from '../save';
import { ColonyManager } from './ColonyManager';

export * from './types';
export { Colony } from './Colony';
export { ColonyManager } from './ColonyManager';
export { ColonyView } from './ColonyView';

/** The crew's colonies. Saved under 'colonies' with the world save. */
export const colonies = new ColonyManager();
registerSaveable('colonies', () => colonies.getState(), (s) => colonies.setState(s));
