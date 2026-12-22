import { z } from 'zod';
import { SystemFileError } from '../sim/system';
import { type Extra, type Link, linkList } from './network';

/**
 * Systems from other people's GitHub repositories, which each player chooses for themselves. A repository says what it
 * has in a file called `uniting-space.json`. Nothing in it is ever run: it is read as data and checked like any other
 * system file.
 */
export const INDEX = 'uniting-space.json';
const STORAGE_KEY = 'uniting-space-repos';
const COPY_KEY = 'uniting-space-repo-copy-';
const LARGEST = 400_000;
const PATIENCE = 8000;

const index = z.object({
  formatVersion: z.literal(1),
  /** Files in the repository, from its top folder. */
  systems: z.array(z.string().regex(/^(?!.*\.\.)[\w][\w./-]{0,200}\.json$/, 'must be the path of a .json file')).min(1).max(20),
  /** Wormholes to join: with each other, or with any in the game that lead nowhere yet. */
  links: linkList.default([]),
});

export interface RepoCopy { systems: { path: string; file: unknown }[]; links: Link[] }
export interface Repo {
  name: string;
  copy: RepoCopy | null;
  /** Why it could not be read just now, if it could not. An earlier copy may still be there. */
  problem: string | null;
}

/** Reads `owner/name` from what a player typed, which may be a whole address. Null if it is not one. */
export const repoName = (text: string): string | null => {
  const found = /^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([\w.-]{1,100}?)(?:\.git)?\/?$/.exec(text.trim());
  return found && !/^\.+$/.test(found[2]!) ? `${found[1]}/${found[2]}` : null;
};

export const chosenRepos = (): string[] => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((x): x is string => typeof x === 'string' && repoName(x) === x).slice(0, 20) : [];
  } catch {
    return [];
  }
};

export const chooseRepos = (names: string[]): void => {
  try {
    for (const name of chosenRepos()) if (!names.includes(name)) localStorage.removeItem(COPY_KEY + name);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(names));
  } catch {
    // Private browsing. They last until the page closes.
  }
};

type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

const read = async (get: Fetch, repo: string, path: string): Promise<unknown> => {
  const answer = await get(`https://raw.githubusercontent.com/${repo}/HEAD/${path}`, { signal: AbortSignal.timeout(PATIENCE) });
  if (answer.status === 404) throw new Error(`${path} is not there. The repository has to be public.`);
  if (!answer.ok) throw new Error(`GitHub answered ${answer.status} for ${path}.`);
  const text = await answer.text();
  if (text.length > LARGEST) throw new Error(`${path} is too large.`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${path} is not a JSON file.`);
  }
};

/** Fetches everything that a repository lists. */
export const fetchRepo = async (name: string, get: Fetch = fetch): Promise<RepoCopy> => {
  const parsed = index.safeParse(await read(get, name, INDEX));
  if (!parsed.success) throw new SystemFileError(parsed.error.issues.map((i) => `${INDEX}, ${i.path.join('.') || 'file'}: ${i.message}`));
  const systems = await Promise.all(parsed.data.systems.map(async (path) => ({ path, file: await read(get, name, path) })));
  return { systems, links: parsed.data.links };
};

const keptCopy = (name: string): RepoCopy | null => {
  try {
    return JSON.parse(localStorage.getItem(COPY_KEY + name) ?? 'null') as RepoCopy | null;
  } catch {
    return null;
  }
};

/** Reads every repository the player chose, falling back on the last copy of any that cannot be reached. */
export const loadRepos = (names = chosenRepos(), get: Fetch = fetch): Promise<Repo[]> => Promise.all(names.map(async (name) => {
  try {
    const copy = await fetchRepo(name, get);
    try {
      localStorage.setItem(COPY_KEY + name, JSON.stringify(copy));
    } catch {
      // No room for a copy, so it needs the network next time as well.
    }
    return { name, copy, problem: null };
  } catch (e) {
    const problem = e instanceof SystemFileError ? e.problems.slice(0, 3).join('; ') : e instanceof TypeError || (e as Error).name === 'TimeoutError' ? 'GitHub could not be reached.' : (e as Error).message;
    return { name, copy: keptCopy(name), problem };
  }
}));

export const fromRepos = (repos: Repo[]): { extras: Extra[]; links: { from: string; link: Link }[] } => ({
  extras: repos.flatMap(({ name, copy }) => (copy?.systems ?? []).map(({ path, file }) => ({ from: `${name}, ${path}`, file }))),
  links: repos.flatMap(({ name, copy }) => (copy?.links ?? []).map((link) => ({ from: name, link }))),
});
