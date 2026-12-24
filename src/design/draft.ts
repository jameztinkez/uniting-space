import { z } from 'zod';
import { FORMAT_VERSION, type SystemDef, SystemFileError, findLayoutProblems, planetSchema, problemsWith, readSystem } from '../sim/system';
import { canLand, surfaceOf } from '../sim/surface';

/**
 * Changing a system file one step at a time. A draft always has the right shape, so it can always be drawn, but the
 * things in it may still overlap or miss each other until the player has sorted them out.
 */

export type Point = [number, number, number];
export type Path = (string | number)[];

/** Every list in a system file. Those that can also be on a planet have `ground`, the most of them there. */
export const LISTS = {
  planets: { one: 'Planet', many: 'Planets', most: 16 },
  stations: { one: 'Station', many: 'Stations', most: 16, ground: 4 },
  wormholes: { one: 'Wormhole', many: 'Wormholes', most: 8 },
  fields: { one: 'Asteroid field', many: 'Asteroid fields', most: 8 },
  clouds: { one: 'Cloud or sea', many: 'Clouds and seas', most: 6 },
  comets: { one: 'Comet', many: 'Comets', most: 3 },
  holes: { one: 'Black hole', many: 'Black holes', most: 2 },
  spheres: { one: 'Dyson sphere', many: 'Dyson spheres', most: 2 },
  warrens: { one: 'Ball of tunnels', many: 'Balls of tunnels', most: 2 },
  rings: { one: 'Robot ring', many: 'Robot rings', most: 6 },
  derelicts: { one: 'Wreck', many: 'Wrecks', most: 3, ground: 2 },
  ruins: { one: 'Ancient ruin', many: 'Ancient ruins', most: 3, ground: 2 },
  raiders: { one: 'Group of ships', many: 'Ships', most: 6, ground: 4 },
  freighters: { one: 'Cargo ship', many: 'Cargo ships', most: 4 },
  trains: { one: 'Toy train', many: 'Toy trains', most: 2 },
  fortresses: { one: 'Fortress', many: 'Fortress', most: 1 },
  birds: { one: 'Giant bird', many: 'Giant birds', most: 2 },
  secrets: { one: 'Hidden object', many: 'Hidden objects', most: 6 },
  images: { one: 'Reflection', many: 'Reflections', most: 12 },
  mirrors: { one: 'Mirror', many: 'Mirrors', most: 8 },
  worms: { one: 'Giant worm', many: 'Giant worms', most: 2 },
  factions: { one: 'Faction', many: 'Factions', most: 6 },
  people: { one: 'Person', many: 'People', most: 24 },
  conversations: { one: 'Conversation', many: 'Small talk', most: 80 },
  stories: { one: 'Story', many: 'Stories', most: 8 },
} as const satisfies Record<string, { one: string; many: string; most: number; ground?: number }>;
export type ListName = keyof typeof LISTS;
export const LIST_NAMES = Object.keys(LISTS) as ListName[];

/** Something in a draft: the system itself, its star, where pilots start, or an entry in one of the lists. */
export interface Pick {
  /** The planet it is on, if it is on one. */
  ground: string | null;
  list: ListName | 'system' | 'star' | 'spawn';
  id: string;
}

type Thing = { id: string; name?: string; position?: Point; [key: string]: unknown };
type Holder = Partial<Record<ListName, Thing[]>>;

const listOf = (draft: SystemDef, ground: string | null, list: ListName): Thing[] => {
  const holder = (ground === null ? draft : draft.planets.find((p) => p.id === ground)?.land) as Holder | undefined;
  return holder?.[list] ?? [];
};

/** Which lists there are in open space, or on the surface of a planet. */
export const listsIn = (ground: string | null): ListName[] => LIST_NAMES.filter((name) => ground === null || 'ground' in LISTS[name]);

const holderPath = (draft: SystemDef, ground: string | null): Path => (ground === null ? [] : ['planets', draft.planets.findIndex((p) => p.id === ground), 'land']);

/** Where something is in the file, or null if it is not there any more. */
export const pathTo = (draft: SystemDef, pick: Pick): Path | null => {
  if (pick.list === 'system') return [];
  if (pick.list === 'star' || pick.list === 'spawn') return [pick.list];
  const index = listOf(draft, pick.ground, pick.list).findIndex((x) => x.id === pick.id);
  return index < 0 ? null : [...holderPath(draft, pick.ground), pick.list, index];
};

export const valueAt = (from: unknown, path: Path): unknown => path.reduce<unknown>((at, key) => (at as Record<string | number, unknown> | undefined)?.[key], from);

const withValue = (from: unknown, [key, ...rest]: Path, value: unknown): unknown => {
  if (key === undefined) return value;
  if (Array.isArray(from)) {
    const next = [...from];
    next[key as number] = withValue(from[key as number], rest, value);
    return next;
  }
  const next = { ...(from as Record<string, unknown> | undefined) };
  const changed = withValue(next[key], rest, value);
  if (changed === undefined) delete next[key];
  else next[key] = changed;
  return next;
};

/** What stands on the ground stands on it, whatever the file says. */
const HEIGHTS = { station: 0, derelict: 190, temple: 755, colossus: 1330 };

/** Sorts out what can be sorted out without asking. */
const settle = (draft: SystemDef): SystemDef => {
  const on = <T extends { position: Point }>(thing: T, height: number): T => ({ ...thing, position: [thing.position[0], height, thing.position[2]] });
  return {
    ...draft,
    planets: draft.planets.map((p) => {
      if (!p.land) return p;
      const { land, ...rest } = p;
      if (p.kind === 'gas') return rest;
      return { ...p, land: {
        ...land,
        stations: land.stations.map((x) => on({ ...x, design: 'port' as const }, HEIGHTS.station)),
        derelicts: land.derelicts.map((x) => on(x, HEIGHTS.derelict)),
        ruins: land.ruins.map((x) => on(x, HEIGHTS[x.design])),
      } };
    }),
    fields: draft.fields.map((f) => ({ ...f, rockSize: [Math.min(...f.rockSize), Math.max(...f.rockSize)] as [number, number] })),
  };
};

/** Every id in a draft, so that a new one can be told apart from all of them. */
export const idsIn = (draft: SystemDef): Set<string> => {
  const ids = new Set([draft.star.id, ...draft.spheres.flatMap((s) => (s.core ? [s.core.id] : []))]);
  for (const ground of [null, ...draft.planets.map((p) => p.id)]) for (const list of listsIn(ground)) for (const x of listOf(draft, ground, list)) ids.add(x.id);
  return ids;
};

/** An id made from a name, in letters that suit a file. */
export const idFrom = (name: string, taken: ReadonlySet<string> = new Set()): string => {
  const plain = name.normalize('NFKD').replace(/[\u0300-\u036f'\u2019]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36).replace(/-+$/, '') || 'unnamed';
  let id = plain;
  for (let n = 2; taken.has(id); n++) id = `${plain}-${n}`;
  return id;
};

/** The parts of a file that name something else in it by its id. */
const REFERENCES: Record<'place' | 'faction' | 'person' | 'story' | 'key', string[]> = {
  place: ['facing', 'field', 'station', 'to', 'group', 'reveals', 'shows', 'of'], faction: ['faction', 'rivals', 'friends', 'with'], person: ['who'], story: ['after', 'story'], key: ['key'],
};
const sortOf = (list: Pick['list']): keyof typeof REFERENCES =>
  list === 'factions' ? 'faction' : list === 'people' ? 'person' : list === 'stories' ? 'story' : 'place';

const swapReferences = (value: unknown, keys: string[], from: string, to: string, key = ''): unknown => {
  if (Array.isArray(value)) return value.map((x) => swapReferences(x, keys, from, to, key));
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, swapReferences(x, keys, from, to, k)]));
  return value === from && keys.includes(key) ? to : value;
};

/** Changes one value. Throws a SystemFileError if the file cannot hold it. */
export const change = (draft: SystemDef, path: Path, value: unknown): SystemDef => settle(readSystem(withValue(draft, path, value)));

/** Gives something a new name, and an id to match, wherever it is mentioned. */
export const rename = (draft: SystemDef, pick: Pick, name: string, reserved: ReadonlySet<string> = new Set()): { draft: SystemDef; pick: Pick } => {
  const path = pathTo(draft, pick);
  if (!path) return { draft, pick };
  const old = pick.list === 'system' ? draft.id : pick.list === 'star' ? draft.star.id : pick.id;
  const taken = pick.list === 'system' ? new Set(reserved) : idsIn(draft);
  taken.delete(old);
  const id = idFrom(name, taken);
  let next = change(draft, [...path, 'name'], name);
  next = change(next, [...path, 'id'], id);
  if (id !== old && pick.list !== 'system') next = swapReferences(next, REFERENCES[sortOf(pick.list)], old, id) as SystemDef;
  return { draft: next, pick: pick.list === 'star' || pick.list === 'system' ? pick : { ...pick, id } };
};

/** Takes something out, along with what cannot be there without it. */
export const remove = (draft: SystemDef, pick: Pick): SystemDef => {
  const path = pathTo(draft, pick);
  if (!path || typeof path.at(-1) !== 'number') return draft;
  const list = valueAt(draft, path.slice(0, -1)) as Thing[];
  let next = withValue(draft, path.slice(0, -1), list.filter((x) => x.id !== pick.id)) as SystemDef;
  const { id } = pick;
  if (pick.list === 'factions') {
    const forget = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(forget);
      if (typeof value !== 'object' || value === null) return value;
      return Object.fromEntries(Object.entries(value).flatMap(([k, x]) => {
        if (k === 'faction' && x === id) return [];
        if (k === 'rivals' || k === 'friends') return [[k, (x as string[]).filter((r) => r !== id)]];
        if (k === 'abroad') return [[k, (x as { faction: string }[]).filter((a) => a.faction !== id)]];
        return [[k, forget(x)]];
      }));
    };
    // Stories say who to fight and please, which only their writer can put right.
    const { stories, conversations, ...rest } = next;
    next = { ...(forget(rest) as Omit<SystemDef, 'stories' | 'conversations'>), stories, conversations } as SystemDef;
  }
  if (pick.list === 'fields') next = { ...next, worms: next.worms.filter((w) => w.field !== id) };
  if (pick.ground === null) next = { ...next, images: next.images.filter((i) => i.of !== id) };
  if (pick.ground === null && next.spawn.facing === id) next = { ...next, spawn: { ...next.spawn, facing: next.star.id } };
  return settle(readSystem(next));
};

// New things -------------------------------------------------------------------------------------

/** A number from a name, so that new things differ from each other but come out the same every time. */
const seedFrom = (text: string): number => [...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7) % 100_000;

const farewell = (says: string): object => ({ id: 'start', says, choices: [{ says: 'Goodbye.' }] });

const MAKE: Record<ListName, (draft: SystemDef, common: { id: string; name: string; position: Point }, ground: boolean) => object> = {
  planets: (_, x) => ({ ...x, kind: 'terran', radius: 5000, seed: seedFrom(x.id) }),
  stations: (_, x, ground) => ({ ...x, design: ground ? 'port' : 'wheel', sells: ['food', 'water'], wants: ['machinery', 'medicine'] }),
  wormholes: (_, x) => x,
  fields: (_, x) => ({ ...x, radius: 4000, count: 350, rockSize: [14, 110], yields: ['iron', 'silicates'], colour: '#93866a', seed: seedFrom(x.id) }),
  clouds: (_, x) => ({ ...x, radius: 5000, colour: '#5fd0c0', seed: seedFrom(x.id) }),
  comets: ({ star }, x) => {
    const [dx, dz] = [x.position[0] - star.position[0], x.position[2] - star.position[2]];
    return { ...x, towards: [-dz, 0, dx].map((n) => Math.round((n / Math.max(1, Math.hypot(dx, dz))) * 100) / 100), furthest: 80_000, minutes: 14, radius: 380, colour: '#a8d8ff', seed: seedFrom(x.id) };
  },
  holes: (_, x) => ({ ...x, radius: 900 }),
  spheres: (_, x) => ({ ...x, radius: 13_000, colour: '#8d8a86', doors: [{ towards: [0, 0, 1], radius: 2200 }, { towards: [0, 0, -1], radius: 1800 }],
    core: { id: `${x.id.slice(0, 34)}-core`, name: 'Inner light', radius: 2200, colour: '#ffd9a0' } }),
  warrens: (_, x) => ({ ...x, radius: 8000, made: 'rock', colour: '#7d6f63', tunnels: [{ path: [[0, 0, -8100], [0, 0, -2000], [0, 0, 2000], [0, 0, 8100]], bore: 700 }, { path: [[0, 0, -600], [0, 0, 600]], bore: 1600 }] }),
  rings: (_, x) => ({ ...x, mood: 'friendly', towards: [1, 0, 0] }),
  derelicts: (_, x) => ({ ...x, log: 'We should have turned back at the last light.' }),
  ruins: (_, x) => ({ ...x, design: 'temple', words: 'WE WERE HERE, AND IT WAS GOOD.' }),
  raiders: (_, { id, name, position }) => ({ id, name, position, count: 3 }),
  freighters: (_, { id, name, position: [x, y, z] }) => ({ id, name, route: [[x - 8000, y, z - 8000], [x + 8000, y, z - 8000], [x + 8000, y, z + 8000], [x - 8000, y, z + 8000]] }),
  trains: (_, x) => ({ ...x, radius: 6000 }),
  fortresses: (_, x) => x,
  birds: (_, x) => ({ ...x, bird: 'Old One' }),
  images: (draft, { id, name, position }) => ({ id, name, position, of: (draft.stations.find((s) => s.design !== 'city') ?? draft.star).id }),
  mirrors: (_, { id, name, position }) => ({ id, name, position, towards: [0, 0, 1] }),
  secrets: (_, x) => ({ ...x, gives: { credits: 500 } }),
  worms: (draft, { id, name }) => ({ id, name, field: homesForWorms(draft)[0]!.id }),
  factions: (_, { id, name }) => ({ id, name, colour: '#7fc8ff', starts: 0 }),
  people: (draft, { id, name }) => ({ id, name, role: 'Somebody to talk to', station: stationsIn(draft)[0]!.id }),
  conversations: (draft, { id }) => ({ id, who: draft.people[0]!.id, about: 'Something new', nodes: [farewell('Hello. I have not decided what to say yet.')] }),
  stories: (draft, { id, name }) => ({ id, name, description: 'Somebody needs a hand.', steps: [
    { id: 'offer', task: `Hear what ${draft.people[0]!.name} has to say`, do: 'talk', who: draft.people[0]!.id, nodes: [{ id: 'start', says: 'Would you do something for me?', choices: [{ says: 'Yes.', leads: 'next' }, { says: 'Not now.' }] }] },
    { id: 'visit', task: `Fly to ${draft.star.name}`, do: 'go', to: draft.star.id },
    { id: 'thanks', task: `Go back to ${draft.people[0]!.name}`, do: 'talk', who: draft.people[0]!.id, nodes: [{ id: 'start', says: 'Thank you. I knew that I could count on you.', choices: [{ says: 'Any time.', leads: 'end' }] }], reward: { credits: 1000 } },
  ] }),
};

export const stationsIn = (draft: SystemDef): { id: string; name: string }[] => [...draft.stations, ...draft.planets.flatMap((p) => p.land?.stations ?? [])];
const homesForWorms = (draft: SystemDef): { id: string }[] => draft.fields.filter((f) => f.kind === 'rock' && f.radius >= 3000 && !draft.worms.some((w) => w.field === f.id));

/** Why no more of these can be added, or null if they can. */
export const whyNotAdd = (draft: SystemDef, ground: string | null, list: ListName): string | null => {
  const kind: { many: string; most: number; ground?: number } = LISTS[list];
  const most = ground === null ? kind.most : kind.ground ?? 0;
  if (listOf(draft, ground, list).length >= most) return `${most} is the most there can be.`;
  if (list === 'worms' && homesForWorms(draft).length === 0) return 'It needs an asteroid field to live in, 3000 m or more in radius.';
  if (list === 'people' && stationsIn(draft).length === 0) return 'Add a station first, for them to stand in.';
  if ((list === 'conversations' || list === 'stories') && draft.people.length === 0) return 'Add a person first, to do the talking.';
  return null;
};

/** Heights to try for each kind of thing. */
const LEVELS: Partial<Record<ListName, number[]>> = { freighters: [12_000, -12_000, 20_000], raiders: [2500], derelicts: [-8000], ruins: [7000], birds: [13_000], fortresses: [-12_000] };
const PLACES: ReadonlySet<ListName> = new Set(LIST_NAMES.slice(0, LIST_NAMES.indexOf('worms')));
const FURTHEST = 130_000;

/** Places to try, starting where the player is looking and winding outwards. */
const spotsFrom = function* (draft: SystemDef, list: ListName, ground: boolean, [cx, cz]: [number, number]): Generator<Point> {
  if (list === 'comets') {
    const { position: [sx, sy, sz], radius } = draft.star;
    for (const lean of [0.35, -0.35, 0.7, -0.7, 1]) {
      for (let i = 0; i < 16; i++) {
        const [turn, range] = [(i * Math.PI) / 8, radius * 1.4 + 14_000];
        yield [sx + Math.cos(turn) * Math.cos(lean) * range, sy + Math.sin(lean) * range, sz + Math.sin(turn) * Math.cos(lean) * range];
      }
    }
    return;
  }
  const step = ground ? 700 : 3500;
  for (let i = 0; i < 900; i++) {
    const [turn, range] = [i * 2.4, step * Math.sqrt(i)];
    const [x, z] = [cx + Math.cos(turn) * range, cz + Math.sin(turn) * range];
    if (Math.hypot(x, z) > (ground ? 14_000 : FURTHEST)) continue;
    for (const y of ground ? [list === 'raiders' ? 800 : 0] : LEVELS[list] ?? [0]) yield [x, y, z];
  }
};

/** How much of the chart a new thing takes up, for those that take up a good deal. */
const WIDTHS: Partial<Record<ListName, number>> = { planets: 5000, fields: 4000, clouds: 5000, holes: 8100, spheres: 13_000, warrens: 8000, freighters: 11_500, birds: 6500, fortresses: 6000 };

/** Whether a spot has nothing else on the chart close to it, at any height. */
const roomAround = (draft: SystemDef, ground: string | null, list: ListName): ((spot: Point) => boolean) => {
  const [gap, least] = ground === null ? [2500, 800] : [500, 600];
  const others = everything(draft).filter(({ pick }) => pick.ground === ground && pick.list !== 'comets').flatMap(({ pick }) => {
    const thing = valueAt(draft, pathTo(draft, pick)!) as { position?: Point; route?: Point[]; radius?: number };
    const radius = pick.list === 'star' ? draft.star.radius * 1.5 : pick.list === 'holes' ? thing.radius! * 9 : thing.radius ?? least;
    return [...(thing.position ? [thing.position] : []), ...(thing.route ?? [])].map((p) => ({ p, radius }));
  });
  if (ground === null) others.push({ p: draft.spawn.position, radius: least });
  const mine = WIDTHS[list] ?? least;
  return ([x, , z]) => others.every(({ p, radius }) => Math.hypot(p[0] - x, p[2] - z) > radius + (ground === null ? mine : least) + gap);
};

const layoutOf = (draft: SystemDef, ground: string | null): SystemDef => {
  const planet = draft.planets.find((p) => p.id === ground);
  return planet && canLand(planet) ? surfaceOf(draft, planet) : draft;
};

/** Adds something new near the spot the player is looking at, wherever there is room. Null if there is none. */
export const add = (draft: SystemDef, ground: string | null, list: ListName, near: [number, number] = [0, 0]): { draft: SystemDef; pick: Pick } | null => {
  if (whyNotAdd(draft, ground, list)) return null;
  const stem = `New ${LISTS[list].one.toLowerCase()}`;
  const id = idFrom(stem, idsIn(draft));
  const name = stem + id.slice(idFrom(stem).length).replace('-', ' ');
  return settleIn(draft, { ground, list, id }, (position) => MAKE[list](draft, { id, name, position }, ground !== null), near);
};

/** Puts something new wherever there is room for it. */
const settleIn = (draft: SystemDef, pick: Pick & { list: ListName }, make: (position: Point) => object, near: [number, number]): { draft: SystemDef; pick: Pick } | null => {
  const { ground, list } = pick;
  const with_ = (position: Point): SystemDef => {
    const rounded = position.map((n) => Math.round(n / 100) * 100) as Point;
    return change(draft, [...holderPath(draft, ground), list], [...listOf(draft, ground, list), make(rounded)]);
  };
  if (!PLACES.has(list)) return { draft: with_([0, 0, 0]), pick };
  const before = findLayoutProblems(layoutOf(draft, ground)).length;
  const spots = [...spotsFrom(draft, list, ground !== null, near)];
  // Somewhere with nothing above or below it is easier to work with, but anywhere it fits will do.
  for (const isRoomy of list === 'comets' ? [() => true] : [roomAround(draft, ground, list), () => true]) {
    for (const spot of spots.filter(isRoomy)) {
      const tried = with_(spot);
      if (findLayoutProblems(layoutOf(tried, ground)).length <= before) return { draft: tried, pick };
    }
  }
  return null;
};

/** Somewhere to begin: a star, a planet, a station and a way in, all of them ready to rename. */
export const newDraft = (name: string, author: string, reserved: ReadonlySet<string> = new Set()): SystemDef => {
  const id = idFrom(name, reserved);
  return settle(readSystem({
    formatVersion: FORMAT_VERSION, id, name, author, description: '',
    sky: { colour: '#3a5a9a', seed: seedFrom(id) },
    spawn: { position: [30_000, 3000, -33_000], facing: 'first-station' },
    star: { id: 'home-star', name: 'Home Star', position: [0, 0, 0], radius: 11_000, colour: '#ffe2a8' },
    planets: [{ id: 'first-planet', name: 'First Planet', position: [48_000, 0, -46_000], kind: 'terran', radius: 7500, seed: seedFrom(id) }],
    stations: [{ id: 'first-station', name: 'First Station', position: [33_000, 3000, -37_000], design: 'wheel', sells: ['food', 'water'], wants: ['machinery', 'medicine'] }],
    fields: [], wormholes: [{ id: 'way-in', name: 'The Way In', position: [-52_000, 2000, 36_000] }],
  }));
};

/** A copy of somebody's system to take apart. Its ways to other systems and stories that need them are left out. */
export const copyOf = (system: SystemDef, name: string, author: string, reserved: ReadonlySet<string> = new Set()): SystemDef => settle(readSystem({
  ...system, id: idFrom(name, reserved), name, author,
  wormholes: system.wormholes.map(({ leadsTo: _, ...w }) => w),
  stories: system.stories.filter((s) => !JSON.stringify(s).match(/"(who|to|group|after)":"[^"]*\//)),
}));

// What is wrong ----------------------------------------------------------------------------------

export interface Problem {
  text: string;
  /** What to look at to put it right. The first is the likeliest. */
  picks: Pick[];
}

/** Everything in a draft that can be picked, with the name players see. */
export const everything = (draft: SystemDef): { pick: Pick; name: string }[] => [
  { pick: { ground: null, list: 'star', id: draft.star.id }, name: draft.star.name },
  ...[null, ...draft.planets.filter((p) => p.land).map((p) => p.id)].flatMap((ground) => listsIn(ground).flatMap((list) =>
    listOf(draft, ground, list).map((x) => ({ pick: { ground, list, id: x.id }, name: nameOf(x) })))),
];

export const nameOf = (thing: { id: string; name?: unknown; about?: unknown }): string => String(thing.name ?? thing.about ?? thing.id);

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The problems of a draft in the player's own names, each with the thing to look at. */
export const problemsIn = (draft: SystemDef): Problem[] => {
  const things: { pick: Pick; name: string }[] = [
    ...everything(draft),
    { pick: { ground: null, list: 'spawn', id: 'spawn' }, name: 'Where pilots start' },
    ...draft.spheres.flatMap((s) => (s.core ? [{ pick: { ground: null, list: 'spheres' as const, id: s.id }, name: s.core.name, id: s.core.id }] : [])),
  ];
  const known = new Map(things.map((t) => [(t as { id?: string }).id ?? t.pick.id, t]));
  const ids = [...known.keys()].sort((a, b) => b.length - a.length).map(escaped).join('|');
  // An id can be a plain word, so one after an article is taken to be just that.
  const mention = new RegExp(`(?<![\\w-])(?<!\\b(?:a|an|the|two|no|any|what) )(${ids})(?![\\w-])`, 'g');
  return [...new Set(problemsWith(draft))].map((raw) => {
    const ground = /^on ([a-z0-9-]+): /.exec(raw)?.[1];
    const rest = ground ? raw.slice(`on ${ground}: `.length) : raw;
    const mentioned = [...rest.matchAll(mention)].map((m) => m[1]!);
    const picks = [...new Set(mentioned)].map((id) => (things.find((t) => t.pick.id === id && t.pick.ground === (ground ?? null)) ?? known.get(id)!).pick);
    const text = rest.replace(mention, (id) => known.get(id)!.name);
    return { text: `${ground ? `On ${known.get(ground)?.name ?? ground}: ` : ''}${text[0]!.toUpperCase()}${text.slice(1)}`, picks };
  });
};

/** Reads a file somebody made earlier, or says what is wrong with it. */
export const openFile = (text: string): SystemDef => {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SystemFileError(['this is not a JSON file']);
  }
  return settle(readSystem(data));
};

/** The file as text, with short lists kept on one line so that people can read it. */
export const fileText = (draft: SystemDef): string => {
  const write = (value: unknown, indent: string): string => {
    const flat = JSON.stringify(value, null, 1).replace(/\n\s*/g, ' ').replace(/\[ /g, '[').replace(/ \]/g, ']');
    if (typeof value !== 'object' || value === null || flat.length + indent.length < 110) return flat;
    const inner = `${indent}  `;
    if (Array.isArray(value)) return `[\n${value.map((x) => inner + write(x, inner)).join(',\n')}\n${indent}]`;
    return `{\n${Object.entries(value).filter(([, x]) => x !== undefined).map(([k, x]) => `${inner}${JSON.stringify(k)}: ${write(x, inner)}`).join(',\n')}\n${indent}}`;
  };
  return `${write(draft, '')}\n`;
};

/** Where something is, for the chart and for dragging. Things that go round a route are at its middle. */
export const pointsOf = (thing: { position?: Point; route?: Point[] }): Point[] => thing.route ?? (thing.position ? [thing.position] : []);

const turnedBy = ([x, y, z]: Point, angle: number): Point => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [x * c - z * s, y, x * s + z * c].map((n) => Math.round(n * 1000) / 1000) as Point;
};

/** Moves something across the chart, at the height it was. `corner` moves one point of a route instead. */
export const move = (draft: SystemDef, pick: Pick, [x, z]: [number, number], corner: number | null = null): SystemDef => {
  const path = pathTo(draft, pick);
  const thing = path && (valueAt(draft, path) as { position?: Point; route?: Point[] });
  if (!path || !thing) return draft;
  if (corner !== null && thing.route) return change(draft, [...path, 'route', corner], [x, thing.route[corner]![1], z]);
  const from = thing.position ?? thing.route![0]!;
  const by = [x - from[0], z - from[2]] as const;
  const shift = (p: Point): Point => [p[0] + by[0], p[1], p[2] + by[1]];
  const shifted = { ...thing, ...(thing.position && { position: shift(thing.position) }), ...(thing.route && { route: thing.route.map(shift) }) };
  if (pick.list === 'comets') {
    // Its orbit turns with it, so that it still goes round the star.
    const [sx, , sz] = draft.star.position;
    const { towards } = thing as unknown as { towards: Point };
    Object.assign(shifted, { towards: turnedBy(towards, Math.atan2(z - sz, x - sx) - Math.atan2(from[2] - sz, from[0] - sx)) });
  }
  let next = change(draft, path, shifted);
  if (pick.list !== 'spheres') return next;
  // Whatever is inside a Dyson sphere goes along with it.
  const { radius } = draft.spheres.find((s) => s.id === pick.id)!;
  const inside = (p: Point): boolean => Math.hypot(p[0] - from[0], p[1] - from[1], p[2] - from[2]) < radius;
  for (const { pick: other } of everything(draft)) {
    if (other.ground !== null || other.id === pick.id || other.list === 'star' || other.list === 'comets') continue;
    const at = pathTo(draft, other)!;
    const held = valueAt(draft, at) as { position?: Point };
    if (held.position && !('route' in held) && inside(held.position)) next = change(next, [...at, 'position'], shift(held.position));
  }
  return next;
};

// Planets to share -------------------------------------------------------------------------------

/** One planet with everything on it, to put in any system. */
const planetFile = z.strictObject({ formatVersion: z.literal(FORMAT_VERSION), author: z.string().min(1).max(40), planet: planetSchema });
export type PlanetFile = z.infer<typeof planetFile>;

export const readPlanetFile = (data: unknown): PlanetFile => {
  const read = planetFile.safeParse(data);
  if (!read.success) throw new SystemFileError(read.error.issues.map((i) => `${i.path.join('.') || 'file'}: ${i.message}`));
  return read.data;
};

/** Takes a planet out of its system. Factions and the keys of gates belong to the system, so they stay behind. */
export const planetFileOf = (draft: SystemDef, id: string): PlanetFile => {
  const { land, ...rest } = draft.planets.find((p) => p.id === id)!;
  const free = <T extends { faction?: string | undefined; route?: unknown }>({ faction: _, route: __, ...x }: T) => x;
  const unlocked = <T extends { key?: unknown }>({ key: _, ...x }: T) => x;
  return readPlanetFile({ formatVersion: FORMAT_VERSION, author: draft.author, planet: { ...rest, position: [0, 0, 0], ...(land && {
    land: { ...land, stations: land.stations.map(free), raiders: land.raiders.map(free), derelicts: land.derelicts.map(unlocked), ruins: land.ruins.map(unlocked) },
  }) } });
};

/** Puts a shared planet into a draft, with ids of its own. Null if there is no room. */
export const addPlanet = (draft: SystemDef, { planet }: PlanetFile, near: [number, number] = [0, 0]): { draft: SystemDef; pick: Pick } | null => {
  if (whyNotAdd(draft, null, 'planets')) return null;
  const taken = idsIn(draft);
  const own = <T extends { id: string; name: string }>(x: T): T => {
    const id = idFrom(x.name, taken);
    taken.add(id);
    return { ...x, id };
  };
  const { land } = planet;
  const fresh = { ...own(planet), ...(land && { land: { ...land, stations: land.stations.map(own), raiders: land.raiders.map(own), derelicts: land.derelicts.map(own), ruins: land.ruins.map(own) } }) };
  return settleIn(draft, { ground: null, list: 'planets', id: fresh.id }, (position) => ({ ...fresh, position }), near);
};
