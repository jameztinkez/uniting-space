import { z } from 'zod';
import { LEVELS } from './standing';
import { TECHNIQUE_IDS } from './breathing';
import { GOOD_IDS } from './goods';
import { FINERY_IDS, PRIZE_IDS, PRIZE_SHAPES } from './parts';
import { RACES } from './race/events';
import { PRIZE_SKINS } from './race/skins';

/**
 * People, what they say, and the stories they are part of. A system file can hold these itself, and a dialogue file
 * (see `src/data/dialogue`) can add more to a system without touching it.
 */

const id = z.string().regex(/^[a-z0-9-]{1,40}$/, 'must be lowercase letters, digits and hyphens');
/** Something in this system, or `system-id/thing-id` for another. Things on a planet go by their own id too. */
const ref = z.string().regex(/^([a-z0-9-]{1,40}\/)?[a-z0-9-]{1,40}$/, 'must be an id, or system-id/id');
const spoken = z.string().min(1).max(600);
const RACE_IDS = RACES.map((r) => r.id) as [string, ...string[]];

/** What the pilot gets. */
const reward = z.strictObject({
  credits: z.int().min(0).max(10_000).optional(),
  standing: z.array(z.strictObject({ faction: id, by: z.number().min(-40).max(40) })).max(3).optional(),
  /** Changes what two factions think of each other. At -60 they are at war, and above -40 they no longer are. */
  relations: z.array(z.strictObject({ faction: id, with: id, by: z.number().min(-100).max(100) })).max(3).optional(),
  goods: z.strictObject({ good: z.enum(GOOD_IDS), count: z.int().min(1).max(20) }).optional(),
  /** Parts that are never sold. */
  part: z.enum(PRIZE_IDS).optional(),
  /** Another shape for the ship. */
  shape: z.enum(PRIZE_SHAPES).optional(),
  /** Paint for the racer, for races on planets. */
  skin: z.enum(PRIZE_SKINS).optional(),
  /** Something to wear. It changes nothing but how the ship looks. */
  finery: z.enum(FINERY_IDS).optional(),
  /** Puts a hidden place in this system on the charts. */
  reveals: id.optional(),
});

const choice = z.strictObject({
  says: z.string().min(1).max(160),
  /** What they say next. Without it, this ends the conversation. */
  then: id.optional(),
  /** Moves the story on: to the next step, to a step by name, or to its end. Only in the talk of a story. */
  leads: z.union([z.literal('next'), z.literal('end'), id]).optional(),
  /** Points out somewhere nearby: its name goes on the map, and it becomes the target. */
  shows: id.optional(),
  reward: reward.optional(),
});

/** One thing a person says, and the ways to answer. The first in a list is where the talk begins. */
const node = z.strictObject({ id, says: spoken, choices: z.array(choice).max(5).default([]) });
const nodes = z.array(node).min(1).max(24);

export const person = z.strictObject({
  id,
  name: z.string().min(1).max(40),
  /** A few words on who they are. */
  role: z.string().min(1).max(60),
  station: id,
});

/** Small talk. A `reward` in it is given once to each pilot. */
export const conversation = z.strictObject({ id, who: id, about: z.string().min(1).max(60), nodes });

const common = {
  id,
  /** What the pilot has to do, in a few words. */
  task: z.string().min(1).max(120),
  /** Where to go once this is done. Without it, the next step in the list; after the last, the story is over. */
  next: z.union([z.literal('end'), id]).optional(),
  reward: reward.optional(),
};

const step = z.discriminatedUnion('do', [
  z.strictObject({ ...common, do: z.literal('talk'), who: ref, nodes }),
  z.strictObject({ ...common, do: z.literal('go'), to: ref }),
  z.strictObject({ ...common, do: z.literal('bring'), who: ref, good: z.enum(GOOD_IDS), count: z.int().min(1).max(60) }),
  /** Using the scanner close to something. */
  z.strictObject({ ...common, do: z.literal('ping'), to: ref }),
  /** Flying right past something, too fast for it to do anything about it. */
  z.strictObject({ ...common, do: z.literal('zip'), to: ref }),
  /** Stopping close to something, and breathing slowly. It goes on past `seconds` to the end of a breath. It is box breathing unless `breath` says otherwise. */
  z.strictObject({ ...common, do: z.literal('still'), to: ref, seconds: z.int().min(5).max(120), breath: z.enum(TECHNIQUE_IDS).optional() }),
  /** Shooting down ships of a group, or of a whole faction. */
  z.strictObject({ ...common, do: z.literal('defeat'), group: ref.optional(), faction: id.optional(), count: z.int().min(1).max(20) }),
  /** Flying a race or a chase. Any place will do, unless it has to be won. Having done it before counts. */
  z.strictObject({ ...common, do: z.literal('race'), race: z.enum(RACE_IDS), win: z.boolean().optional() }),
]);

export const story = z.strictObject({
  id,
  name: z.string().min(1).max(60),
  description: z.string().min(1).max(200),
  needs: z.strictObject({
    /** Another story that has to be over first. */
    after: ref.optional(),
    standing: z.strictObject({ faction: id, level: z.enum(LEVELS) }).optional(),
  }).optional(),
  /** The first step is always talk: it is how the story is offered. */
  steps: z.array(step).min(2).max(24),
});

export type PersonDef = z.infer<typeof person>;
export type ConversationDef = z.infer<typeof conversation>;
export type StoryDef = z.infer<typeof story>;
export type StepDef = z.infer<typeof step>;
export type NodeDef = z.infer<typeof node>;
export type ChoiceDef = z.infer<typeof choice>;
export type RewardDef = z.infer<typeof reward>;

/** How many stories one system can have. */
export const MOST_STORIES = 6;

/** What a dialogue file adds to a system. A new one can take its place whenever there is something new to say. */
export const dialogueFile = z.strictObject({
  formatVersion: z.literal(1),
  system: id,
  /** What the talk is about this time round. */
  theme: z.string().min(1).max(300),
  /** Who or what wrote it. */
  author: z.string().min(1).max(60),
  people: z.array(person).max(12).default([]),
  conversations: z.array(conversation).max(40).default([]),
  stories: z.array(story).max(MOST_STORIES).default([]),
});
export type DialogueFile = z.infer<typeof dialogueFile>;

/** The two halves of a reference to something that may be in another system. */
export const readRef = (text: string, here: string): { system: string; id: string } => {
  const [a, b] = text.split('/');
  return b === undefined ? { system: here, id: a! } : { system: a!, id: b };
};

interface Cast {
  people: PersonDef[];
  conversations: ConversationDef[];
  stories: StoryDef[];
}

const twice = (ids: string[]): string[] => [...new Set(ids.filter((x, i) => ids.indexOf(x) !== i))];

const talkProblems = (label: string, list: NodeDef[], steps: string[] | null): string[] => {
  const problems = twice(list.map((n) => n.id)).map((x) => `${label}: two parts of the talk are called ${x}`);
  const known = new Set(list.map((n) => n.id));
  const reached = new Set([list[0]!.id]);
  for (const from of reached) for (const c of list.find((n) => n.id === from)?.choices ?? []) if (c.then && known.has(c.then)) reached.add(c.then);
  for (const n of list) {
    if (!reached.has(n.id)) problems.push(`${label}: nothing leads to ${n.id}`);
    for (const c of n.choices) {
      if (c.then && !known.has(c.then)) problems.push(`${label}: ${n.id} leads to ${c.then}, which is not there`);
      if (c.then && c.leads) problems.push(`${label}: a choice in ${n.id} cannot both carry on and move the story`);
      if (c.leads && !steps) problems.push(`${label}: only a story can use leads`);
      if (c.leads && steps && c.leads !== 'next' && c.leads !== 'end' && !steps.includes(c.leads)) problems.push(`${label}: there is no step called ${c.leads}`);
    }
  }
  if (steps && !list.some((n) => reached.has(n.id) && n.choices.some((c) => c.leads))) problems.push(`${label}: no choice moves the story on`);
  return problems;
};

/** Steps that can follow a step. Null stands for the end. */
const after = (def: StoryDef, at: StepDef): (StepDef | null)[] => {
  const find = (name: string | undefined): StepDef | null | undefined =>
    name === 'end' ? null : name === undefined || name === 'next' ? def.steps[def.steps.indexOf(at) + 1] ?? null : def.steps.find((x) => x.id === name);
  const names = at.do === 'talk' ? at.nodes.flatMap((n) => n.choices.flatMap((c) => (c.leads ? [c.leads === 'next' ? at.next : c.leads] : []))) : [at.next];
  return names.flatMap((name) => { const to = find(name); return to === undefined ? [] : [to]; });
};

/** Checks everything that can be checked without the other systems. `places` and `groups` are the ids found here. */
export const storyProblems = (system: string, cast: Cast, known: { stations: string[]; places: string[]; hidden: string[]; groups: string[]; factions: string[]; /** What can be pointed out from each station. */ around: Record<string, string[]> }): string[] => {
  const problems: string[] = [];
  const people = cast.people.map((p) => p.id);
  for (const [kind, ids] of [['people', people], ['conversations', cast.conversations.map((c) => c.id)], ['stories', cast.stories.map((x) => x.id)]] as const) {
    problems.push(...twice(ids).map((x) => `${x}: two ${kind} share this id`));
  }
  for (const p of cast.people) if (!known.stations.includes(p.station)) problems.push(`${p.id}: there is no station called ${p.station}`);
  const missing = (label: string, text: string, list: string[], what: string): void => {
    const at = readRef(text, system);
    if (at.system === system && !list.includes(at.id)) problems.push(`${label}: there is no ${what} called ${at.id}`);
  };
  const rewardProblems = (label: string, given: RewardDef | undefined): void => {
    for (const { faction } of given?.standing ?? []) missing(label, faction, known.factions, 'faction');
    for (const { faction, with: other } of given?.relations ?? []) for (const id of [faction, other]) missing(label, id, known.factions, 'faction');
    if (given?.reveals && !known.hidden.includes(given.reveals)) problems.push(`${label}: ${given.reveals} is not a hidden place in this system`);
  };
  /** Nobody can point at something from the wrong side of the clouds. */
  const pointing = (label: string, who: string, nodes: NodeDef[]): void => {
    const at = readRef(who, system);
    const person = at.system === system ? cast.people.find((p) => p.id === at.id) : undefined;
    for (const { shows } of nodes.flatMap((n) => n.choices)) {
      if (shows && !known.around[person?.station ?? '']?.includes(shows)) problems.push(`${label}: ${shows} cannot be pointed out from there`);
    }
  };
  for (const c of cast.conversations) {
    missing(c.id, c.who, people, 'person');
    pointing(c.id, c.who, c.nodes);
    problems.push(...talkProblems(c.id, c.nodes, null));
    for (const n of c.nodes) for (const x of n.choices) rewardProblems(c.id, x.reward);
  }
  for (const def of cast.stories) {
    const ids = def.steps.map((x) => x.id);
    problems.push(...twice(ids).map((x) => `${def.id}: two steps are called ${x}`));
    if (def.steps[0]!.do !== 'talk') problems.push(`${def.id}: the first step has to be talk`);
    if (def.needs?.standing) missing(def.id, def.needs.standing.faction, known.factions, 'faction');
    for (const at of def.steps) {
      const label = `${def.id}, ${at.id}`;
      rewardProblems(label, at.reward);
      if (at.next && at.next !== 'end' && !ids.includes(at.next)) problems.push(`${label}: there is no step called ${at.next}`);
      if (at.do === 'talk' || at.do === 'bring') missing(label, at.who, people, 'person');
      if (at.do === 'go' || at.do === 'ping' || at.do === 'zip' || at.do === 'still') missing(label, at.to, known.places, 'place');
      if (at.do === 'talk') {
        pointing(label, at.who, at.nodes);
        problems.push(...talkProblems(label, at.nodes, ids));
        for (const n of at.nodes) {
          for (const x of n.choices) {
            rewardProblems(label, x.reward);
            // Otherwise a pilot could walk away and have the same talk again, for the same reward.
            if (x.reward && !x.leads) problems.push(`${label}: a choice in ${n.id} gives a reward, so it has to move the story on`);
          }
        }
      }
      if (at.do === 'defeat') {
        if (Boolean(at.group) === Boolean(at.faction)) problems.push(`${label}: name either a group or a faction to defeat`);
        if (at.group) missing(label, at.group, known.groups, 'group of ships');
        if (at.faction) missing(label, at.faction, known.factions, 'faction');
      }
    }
    const reached = new Set<StepDef | null>([def.steps[0]!]);
    for (const at of reached) if (at) for (const to of after(def, at)) reached.add(to);
    for (const at of def.steps) if (!reached.has(at)) problems.push(`${def.id}: nothing leads to the step ${at.id}`);
    // Every step has to have some way to the end, or a pilot could be stuck for ever.
    const ends = new Set<StepDef | null>([null]);
    for (let grew = true; grew;) {
      grew = false;
      for (const at of def.steps) if (!ends.has(at) && after(def, at).some((to) => ends.has(to))) grew = Boolean(ends.add(at));
    }
    for (const at of def.steps) if (reached.has(at) && !ends.has(at)) problems.push(`${def.id}: the story can never end after ${at.id}`);
  }
  return problems;
};
