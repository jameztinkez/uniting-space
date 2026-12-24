import { type Universe, isBanished, systemNow } from './travel';
import { logMark } from './derelicts';
import { isDiscovered } from './galaxy';
import { RACES } from './race/events';
import { wordsMark } from './ruins';
import { isFound } from './secrets';
import { describeSight } from './sights';
import { type Tale, stepNow } from './stories';
import type { ConversationDef, NodeDef } from './story-file';
import { canLand, surfaceId } from './surface';
import type { SystemDef } from './system';

/** What the pilot has heard, read and seen, put together from what the game keeps anyway. */

/** Somewhere that was mentioned. */
export interface Lead {
  system: SystemDef;
  /** The planet it is on, if it is down on one. */
  planet: string | null;
  /** Null for a whole system. */
  id: string | null;
  name: string;
  /** `secret` for something no map ever shows, and `unseen` for a system nobody here has been to. */
  state: 'known' | 'been' | 'secret' | 'found' | 'unseen';
}
export interface HeardEntry {
  key: string;
  person: string;
  station: string;
  about: string;
  says: string[];
  leads: Lead[];
}
export interface ReadEntry { key: string; name: string; text: string }
export interface StoryEntry { key: string; name: string; text: string; done: boolean }
export interface JournalPage {
  system: SystemDef;
  stories: StoryEntry[];
  heard: HeardEntry[];
  read: ReadEntry[];
  seen: ReadEntry[];
}

interface Spot { id: string; name: string; planet: string | null; hidden: boolean; secret: boolean }

const spots = new WeakMap<SystemDef, Spot[]>();
/** Everything with a name in a system, down on its planets too. */
const spotsIn = (def: SystemDef): Spot[] => {
  const known = spots.get(def);
  if (known) return known;
  const inside = (x: { id: string; position?: [number, number, number] | undefined }): boolean =>
    def.spheres.some((s) => s.id !== x.id && x.position && Math.hypot(...x.position.map((n, i) => n - s.position[i]!)) < s.radius);
  // Hidden places, debris, and whatever is inside a sphere, have to be found first.
  const at = (planet: string | null, secret = false) => (x: { id: string; name: string; hidden?: boolean | undefined; kind?: string; position?: [number, number, number] | undefined }): Spot =>
    ({ id: x.id, name: x.name, planet, hidden: x.hidden === true || x.kind === 'debris' || (planet === null && inside(x)), secret });
  const all = [
    ...[def.planets, def.stations, def.fields, def.wormholes, def.clouds, def.spheres, def.rings, def.comets, def.holes, def.freighters, def.trains,
      def.derelicts, def.fortresses, def.ruins, def.birds, def.warrens].flatMap((list) => list.map(at(null))),
    ...def.secrets.map(at(null, true)),
    ...def.planets.flatMap((p) => (p.land ? [...p.land.stations, ...p.land.derelicts, ...p.land.ruins].map(at(p.id)) : [])),
  ];
  spots.set(def, all);
  return all;
};

const plain = (text: string): string => text.replace(/[’‘]/g, "'").replace(/[“”"]/g, '');
const bare = (name: string): string => plain(name).replace(/^(The|A|An) /, '');
/** True if a name comes up as a word of its own. A single word needs its capital, or every ember would be a planet. */
const names = (said: string, name: string, anyCase = false): boolean => {
  const long = anyCase || bare(name).includes(' ');
  const word = long ? bare(name).toLowerCase() : bare(name);
  const text = long ? said.toLowerCase() : said;
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    if (!/[\p{L}\p{N}]/u.test(text[at - 1] ?? ' ') && !/[\p{L}\p{N}]/u.test(text[at + word.length] ?? ' ')) return true;
  }
  return false;
};

const foundIn = (universe: Universe, id: string): { charted: string[]; detected: string[] } => {
  const world = universe.worlds.get(id);
  if (!world) return universe.progress?.found[id] ?? { charted: [], detected: [] };
  return { charted: world.places.filter((p) => p.charted).map((p) => p.id), detected: world.places.filter((p) => p.detected).map((p) => p.id) };
};

/** Where a conversation points: whatever it names, here or in another system. The person's own station does not count. */
const leadsOf = (universe: Universe, def: SystemDef, station: string, nodes: NodeDef[]): Lead[] => {
  const text = plain(nodes.map((n) => n.says).join(' '));
  const shown = new Set(nodes.flatMap((n) => n.choices.flatMap((c) => c.shows ?? [])));
  const { taken } = universe.current.pilot;
  const above = foundIn(universe, def.id);
  const here = spotsIn(def).filter((s) => s.id !== station && (shown.has(s.id) || names(text, s.name, s.secret))).map((s): Lead => {
    const charts = s.planet ? foundIn(universe, surfaceId(def.id, s.planet)) : above;
    const lost = s.hidden && !charts.charted.includes(s.id) && !charts.detected.includes(s.id);
    return { system: def, planet: s.planet, id: s.id, name: s.name,
      state: s.secret ? (isFound(taken, def.id, s.id) ? 'found' : 'secret') : lost ? 'secret' : charts.charted.includes(s.id) ? 'been' : 'known' };
  });
  const away = [...universe.systems.values()].filter((s) => s !== def && names(text, s.name)).map((system): Lead =>
    ({ system, planet: null, id: null, name: system.name, state: isDiscovered(universe, system.id) ? 'been' : 'unseen' }));
  return [...here, ...away];
};

const nodesHeard = (universe: Universe, key: string, { nodes }: ConversationDef): NodeDef[] => {
  // Games from before the journal only remember that somebody talked, so those get all of it.
  const notes = universe.current.pilot.notes[key];
  return notes ? nodes.filter((n) => notes.includes(n.id)) : nodes;
};

/** One system's page. */
export const journalPage = (universe: Universe, def: SystemDef): JournalPage => {
  const { current } = universe;
  const { pilot } = current;
  const { heard, taken } = pilot;
  const towns = new Map([...def.stations, ...def.planets.flatMap((p) => p.land?.stations ?? [])].map((s) => [s.id, s.name]));
  const wrecks = [...def.derelicts, ...def.planets.flatMap((p) => p.land?.derelicts ?? [])];
  const ruins = [...def.ruins, ...def.planets.flatMap((p) => p.land?.ruins ?? [])];
  const tale = (t: Tale): StoryEntry[] => {
    const thread = pilot.stories[t.key];
    return thread ? [{ key: t.key, name: t.def.name, done: thread.done, text: thread.done ? t.def.description : `${stepNow(current, t)?.task ?? ''}.` }] : [];
  };
  return {
    system: def,
    stories: current.tales.filter((t) => t.system.id === def.id).flatMap(tale).sort((a, b) => Number(a.done) - Number(b.done)),
    // The latest first.
    heard: def.conversations.flatMap((c): (HeardEntry & { at: number })[] => {
      const key = `${def.id}/${c.id}`;
      const at = heard.lastIndexOf(key);
      const person = def.people.find((p) => p.id === c.who);
      if (at < 0 || !person) return [];
      const nodes = nodesHeard(universe, key, c);
      return [{ at, key, person: person.name, station: towns.get(person.station) ?? '', about: c.about, says: nodes.map((n) => n.says), leads: leadsOf(universe, def, person.station, nodes) }];
    }).sort((a, b) => b.at - a.at).map(({ at: _, ...entry }) => entry),
    read: [
      ...wrecks.filter((d) => taken.includes(logMark(d.id))).map((d) => ({ key: d.id, name: `The captain’s log of ${d.name}`, text: d.log })),
      ...ruins.filter((r) => taken.includes(wordsMark(r))).map((r) => ({ key: r.id, name: `Cut into the wall in ${r.name}`, text: r.words })),
    ],
    seen: [
      ...def.secrets.filter((s) => isFound(taken, def.id, s.id)).map((s) => ({ key: s.id, name: s.name, text: s.description })),
      ...def.planets.flatMap((p) => {
        const mark = `sight:${surfaceId(def.id, p.id)}/`;
        return taken.filter((t) => t.startsWith(mark)).flatMap((t) => {
          const sight = canLand(p) ? describeSight(t.slice(mark.length), p.kind, def.theme) : null;
          return sight ? [{ key: `${p.id}/${sight.name}`, name: `${sight.name}, on ${p.name}`, text: sight.about }] : [];
        });
      }),
    ],
  };
};

export const isBlank = (page: JournalPage): boolean => page.stories.length + page.heard.length + page.read.length + page.seen.length === 0;

/** The systems with something written down, the one the pilot is in first. */
export const journal = (universe: Universe): JournalPage[] => {
  const here = systemNow(universe).id;
  return [...universe.systems.values()].map((def) => journalPage(universe, def)).filter((p) => p.system.id === here || !isBlank(p))
    .sort((a, b) => Number(b.system.id === here) - Number(a.system.id === here) || a.system.name.localeCompare(b.system.name));
};

/** True if the autopilot could find the way there. */
export const canFollow = (universe: Universe, lead: Lead): boolean =>
  lead.id !== null && (lead.state === 'known' || lead.state === 'been') && isDiscovered(universe, lead.system.id) && !isBanished(universe, lead.system.id);

/** The planets with a race on, so that the journal can say so. */
export const raceOn = (lead: Lead): string | null => RACES.find((r) => r.surface === surfaceId(lead.system.id, lead.id ?? '') || (r.station === lead.id && r.surface === surfaceId(lead.system.id, lead.planet ?? '')))?.name ?? null;
