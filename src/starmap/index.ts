import { registerSaveable } from '../save';
import { StarMap } from './StarMap';

export * from './types';
export * from './sector';
export { StarMap, stubHandlers, rollEncounter, type TravelHandlers } from './StarMap';
export { MapScreen } from './MapScreen';

/** The crew's sector map. Saved under 'starmap' with the world save. */
export const starmap = new StarMap();
registerSaveable('starmap', () => starmap.getState(), (s) => starmap.setState(s));
