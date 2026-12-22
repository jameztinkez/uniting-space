import { z } from 'zod';
import { type SystemDef, SystemFileError, networkProblems, parseSystem } from '../sim/system';

/**
 * Fitting systems made by players into the network. Theirs are checked one at a time, and one that does not fit is left
 * out with a reason, so that nothing anybody sends can stop the game from starting.
 */

/** A wormhole, as `system-id/wormhole-id`. */
const door = z.string().regex(/^[a-z0-9-]{1,40}\/[a-z0-9-]{1,40}$/, 'must be system-id/wormhole-id');
export const linkList = z.array(z.tuple([door, door])).max(500);
export type Link = [string, string];

export interface Extra {
  /** Where it came from, for messages. */
  from: string;
  file: unknown;
}

export interface Network {
  systems: SystemDef[];
  /** Ids of the ones that players made and that fit. */
  added: string[];
  problems: string[];
}

/** Where a link leads is written down apart from the systems, so a system can be joined up without being changed. */
const joined = (systems: SystemDef[], [a, b]: Link): SystemDef[] | string => {
  const find = (text: string) => {
    const [system, id] = text.split('/');
    return { system, wormhole: systems.find((s) => s.id === system)?.wormholes.find((w) => w.id === id) };
  };
  const [from, to] = [find(a), find(b)];
  if (!from.wormhole) return `there is no wormhole ${a}`;
  if (!to.wormhole) return `there is no wormhole ${b}`;
  if (from.system === to.system) return `${a} and ${b} are in the same system`;
  for (const [text, { wormhole }] of [[a, from], [b, to]] as const) if (wormhole!.leadsTo) return `${text} already leads somewhere`;
  const join = (def: SystemDef, mine: typeof from, other: typeof from): SystemDef => (def.id !== mine.system ? def
    : { ...def, wormholes: def.wormholes.map((w) => (w.id === mine.wormhole!.id ? { ...w, leadsTo: { system: other.system!, wormhole: other.wormhole!.id } } : w)) });
  return systems.map((def) => join(join(def, from, to), to, from));
};

export const fitTogether = (base: SystemDef[], extras: Extra[], links: { from: string; link: Link }[]): Network => {
  let systems = base;
  const problems: string[] = [];
  let waiting = extras.flatMap(({ from, file }) => {
    try {
      const def = parseSystem(file);
      // Only a link can open a way, so that nobody claims somebody else's door.
      return [{ from, def: { ...def, wormholes: def.wormholes.map(({ leadsTo: _, ...w }) => w) } as SystemDef, why: '' }];
    } catch (e) {
      problems.push(`${from}: ${e instanceof SystemFileError ? e.problems.slice(0, 5).join('; ') : String(e)}`);
      return [];
    }
  });
  const added: string[] = [];
  // A story in one may need another, so keep going round until no more will fit.
  for (let grew = true; grew;) {
    grew = false;
    waiting = waiting.filter((one) => {
      const wrong = networkProblems([...systems, one.def]);
      one.why = wrong.slice(0, 5).join('; ');
      if (wrong.length > 0) return true;
      systems = [...systems, one.def];
      added.push(one.def.id);
      grew = true;
      return false;
    });
  }
  problems.push(...waiting.map(({ from, why }) => `${from}: ${why}`));
  for (const { from, link } of links) {
    const next = joined(systems, link);
    if (typeof next === 'string') problems.push(`${from}: ${next}`);
    else systems = next;
  }
  return { systems, added, problems };
};
