import { type Approvals, approvals } from '../src/data/community';
import { fitTogether } from '../src/data/network';
import { idFrom, readPlanetFile } from '../src/design/draft';
import { planetUnready, unready } from '../src/design/submit';
import { type SystemDef, SystemFileError, parseSystem } from '../src/sim/system';

/** Looks after the `community` folder: checks what is sent in, approves it, and takes it down again. */

export interface Folder { systems: Record<string, unknown>; planets: Record<string, unknown>; approved: unknown }
type Kind = 'systems' | 'planets';
/** An id can be a word that every object answers to, such as `constructor`. */
const has = (record: object, id: string): boolean => Object.hasOwn(record, id);

/** The same for the same contents, however the file is laid out. */
export const printOf = async (file: unknown): Promise<string> => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(file)));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

const readApprovals = (data: unknown): Approvals => {
  const read = approvals.safeParse(data);
  if (!read.success) throw new SystemFileError(read.error.issues.map((i) => `approved.json, ${i.path.join('.') || 'file'}: ${i.message}`));
  return read.data;
};

const reasons = (e: unknown): string[] => (e instanceof SystemFileError ? e.problems : [String(e)]);

/** What is wrong with one file, on its own. */
const wrongWith = (kind: Kind, id: string, file: unknown, shipped: ReadonlySet<string>): string[] => {
  try {
    if (kind === 'planets') {
      const planet = readPlanetFile(file);
      return [...(id === idFrom(planet.planet.name) ? [] : [`the file should be called ${idFrom(planet.planet.name)}.json`]), ...planetUnready(planet)];
    }
    const def = parseSystem(file);
    return [...(id === def.id ? [] : [`the file should be called ${def.id}.json`]), ...unready(def, shipped)];
  } catch (e) {
    return reasons(e);
  }
};

/** Everything wrong with the folder, and what is waiting for somebody to approve it. */
export const checkFolder = async (folder: Folder, base: SystemDef[]): Promise<{ problems: string[]; waiting: string[] }> => {
  const shipped = new Set(base.map((s) => s.id));
  const problems: string[] = [];
  const waiting: string[] = [];
  let list: Approvals;
  try {
    list = readApprovals(folder.approved);
  } catch (e) {
    return { problems: reasons(e), waiting };
  }
  for (const kind of ['systems', 'planets'] as const) {
    for (const [id, file] of Object.entries(folder[kind])) {
      const label = `${kind}/${id}.json`;
      problems.push(...wrongWith(kind, id, file, shipped).map((p) => `${label}: ${p}`));
      const given = has(list[kind], id) ? list[kind][id] : undefined;
      if (!given) waiting.push(label);
      else if (given.print !== (await printOf(file))) problems.push(`${label}: this was approved, so it cannot be changed. Its owner, ${given.owner}, can take it down and send it in again.`);
    }
    for (const id of Object.keys(list[kind])) if (!has(folder[kind], id)) problems.push(`approved.json: ${kind}/${id}.json is approved but is not there`);
  }
  const extras = Object.keys(list.systems).filter((id) => has(folder.systems, id)).map((id) => ({ from: `systems/${id}.json`, file: folder.systems[id] }));
  problems.push(...fitTogether(base, extras, list.links.map((link) => ({ from: 'links', link }))).problems);
  // Those still waiting have to fit in as well, each by itself.
  const settled = fitTogether(base, extras, []).systems;
  for (const [id, file] of Object.entries(folder.systems)) {
    if (!has(list.systems, id)) problems.push(...fitTogether(settled, [{ from: `systems/${id}.json`, file }], []).problems);
  }
  return { problems: [...new Set(problems)], waiting };
};

/**
 * What somebody who does not own the game may not do to the approvals: everything, apart from taking down what is
 * theirs. Without this, a change to a file could bring its own approval along.
 */
export const wrongChanges = (before: unknown, after: unknown, author: string): string[] => {
  const [was, is] = [readApprovals(before), readApprovals(after)];
  const problems: string[] = [];
  const gone = new Set<string>();
  for (const kind of ['systems', 'planets'] as const) {
    for (const id of new Set([...Object.keys(was[kind]), ...Object.keys(is[kind])])) {
      const [a, b] = [was, is].map((x) => (has(x[kind], id) ? x[kind][id] : undefined));
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      if (a && !b && a.owner.toLowerCase() === author.toLowerCase()) {
        if (kind === 'systems') gone.add(id);
      } else problems.push(`${kind}/${id}.json: ${!a ? 'only the owner of the game can approve it' : b ? 'its approval cannot be changed' : `only its owner, ${a.owner}, can take it down`}`);
    }
  }
  const left = was.links.filter((l) => !l.some((end) => gone.has(end.split('/')[0]!)));
  if (JSON.stringify(left) !== JSON.stringify(is.links)) problems.push('links: only the owner of the game can change where wormholes lead');
  return problems;
};

const kindOf = (folder: Folder, path: string): { kind: Kind; id: string } => {
  const [, kind, id] = /^(?:community\/)?(systems|planets)\/([a-z0-9-]+)(?:\.json)?$/.exec(path) ?? [];
  if (!kind || !id) throw new Error('Say which file, such as systems/my-system');
  if (!has(folder[kind as Kind], id)) throw new Error(`There is no ${kind}/${id}.json`);
  return { kind: kind as Kind, id };
};

/** Approves a file as it is now, and joins its wormholes to others. Gives back the new approved.json. */
export const approve = async (folder: Folder, base: SystemDef[], path: string, owner: string, on: string, links: [string, string][] = []): Promise<Approvals> => {
  const { kind, id } = kindOf(folder, path);
  const list = readApprovals(folder.approved);
  if (has(list[kind], id)) throw new Error(`${kind}/${id}.json is approved already`);
  const next = readApprovals({ ...list, [kind]: { ...list[kind], [id]: { owner, on, print: await printOf(folder[kind][id]) } }, links: [...list.links, ...links] });
  if (kind === 'systems' && !next.links.some((l) => l.some((end) => end.startsWith(`${id}/`)))) throw new Error(`Say where it leads, with --link ${id}/its-wormhole=another-system/its-wormhole`);
  const { problems } = await checkFolder({ ...folder, approved: next }, base);
  if (problems.length > 0) throw new SystemFileError(problems);
  return next;
};

/** Takes something down, along with every way to it. The file itself is for the caller to delete. */
export const takeDown = (folder: Folder, path: string): { approved: Approvals; file: string } => {
  const { kind, id } = kindOf(folder, path);
  const list = readApprovals(folder.approved);
  const { [id]: _, ...rest } = list[kind];
  return { file: `${kind}/${id}.json`, approved: { ...list, [kind]: rest, links: kind === 'planets' ? list.links : list.links.filter((l) => !l.some((end) => end.startsWith(`${id}/`))) } };
};
