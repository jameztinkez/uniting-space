import { dialogueFile } from '../sim/story-file';
import { type SystemDef, SystemFileError, networkProblems, parseSystem } from '../sim/system';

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

const systemFiles = import.meta.glob<{ id: string }>('./*.json', { eager: true, import: 'default' });
const dialogueFiles = import.meta.glob<{ system: string }>('./dialogue/*.json', { eager: true, import: 'default' });
/** The order they are found in by somebody taking the shortest way through. New files go on the end. */
const ORDER = ['first-light', 'lantern-reach', 'the-hush', 'the-orchard', 'the-foundry', 'the-narrows', 'long-winter', 'the-menagerie', 'the-quarrel', 'evensong', 'fairweather', 'lotus-rise', 'long-count', 'the-tangle', 'last-ember', 'armistice', 'the-pieces', 'welcome-home', 'the-toy-box', 'the-sleeper', 'half-light', 'the-long-second', 'second-glance', 'the-deep-end', 'stadium', 'youw-velkome', 'leo', 'vrindavan'];
const rank = (id: string): number => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);

/** The files of every system that ships with the game, unchecked. */
export const FILES: { system: { id: string }; dialogue: unknown }[] = Object.values(systemFiles)
  .sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id))
  .map((system) => ({ system, dialogue: Object.values(dialogueFiles).find((d) => d.system === system.id) }));

/** Every system that ships with the game, checked and linked. */
export const loadSystems = (): SystemDef[] => {
  const systems = FILES.map(({ system, dialogue }) => (dialogue ? withDialogue(system, dialogue) : parseSystem(system)));
  const problems = networkProblems(systems);
  if (problems.length > 0) throw new SystemFileError(problems);
  return systems;
};
