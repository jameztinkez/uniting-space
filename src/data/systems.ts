import { type SystemDef, SystemFileError, networkProblems, parseSystem } from '../sim/system';
import firstLight from './first-light.json';
import lanternReach from './lantern-reach.json';
import theHush from './the-hush.json';

/** Where new pilots begin. */
export const HOME_SYSTEM = 'first-light';

/** Every system that ships with the game, checked and linked. */
export const loadSystems = (): SystemDef[] => {
  const systems = [firstLight, lanternReach, theHush].map(parseSystem);
  const problems = networkProblems(systems);
  if (problems.length > 0) throw new SystemFileError(problems);
  return systems;
};
