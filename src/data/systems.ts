import { dialogueFile } from '../sim/story-file';
import { type SystemDef, SystemFileError, networkProblems, parseSystem } from '../sim/system';
import firstLightTalk from './dialogue/first-light.json';
import lanternReachTalk from './dialogue/lantern-reach.json';
import theHushTalk from './dialogue/the-hush.json';
import firstLight from './first-light.json';
import lanternReach from './lantern-reach.json';
import theHush from './the-hush.json';

/** Where new pilots begin. */
export const HOME_SYSTEM = 'first-light';

/** Adds what is in a dialogue file to the system it was written for. Checks everything about both. */
export const withDialogue = (system: unknown, dialogue: unknown): SystemDef => {
  const def = parseSystem(system);
  const read = dialogueFile.safeParse(dialogue);
  if (!read.success) throw new SystemFileError(read.error.issues.map((i) => `dialogue, ${i.path.join('.') || 'file'}: ${i.message}`));
  const { people, conversations, stories, system: meantFor } = read.data;
  if (meantFor !== def.id) throw new SystemFileError([`this dialogue was written for ${meantFor}, not ${def.id}`]);
  return parseSystem({
    ...def,
    people: [...def.people, ...people], conversations: [...def.conversations, ...conversations], stories: [...def.stories, ...stories],
  });
};

/** The files of every system that ships with the game, unchecked. */
export const FILES: { system: { id: string }; dialogue: unknown }[] = [
  { system: firstLight, dialogue: firstLightTalk },
  { system: lanternReach, dialogue: lanternReachTalk },
  { system: theHush, dialogue: theHushTalk },
];

/** Every system that ships with the game, checked and linked. */
export const loadSystems = (): SystemDef[] => {
  const systems = FILES.map(({ system, dialogue }) => withDialogue(system, dialogue));
  const problems = networkProblems(systems);
  if (problems.length > 0) throw new SystemFileError(problems);
  return systems;
};
