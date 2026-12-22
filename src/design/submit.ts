import { type PlanetFile, addPlanet, everything, fileText, newDraft, problemsIn } from './draft';
import type { SystemDef } from '../sim/system';

/** The largest file that can be sent in, in characters. */
export const LARGEST_FILE = 250_000;
const UNNAMED = /^(New [a-z ]+( \d+)?|My System|First (Planet|Station)|Home Star)$/;

/** What is left to do before a system can be sent in, on top of everything in it fitting. */
export const unready = (draft: SystemDef, shipped: ReadonlySet<string>): string[] => {
  const left: string[] = [];
  const problems = problemsIn(draft).length;
  if (problems > 0) left.push(`Put right the ${problems === 1 ? 'thing' : `${problems} things`} that would not work.`);
  if (shipped.has(draft.id)) left.push(`Choose another name: there is already a system called ${draft.name}.`);
  if (draft.author === 'Anonymous') left.push('Say who made it.');
  if (draft.description.trim() === '') left.push('Describe the system.');
  if (draft.stations.length === 0) left.push('Add a station in space, so that pilots can repair and trade.');
  if (!draft.wormholes.some((w) => !w.hidden && !w.gate?.key)) left.push('Add a wormhole that is not hidden or sealed, so that pilots can get in.');
  if (draft.wormholes.some((w) => w.leadsTo)) left.push('Take out leadsTo from its wormholes. The ways between systems are kept apart from them.');
  const names = [draft.name, ...everything(draft).map((x) => x.name)].filter((n) => UNNAMED.test(n));
  if (names.length > 0) left.push(`Give a name of its own to ${[...new Set(names)].slice(0, 4).join(', ')}${names.length > 4 ? ' and others' : ''}.`);
  if (fileText(draft).length > LARGEST_FILE) left.push('Make it smaller: the file is too large.');
  return left;
};

/** The same for a single planet. */
export const planetUnready = (file: PlanetFile): string[] => {
  const left: string[] = [];
  const placed = addPlanet(newDraft('Test', 'Test'), file, [60_000, 60_000]);
  if (!placed) left.push('It does not fit into a system.');
  else left.push(...problemsIn(placed.draft).slice(0, 5).map((p) => `${p.text}.`));
  if (file.author === 'Anonymous') left.push('Say who made it.');
  if (file.planet.description.trim() === '') left.push('Describe the planet.');
  if (UNNAMED.test(file.planet.name)) left.push('Give the planet a name of its own.');
  if (JSON.stringify(file).length > LARGEST_FILE) left.push('Make it smaller: the file is too large.');
  return left;
};
