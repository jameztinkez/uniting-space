import type Anthropic from '@anthropic-ai/sdk';
import type { BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { z } from 'zod';
import { withDialogue } from '../src/data/systems';
import { MOST_STORIES, type DialogueFile, conversation, dialogueFile, person, readRef, story } from '../src/sim/story-file';
import { type SystemDef, SystemFileError, networkProblems } from '../src/sim/system';

/** Asks Claude for new things to say in a solar system, and checks that the game can use them. */

export const MODEL = 'claude-opus-5-6';
const MOST_TRIES = 4;

/** What Claude writes. The people and stories already there are kept, so that nobody loses their place in one. */
const draft = z.strictObject({
  theme: z.string().min(1).max(300),
  people: z.array(person).max(3).default([]),
  conversations: z.array(conversation).min(1).max(40),
  stories: z.array(story).max(1).default([]),
});

const GUIDE = `You write for Uniting Space, a game about flying between solar systems, trading, fighting raiders and exploring. Pilots dock at stations and talk to people there by choosing what to say.

You are given a solar system, the people in it, and what they say now. Write a fresh set of small talk for them, on a new theme, and a new story if you are asked for one.

How people talk:
- They talk like real people having a conversation. Use direct, simple English in full, natural sentences, with contractions and British spelling. Read each line aloud in your head, and if nobody would say it like that, write it again.
- Never write lines that sound like poems, riddles or proverbs. No clipped fragments, no hints that the player has to decode, and no wise closing lines.
- Say clearly what has happened, what the person wants, and why. A player who reads it only once should know what to do next.
- Give each person a touch of personality and some gentle humour, and keep it the same between visits. Read what they said before.
- No slang that will date. No dashes. Nothing cruel, nothing for adults only, no real people, brands or places.
- A part of a talk is one to five sentences, and 70 words at most. Shorter is better. What the pilot can say is one short, natural sentence.
- Small talk can carry a true hint about the system or how to fly, but do not invent rules of the game. Everything you mention has to be in the system you are given, or be plainly a tale.
- Never repeat a joke or a line that is there already.

How to build it:
- Every conversation needs a new id that is not in use. Write one or two for each person.
- The first in a list of nodes is where a talk starts. Every other node has to be led to by a "then". A choice without "then" ends the talk.
- A choice can have "shows", with the id of something near the person who is speaking. It puts its name on the map and makes it the target, so use it when somebody says where to find something. From a planet, only things on that planet can be shown.
- "leads" is only for the talk in a story, and there a reward can only go on a choice that has it.
- A story starts with a step of talk, and it should give the pilot a real decision somewhere, an ending that means something, and a way to say no at the start. Five to eight steps is about right.
- Only use ids of places, people, factions and groups that you have been given. For something in another system write system-id/its-id.
- Rewards for a whole story should come to between 1,500 and 5,000 credits, with standing where somebody would be grateful. A prize part is only for a long story, and only one.

Answer with one JSON object and nothing else.`;

/** True for talk that tells pilots where something is. That stays, or there would be things that nobody ever finds. */
const pointsOut = (c: DialogueFile['conversations'][number]): boolean => c.nodes.some((n) => n.choices.some((x) => x.shows));

/** The parts of a system that a writer needs, without the numbers. */
export const briefFor = (def: SystemDef): object => {
  const about = (list: { id: string; name: string; description?: string }[]): object[] => list.map(({ id, name, description }) => ({ id, name, description }));
  const lands = def.planets.flatMap((p) => p.land ?? []);
  return {
    id: def.id, name: def.name, description: def.description,
    stations: [...def.stations, ...lands.flatMap((l) => l.stations)].map(({ id, name, description, sells, wants, faction }) => ({ id, name, description, sells, wants, faction })),
    planets: def.planets.map(({ id, name, description, kind, land }) => ({ id, name, description, kind, canBeLandedOn: land !== undefined })),
    otherPlaces: about([
      ...def.fields, ...def.wormholes, ...def.clouds, ...def.spheres, ...def.rings, ...def.comets, ...def.holes, ...def.derelicts,
      ...def.fortresses, ...def.ruins, ...def.birds, ...def.freighters, ...lands.flatMap((l) => [...l.derelicts, ...l.ruins]),
    ]),
    hiddenPlaces: [...def.wormholes.filter((w) => w.hidden), ...def.fields.filter((f) => f.kind === 'debris')].map((x) => x.id),
    groupsOfShips: [...def.raiders, ...lands.flatMap((l) => l.raiders)].map(({ id, name, faction }) => ({ id, name, faction })),
    factions: def.factions.map(({ id, name, description, rivals }) => ({ id, name, description, rivals })),
  };
};

/** Makes room for new stories by dropping the oldest that no other story waits for. */
const makeRoom = (old: DialogueFile, adding: number, others: SystemDef[]): DialogueFile['stories'] => {
  const kept = [...old.stories];
  const needed = (id: string): boolean => [...others.flatMap((s) => s.stories.map((t) => ({ system: s.id, t }))), ...kept.map((t) => ({ system: old.system, t }))]
    .some(({ system, t }) => {
      if (!t.needs?.after) return false;
      const at = readRef(t.needs.after, system);
      return at.system === old.system && at.id === id;
    });
  while (kept.length + adding > MOST_STORIES) {
    const spare = kept.findIndex((t) => !needed(t.id));
    if (spare < 0) break;
    kept.splice(spare, 1);
  }
  return kept;
};

export interface Order {
  /** The system file as it is, without dialogue. */
  system: { id: string };
  /** What is said there now. */
  dialogue: unknown;
  /** Every other system, for stories that lead there. */
  others: SystemDef[];
  /** What it should be about. Without one, Claude chooses. */
  theme?: string;
  newStory: boolean;
}

/** Everything wrong with a file, or nothing if the game can use it. */
const check = (order: Order, file: DialogueFile): string[] => {
  try {
    return networkProblems([withDialogue(order.system, file), ...order.others]);
  } catch (error) {
    if (error instanceof SystemFileError) return error.problems;
    throw error;
  }
};

const readDraft = (text: string): { draft: z.infer<typeof draft> } | { problems: string[] } => {
  const [from, to] = [text.indexOf('{'), text.lastIndexOf('}')];
  let json: unknown;
  try {
    json = JSON.parse(text.slice(from, to + 1));
  } catch (error) {
    return { problems: [`that was not JSON: ${error instanceof Error ? error.message : error}`] };
  }
  const read = draft.safeParse(json);
  return read.success ? { draft: read.data } : { problems: read.error.issues.map((i) => `${i.path.join('.') || 'the whole thing'}: ${i.message}`) };
};

export const writeDialogue = async (client: Anthropic, order: Order, say: (news: string) => void = () => {}): Promise<DialogueFile> => {
  const old = dialogueFile.parse(order.dialogue);
  const def = withDialogue(order.system, old);
  const people = order.others.flatMap((s) => s.people.map((p) => ({ id: `${s.id}/${p.id}`, name: p.name, role: p.role })));
  const messages: BetaMessageParam[] = [{
    role: 'user',
    content: [
      `The solar system:\n${JSON.stringify(briefFor(def))}`,
      `People in other systems:\n${JSON.stringify(people)}`,
      `What is said there now:\n${JSON.stringify(old)}`,
      `The shape of your answer, as a JSON schema:\n${JSON.stringify(z.toJSONSchema(draft, { io: 'input' }))}`,
      `The theme: ${order.theme ?? 'choose one that has not been used, and say what it is'}.`,
      order.newStory ? 'Write one new story as well, with an id that is not in use.' : 'Leave stories empty this time.',
      'Leave people empty unless somebody new is really needed.',
    ].join('\n\n'),
  }];

  for (let attempt = 1; attempt <= MOST_TRIES; attempt++) {
    say(attempt === 1 ? 'Writing. This takes a few minutes.' : `Asking for corrections, try ${attempt} of ${MOST_TRIES}.`);
    // The answer is checked here, with the same rules as the game. The schema has more optional parts than suits structured outputs.
    const reply = await client.beta.messages.stream({
      model: MODEL,
      max_tokens: 64_000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high' },
      cache_control: { type: 'ephemeral' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: GUIDE,
      messages,
    }).finalMessage();
    if (reply.stop_reason !== 'end_turn') throw new Error(`Claude stopped early: ${reply.stop_reason}`);
    const read = readDraft(reply.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''));
    let problems: string[];
    if ('problems' in read) problems = read.problems;
    else {
      const { theme, conversations, stories } = read.draft;
      const file: DialogueFile = {
        formatVersion: 1, system: old.system, theme, author: 'Claude',
        people: [...old.people, ...read.draft.people], conversations: [...old.conversations.filter(pointsOut), ...conversations], stories: [...makeRoom(old, stories.length, order.others), ...stories],
      };
      const reused = conversations.filter((c) => old.conversations.some((o) => o.id === c.id)).map((c) => `${c.id}: this id is in use, so pilots who heard the old one would never hear yours`);
      const missing = order.newStory && stories.length === 0 ? ['a new story was asked for'] : [];
      problems = [...reused, ...missing, ...check(order, file)];
      if (problems.length === 0) return file;
    }
    say(`${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}: ${problems.slice(0, 3).join('; ')}`);
    messages.push({ role: 'assistant', content: reply.content }, {
      role: 'user', content: `The game cannot use that yet:\n${problems.map((p) => `- ${p}`).join('\n')}\n\nAnswer with the whole JSON object again, put right.`,
    });
  }
  throw new Error(`Nothing usable after ${MOST_TRIES} tries. Nothing was changed.`);
};
