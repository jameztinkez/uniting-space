import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { FILES, loadSystems } from '../src/data/systems';
import { dialogueFile } from '../src/sim/story-file';
import { MODEL, type Order, briefFor, writeDialogue } from '../tools/dialogue';

const [first] = FILES;
const others = loadSystems().filter((s) => s.id !== first!.system.id);
const old = dialogueFile.parse(first!.dialogue);
const order: Order = { ...first!, others, newStory: true };

const talk = { id: 'odile-new', who: 'odile', about: 'Something new', nodes: [{ id: 'start', says: 'Hello again.', choices: [{ says: 'Hello.' }] }] };
const story = (id = 'a-new-story', to = 'haven') => ({
  id, name: 'New', description: 'New.', steps: [
    { id: 'offer', task: 'Talk', do: 'talk', who: 'odile', nodes: [{ id: 'start', says: 'Well?', choices: [{ says: 'Yes.', leads: 'next' }, { says: 'No.' }] }] },
    { id: 'look', task: 'Look', do: 'go', to },
  ],
});

/** Stands in for Claude, giving these answers in turn. */
const pretend = (...answers: (string | object)[]) => {
  const asked: { model: string; messages: { role: string; content: unknown }[] }[] = [];
  const stream = (request: (typeof asked)[number]) => {
    asked.push({ ...request, messages: [...request.messages] });
    const next = answers[asked.length - 1] ?? answers.at(-1)!;
    const text = typeof next === 'string' ? next : JSON.stringify(next);
    return { finalMessage: async () => ({ stop_reason: text === 'refused' ? 'refusal' : 'end_turn', content: [{ type: 'text', text }] }) };
  };
  return { asked, client: { beta: { messages: { stream } } } as unknown as Anthropic };
};

describe('writing new dialogue', () => {
  it('keeps the people and stories there are, and swaps the small talk', async () => {
    const { client, asked } = pretend({ theme: 'New things', conversations: [talk], stories: [story()] });
    const file = await writeDialogue(client, order);
    expect(file.people).toEqual(old.people);
    expect(file.stories.map((s) => s.id)).toEqual([...old.stories.map((s) => s.id), 'a-new-story']);
    // Talk that says where something is has to stay, or nobody would find it again.
    const leads = old.conversations.filter((c) => JSON.stringify(c).includes('"shows"'));
    expect(leads.length).toBeGreaterThan(5);
    expect(file.conversations.map((c) => c.id)).toEqual([...leads.map((c) => c.id), talk.id]);
    expect(asked[0]!.model).toBe(MODEL);
  });

  it('sends back what the game would not accept, and takes the answer that is right', async () => {
    const { client, asked } = pretend(
      'Sorry, here you are: {nonsense',
      { theme: 'New', conversations: [{ ...talk, id: old.conversations[0]!.id }], stories: [story('a-new-story', 'nowhere')] },
      { theme: 'New', conversations: [talk], stories: [story()] },
    );
    await writeDialogue(client, order);
    expect(asked).toHaveLength(3);
    const last = asked[2]!.messages.at(-1)!.content as string;
    expect(last).toMatch(/no place called nowhere/);
    expect(last).toMatch(/this id is in use/);
    // The conversation only ever grows.
    expect(asked[2]!.messages.slice(0, 3)).toEqual(asked[1]!.messages);
  });

  it('drops the oldest story to make room, but not one that another waits for', async () => {
    const full = { ...old, stories: [...old.stories.slice(0, 4), story('extra'), story('another')] };
    const { client } = pretend({ theme: 'New', conversations: [talk], stories: [story()] });
    const file = await writeDialogue(client, { ...order, dialogue: full });
    expect(file.stories.map((s) => s.id)).toEqual(['the-short-shelf', 'room-for-the-others', 'the-wrong-map', 'extra', 'another', 'a-new-story']);
  });

  it('gives up rather than save something broken', async () => {
    await expect(writeDialogue(pretend('no').client, order)).rejects.toThrow(/Nothing usable/);
    await expect(writeDialogue(pretend('refused').client, order)).rejects.toThrow(/stopped early/);
  });

  it('tells the writer about everything a story can mention', () => {
    const brief = JSON.stringify(briefFor(loadSystems()[0]!));
    for (const id of ['landfall', 'cloud-rustlers', 'the-long-patience', 'shoal-crew', 'quiet-door']) expect(brief).toContain(`"${id}"`);
  });
});
