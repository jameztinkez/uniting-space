import { TECHNIQUES } from '../sim/breathing';
import { FINERY, PARTS } from '../sim/parts';
import { GOODS } from '../sim/goods';
import { RACES } from '../sim/race/events';
import { MAX_EXTENT, type SystemDef, colour, position, reflected, systemSchema } from '../sim/system';
import { type ListName, type Path, type Pick, nameOf, stationsIn, valueAt } from './draft';

/**
 * Works out what can be filled in about a thing by reading the file format itself, so the designer can never fall
 * behind it. Only the words shown beside each value are written here.
 */

interface Option { value: string; label: string }

export type Field = { key: string; label: string; note?: string } & (
  | { kind: 'text'; most: number; long: boolean; must: boolean }
  | { kind: 'number'; min: number; max: number; whole: boolean }
  | { kind: 'seed' }
  | { kind: 'yes-no' }
  | { kind: 'colour' }
  | { kind: 'point' }
  | { kind: 'direction' }
  | { kind: 'pair'; min: number; max: number }
  | { kind: 'choice'; options: Option[]; /** Shown for leaving it empty, if it can be. */ none: string | null }
  | { kind: 'many'; options: Option[]; least: number; most: number }
  | { kind: 'group'; fields: Field[]; /** What to start with when it is switched on, if it can be left out. */ start: object | null }
  | { kind: 'list'; /** Whether it can be left out altogether. */ spare: boolean; least: number; most: number; one: string; items: { title: string; fields: Field[] }[]; start: unknown }
);

/** Just enough of how zod keeps a schema. */
interface Schema {
  def: { type: string; innerType?: Schema; element?: Schema; items?: Schema[]; options?: Schema[]; values?: string[]; checks?: { _zod: { def: { check: string; minimum?: number; maximum?: number } } }[] };
  shape?: Record<string, Schema>;
  options?: string[];
  minValue?: number;
  maxValue?: number;
  isInt?: boolean;
  minLength?: number | null;
  maxLength?: number | null;
}

type Words = string | [label: string, note: string];
/** What each value is called. `list.key` wins over `key`. */
const WORDS: Record<string, Words> = {
  'star.look': ['State', 'A dead star is cold rock. It gives no light, and can have tunnels.'], heart: ['Glowing heart', 'How big the part in the middle is that still burns. Only for a dead star.'],
  name: 'Name', author: ['Made by', 'Shown with the system.'], description: ['Description', 'What pilots read when they first see it.'],
  position: 'Where it is', radius: 'Size', colour: 'Colour', kind: 'Kind', seed: ['Pattern', 'Shuffle for a different look.'],
  peaceful: ['Peaceful', 'No bandits, no duels, and nobody passing through who wants a fight.'], sky: 'Sky', figure: ['Constellation', 'Drawn among the stars.'], storms: ['Solar storms', 'They knock out shields in the open.'], 'storms.minutes': 'Minutes between storms', 'storms.seconds': 'Seconds each one lasts',
  facing: 'Pilots start facing', design: 'Design', whales: ['Whales', 'They need water, and room to swim.'], of: ['Looks like', 'Pilots cannot tell them apart until they scan it, or fly into it.'], images: ['Reflections with them', 'They do no harm, and break at the first touch.'], width: 'Width', height: 'Height', turned: ['Turned', 'Degrees, clockwise from above.'], faction: 'Belongs to',
  sells: ['Sells cheaply', 'Up to 8.'], wants: ['Pays well for', 'Up to 8.'], count: 'How many', seconds: ['For how many seconds', 'It goes on to the end of a breath.'], breath: ['Way to breathe', 'A bell rings for each part.'], rockSize: ['Rock size', 'Smallest and largest, in metres.'],
  yields: ['Made of', 'Most common first. Up to 4.'], hidden: ['Hidden', 'Pilots have to fly close or scan to find it.'],
  gate: ['Ancient gate', 'A ring of old stone round it.'], 'gate.key': ['Key that opens it', 'Put a key in a wreck or a ruin first.'], hint: ['Hint', 'What is carved beside it, for those without the key.'],
  route: ['Route', 'It goes round these points for ever.'], 'raiders.route': ['Patrol', 'Points to fly round. Only for a faction that is not hostile.'],
  cargo: ['Cargo', 'Most common first. Up to 6.'], mood: 'Mood', towards: 'Pointing', 'comets.towards': ['Heading', 'At its closest to the star. It has to cross the line to it.'],
  furthest: ['Furthest from the star', 'How long its orbit is.'], minutes: 'Minutes to go round', startsAt: 'Where on its way it starts', tail: 'Length of tail', tilt: 'Which way is up',
  leaning: ['Leaning', 'Degrees to one side.'], credits: 'Credits', log: ['Last thing in the log', 'Pilots read it when they get to the bridge.'],
  'derelicts.credits': 'Credits in the safe', 'ruins.credits': 'Worth of what is inside', bounty: 'Bounty for destroying it', words: ['Words on the wall', 'Cut there a very long time ago.'],
  made: ['Made of', 'Walls of plasma burn whoever touches them. Water slows ships down.'], tunnels: ['Tunnels', 'Points are measured from the middle. One that reaches the surface is a way in.'], path: ['Path', 'Tunnels that share a point join up there.'], bore: ['Width', 'From the middle to the wall. Make one wide for a room.'], look: 'Looks like', gives: ['What is in it', 'Pilots get it once.'], key: ['Key', 'Opens an ancient gate.'], bird: 'Name of the bird', field: 'Lives in', doors: ['Doors', 'Round holes in the shell.'], core: ['Small star inside', 'It lights the inside, and burns.'],
  theme: ['Theme', 'Sets how ships, stations and planets look.'], 'factions.theme': ['Theme', 'Their ships and stations keep this look wherever they go.'], glow: 'Second colour',
  home: ['This is their home', 'Their ships travel from here to other systems.'], ships: ['Name for one of their ships', 'Used when they are travelling.'],
  friends: ['Gets on with', 'They help each other.'], relations: 'Changes what factions think of each other', with: 'And',
  starts: ['Likes strangers', 'Below -40 they attack on sight.'], rivals: ['Fights with', 'Each side attacks the other.'],
  land: ['Can be landed on', 'Pilots can fly down and round it.'], wet: 'Sea', rugged: 'Mountains', rows: ['Trees in rows', 'As if somebody planted them.'], rings: 'Rings', patches: ['Patches', 'The colour of the patches on a football.'], trucks: 'Trucks', shape: ['Shape', 'Nobody can land on a cube or a broken planet.'], skin: 'Covered in', rebuilt: ['Rebuilt all the time', 'It is a different shape whenever a pilot comes back.'],
  role: ['Who they are', 'A few words.'], station: 'Found at', who: 'Who with', about: ['About', 'A few words, shown before pilots choose it.'],
  nodes: ['What is said', 'The talk starts with the first.'], says: 'They say', 'choices.says': 'Pilot says', choices: ['Answers', 'Up to 5.'],
  then: 'Then they say', leads: 'Moves the story', reward: 'Reward', standing: 'Changes what people think', by: 'By how much', goods: 'Goods', good: 'Good', part: 'Ship part', finery: 'Decoration', 'reward.shape': 'Shape for the ship', 'reward.skin': 'Paint for the racer', reveals: 'Puts on the charts', shows: ['Points out', 'Its name goes on the map, and it becomes the target.'], race: 'Race', win: ['Has to be won', 'If not, any place will do.'],
  needs: 'Only offered', 'needs.after': 'After this story', 'needs.standing': 'To friends', level: 'At least',
  steps: ['Steps', 'The first is always a talk, where the story is offered.'], task: ['Task', 'What the pilot has to do.'], next: 'Afterwards', do: 'What to do', to: 'Where', group: 'This group of ships', 'defeat.faction': 'Or any ships of',
};
/** Handled by the designer itself, or of no interest to players. */
const HIDDEN = new Set(['tap', 'id', 'formatVersion', 'leadsTo', 'abroad', 'stations', 'raiders', 'derelicts', 'ruins']);
const LONG = new Set(['description', 'log', 'words', 'says', 'hint']);

const NAMES: Record<string, string> = {
  burning: 'Burning', dead: 'Dead', burst: 'Blowing up, and stopped half way', duck: 'Rubber duck', plasma: 'Plasma', water: 'Water', eel: 'Eel, for under water', pod: 'Escape pod', chest: 'Chest', statue: 'Small statue', buoy: 'Buoy', wheel: 'Wheel', hangar: 'Hangar, open to fly into', gantry: 'Gantry, open to fly through', refinery: 'Refinery', city: 'City, very large', port: 'Port',
  crystal: 'Ice crystal', furnace: 'Furnace', balloon: 'Balloon ship', tree: 'Giant tree', pagoda: 'Pagoda', pyramid: 'Stepped pyramid', forum: 'Roman forum',
  township: 'Frontier town', lighthouse: 'Lighthouse', sphinx: 'Sphinx', casino: 'Casino', lodge: 'Safari lodge', toybox: 'Toy box', boot: 'Football boot', whistle: 'Whistle', football: 'Football', siphon: 'Siphon, with a funnel underneath', wild: 'Alive', windup: 'Tin, with a key', cathedral: 'Cathedral',
  fire: 'Heat', forest: 'Forest', buddhist: 'Buddhist', maya: 'Maya', roman: 'Roman', frontier: 'Frontier', harbour: 'Harbour', egyptian: 'Egyptian', neon: 'Neon', safari: 'Safari', gothic: 'Gothic', machine: 'Machines', toy: 'Toys', living: 'Living thing', pulse: 'Beating like a heart', teeth: 'Teeth, in two rows', flesh: 'Flesh', eye: 'An eye that watches pilots', lamp: 'A lamp that switches off now and then', clockwork: 'Clockwork', natural: 'Natural', panels: 'Metal panels', wood: 'Painted wood', ball: 'Ball', cube: 'Cube', broken: 'Broken in pieces',
  rock: 'Rocks', debris: 'Debris, which knocks ships out of warp', hulks: 'Dead warships', terran: 'Green', desert: 'Desert', ice: 'Ice', lava: 'Lava', cloud: 'Cloud, with islands of rock', gas: 'Gas, nowhere to land',
  friendly: 'Friendly', hostile: 'Hostile', temple: 'Temple', colossus: 'Seated giant', talk: 'Talk to somebody', go: 'Fly somewhere', bring: 'Bring something', defeat: 'Defeat ships', race: 'Fly a race', ping: 'Scan something close by', zip: 'Fly past something, very fast', still: 'Stop beside something, and be still', cat: 'A cat\'s face, or a sitting cat', knee: 'A knee', sweetheart: 'Sweetheart', hawk: 'Goshawk', ladybird: 'Ladybird', heart: 'A heart, which beats', cats: 'Cats', lions: 'Lions', lion: 'A lion', hindu: 'Hindu', mandir: 'Temple with curved towers', chariot: 'Chariot with four horses', peacock: 'Peacock feathers', lotus: 'A lotus flower, with a thread of light to every wormhole', feather: 'A peacock feather',
};
const titled = (text: string): string => text[0]!.toUpperCase() + text.slice(1).replace(/-/g, ' ');
const nameFor = (key: string, value: string): string => {
  if (['good', 'cargo', 'yields', 'sells', 'wants'].includes(key)) return GOODS[value as keyof typeof GOODS].name;
  if (key === 'race') return RACES.find((r) => r.id === value)!.name;
  if (key === 'finery') return FINERY[value as keyof typeof FINERY].name;
  if (key === 'part') return PARTS[value as keyof typeof PARTS].name;
  if (key === 'breath') return TECHNIQUES[value as keyof typeof TECHNIQUES].name;
  return NAMES[value] ?? titled(value);
};

const short = (text: string): string => (text.length > 46 ? `${text.slice(0, 44).trimEnd()}\u2026` : text);
const options = (list: { id: string; name?: unknown; about?: unknown }[]): Option[] => list.map((x) => ({ value: x.id, label: nameOf(x) }));

/** Where the designer is in the file. */
interface At { draft: SystemDef; pick: Pick; path: Path; trail: string[] }

/** What the person who is speaking can point at: things on their planet, or out in space. */
const pointedOutBy = ({ draft, path }: At): { id: string; name: string }[] => {
  const who = (valueAt(draft, path.slice(0, path.lastIndexOf('nodes'))) as { who?: string }).who;
  const station = draft.people.find((p) => p.id === who)?.station;
  const land = draft.planets.map((p) => p.land).find((l) => l?.stations.some((s) => s.id === station));
  if (land) return [...land.stations, ...land.derelicts, ...land.ruins];
  return [...draft.planets, ...draft.stations, ...draft.wormholes, ...draft.fields, ...draft.clouds, ...draft.spheres, ...draft.rings, ...draft.derelicts, ...draft.ruins, ...draft.fortresses, ...draft.birds, ...draft.holes, ...draft.comets, ...draft.freighters, ...draft.trains];
};

/** Things in the draft that a value can name. Null for values that are just text. */
const namesFor = (key: string, at: At): Option[] | null => {
  const { draft, path, trail } = at;
  const spaces = [...draft.planets, ...draft.stations, ...draft.wormholes, ...draft.fields, ...draft.clouds, ...draft.spheres, ...draft.rings, ...draft.derelicts, ...draft.ruins, ...draft.fortresses, ...draft.birds, ...draft.holes];
  const lands = draft.planets.flatMap((p) => p.land ?? []);
  switch (key) {
    case 'facing': return options([draft.star, ...spaces]);
    case 'faction': case 'with': case 'rivals': case 'friends': return options(draft.factions.filter((f) => !((key === 'rivals' || key === 'friends') && path[0] === 'factions' && draft.factions[path[1] as number] === f)));
    case 'station': return options(stationsIn(draft));
    case 'field': return options(draft.fields.filter((f) => f.kind === 'rock' && f.radius >= 3000));
    case 'who': return options(draft.people);
    case 'of': return options([draft.star, ...draft.planets, ...draft.stations].filter((x) => reflected(draft, { id: '', of: x.id, position: [0, 0, 0] })));
    case 'to': return options([draft.star, ...spaces, ...draft.comets, ...draft.freighters, ...draft.trains, ...lands.flatMap((l) => [...l.stations, ...l.derelicts, ...l.ruins])]);
    case 'shows': return options(pointedOutBy(at));
    case 'group': return options([...draft.raiders, ...lands.flatMap((l) => l.raiders)]);
    case 'after': return options(draft.stories.filter((_, i) => path[1] !== i));
    case 'reveals': return options([...draft.wormholes.filter((w) => w.hidden), ...draft.fields.filter((f) => f.kind === 'debris')]);
    case 'key': return trail.at(-2) !== 'gate' && trail.at(-1) !== 'gate' ? null : options([draft, ...lands].flatMap((x) => [...x.derelicts, ...x.ruins]).flatMap((x) => x.key ?? []));
    case 'then': {
      // The talk this answer is part of.
      const nodes = valueAt(draft, path.slice(0, path.lastIndexOf('nodes') + 1)) as { id: string; says: string }[];
      return nodes.map((n) => ({ value: n.id, label: short(n.says) }));
    }
    case 'next': case 'leads': {
      if (path[0] !== 'stories') return [];
      const steps = valueAt(draft, path.slice(0, 3)) as { id: string; task: string }[];
      return [...(key === 'leads' ? [{ value: 'next', label: 'On to the next step' }] : []), { value: 'end', label: 'To its end' }, ...steps.map((x) => ({ value: x.id, label: short(x.task) }))];
    }
    default: return null;
  }
};

const NONE: Record<string, string> = { theme: 'None', faction: 'Nobody', next: 'On to the next step', leads: 'No', then: 'The talk ends', finery: 'None', part: 'None', 'reward.shape': 'None', 'reward.skin': 'None', reveals: 'Nothing', breath: 'Box breathing', shows: 'Nothing', after: 'At any time', group: 'Any', key: 'None, it stands open' };
const ONE: Record<string, string> = { doors: 'door', tunnels: 'tunnel', path: 'point', nodes: 'thing to say', choices: 'answer', steps: 'step', standing: 'faction', relations: 'pair', route: 'point' };

const wordsFor = (key: string, trail: string[]): { label: string; note?: string } => {
  const words = WORDS[`${trail.at(-1)}.${key}`] ?? WORDS[key] ?? titled(key);
  return typeof words === 'string' ? { label: words } : { label: words[0], note: words[1] };
};

const limit = (schema: Schema, check: 'min_length' | 'max_length'): number | undefined => {
  const found = schema.def.checks?.map((c) => c._zod.def).find((d) => d.check === check);
  return check === 'min_length' ? found?.minimum : found?.maximum;
};

/** The simplest value that a field takes, for things that are switched on or added. */
const startOf = (field: Field): unknown => {
  switch (field.kind) {
    case 'text': return field.must ? 'Something' : '';
    case 'number': return Math.max(field.min, Math.min(field.max, field.min < 0 ? 5 : field.whole ? Math.max(1, field.min) : field.min + (field.max - field.min) * 0.25));
    case 'seed': return 1;
    case 'yes-no': return false;
    case 'colour': return '#ffd9a0';
    case 'point': return [0, 0, 0];
    case 'direction': return [1, 0, 0];
    case 'pair': return [field.min, field.max];
    case 'choice': return field.none === null ? field.options[0]?.value : undefined;
    case 'many': return field.options.slice(0, field.least).map((o) => o.value);
    case 'group': return field.start === null ? startOfAll(field.fields) : undefined;
    case 'list': return [];
  }
};
const startOfAll = (fields: Field[]): object =>
  Object.fromEntries(fields.map((f) => [f.key, startOf(f)]).filter(([, v]) => v !== undefined));

const freshId = (list: unknown, stem: string): string => {
  const taken = new Set((Array.isArray(list) ? list : []).map((x: { id?: string }) => x.id));
  let n = 1;
  while (taken.has(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
};

/** What to add to a list. Most kinds of thing need more thought than the simplest value of each part. */
const newItem = (key: string, at: At, list: unknown): unknown => {
  const { draft } = at;
  if (key === 'nodes') return { id: freshId(list, 'part'), says: 'And another thing.', choices: [{ says: 'Goodbye.' }] };
  if (key === 'choices') return { says: 'Go on.' };
  if (key === 'doors') return { towards: [1, 0, 0], radius: 1500 };
  if (key === 'standing') return draft.factions[0] && { faction: draft.factions[0].id, by: 5 };
  if (key === 'relations') return draft.factions[1] && { faction: draft.factions[0]!.id, with: draft.factions[1].id, by: 20 };
  if (key === 'steps') return { id: freshId(list, 'step'), task: `Fly to ${draft.star.name}`, do: 'go', to: draft.star.id };
  if (key === 'route') {
    const points = (Array.isArray(list) ? list : []) as number[][];
    const [a, b] = [points.at(-1), points[0]];
    // Half way back to the start, and off to one side so that it is not in line.
    return a && b ? [(a[0]! + b[0]!) / 2 + 5000, (a[1]! + b[1]!) / 2, (a[2]! + b[2]!) / 2 + 5000].map(Math.round) : [0, 0, 0];
  }
  return undefined;
};

/** A step of another kind, keeping what the two have in common. */
export const stepOf = (draft: SystemDef, step: Record<string, unknown>, kind: string): object => {
  const { id, task, next, reward } = step;
  const who = step.who ?? draft.people[0]?.id;
  const talk = { id: 'start', says: 'There you are.', choices: [{ says: 'Here I am.', leads: 'next' }] };
  const rest = kind === 'talk' ? { who, nodes: [talk] } : kind === 'go' || kind === 'ping' || kind === 'zip' ? { to: draft.star.id } : kind === 'still' ? { to: draft.star.id, seconds: 48 } : kind === 'bring' ? { who, good: 'food', count: 5 } : kind === 'race' ? { race: RACES[0]!.id }
    : { ...(draft.factions[0] ? { faction: draft.factions[0].id } : draft.raiders[0] ? { group: draft.raiders[0].id } : {}), count: 3 };
  return { id, task, ...(next !== undefined && { next }), ...(reward !== undefined && { reward }), do: kind, ...rest };
};

const fieldOf = (key: string, outer: Schema, at: At): Field | null => {
  let schema = outer;
  let optional = false;
  while (schema.def.type === 'default' || schema.def.type === 'optional') {
    optional ||= schema.def.type === 'optional';
    schema = schema.def.innerType!;
  }
  const { trail, pick } = at;
  const base = { key, ...wordsFor(key, trail) };
  const none = optional ? NONE[key] ?? 'None' : null;
  const refs = namesFor(key, at);
  if (refs && schema.def.type === 'array') return { ...base, kind: 'many', options: refs, least: limit(schema, 'min_length') ?? 0, most: limit(schema, 'max_length') ?? 99 };
  if (refs && schema.def.type !== 'object') return refs.length > 0 || !optional ? { ...base, kind: 'choice', options: refs, none } : null;
  if (outer === (colour as unknown) || schema === (colour as unknown)) return { ...base, kind: 'colour' };
  switch (schema.def.type) {
    case 'string': return { ...base, kind: 'text', most: schema.maxLength ?? 40, long: LONG.has(key), must: (schema.minLength ?? 0) > 0 };
    case 'number': return key === 'seed' ? { ...base, kind: 'seed' }
      : { ...base, kind: 'number', min: Number.isFinite(schema.minValue) ? schema.minValue! : 0, max: Number.isFinite(schema.maxValue) ? schema.maxValue! : MAX_EXTENT, whole: Boolean(schema.isInt) };
    case 'boolean': return { ...base, kind: 'yes-no' };
    case 'enum': {
      const all = schema.options!.filter((o) => key !== 'design' || pick.list !== 'stations' || (o === 'port') === (pick.ground !== null));
      return all.length > 1 ? { ...base, kind: 'choice', options: all.map((value) => ({ value, label: nameFor(key, value) })), none } : null;
    }
    case 'tuple': return schema.def.items!.length === 2 ? { ...base, kind: 'pair', min: 4, max: 200 } : { ...base, kind: schema === (position as unknown) ? 'point' : 'direction' };
    case 'object': {
      const fields = fieldsOf(schema, { ...at, path: [...at.path, key], trail: [...trail, key] });
      const start = key === 'land' ? {} : key === 'gate' ? {} : key === 'reward' ? { credits: 500 } : key === 'needs' ? {} : key === 'storms' ? { minutes: 10, seconds: 40 }
        : key === 'key' ? { id: freshId([...at.draft.derelicts, ...at.draft.ruins].flatMap((x) => x.key ?? []), 'key'), name: 'An old key' }
        : key === 'core' ? { id: `${pick.id.slice(0, 34)}-core`, name: 'Inner light', radius: 2000, colour: '#ffd9a0' } : startOfAll(fields);
      return { ...base, kind: 'group', fields, start: optional ? start : null };
    }
    case 'array': {
      const element = schema.def.element!;
      const size = { least: limit(schema, 'min_length') ?? 0, most: limit(schema, 'max_length') ?? 99 };
      if (element.def.type === 'enum') return { ...base, kind: 'many', options: element.options!.map((value) => ({ value, label: nameFor(key, value) })), ...size };
      const path = [...at.path, key];
      const values = (valueAt(at.draft, path) ?? []) as Record<string, unknown>[];
      const items = values.map((value, i) => {
        const inside = { ...at, path: [...path, i], trail: [...trail, key] };
        const chosen = element.def.type === 'union' ? element.def.options!.find((o) => o.shape!.do!.def.values![0] === value.do)! : element;
        const fields = chosen.def.type === 'tuple' ? [{ key: '', label: `Point ${i + 1}`, kind: 'point' as const }] : fieldsOf(chosen, inside);
        return { title: titleOf(key, value, i), fields };
      });
      const start = newItem(key, at, values);
      return start === undefined ? null : { ...base, kind: 'list', spare: optional, ...size, one: ONE[key] ?? 'item', items, start };
    }
    default: return null;
  }
};

const titleOf = (key: string, value: Record<string, unknown>, i: number): string => {
  if (key === 'nodes' || key === 'choices') return short(String(value.says));
  if (key === 'steps') return `${i + 1}. ${short(String(value.task))}`;
  return `${titled(ONE[key] ?? 'item')} ${i + 1}`;
};

const fieldsOf = (schema: Schema, at: At): Field[] => {
  const all = Object.entries(schema.shape!).filter(([key]) => !HIDDEN.has(key));
  const fields = all.flatMap(([key, inner]) => {
    if (key === 'do') {
      const first = at.path.at(-1) === 0;
      return first ? [] : [{ key, label: 'What to do', kind: 'choice' as const, none: null, options: ['talk', 'go', 'bring', 'ping', 'zip', 'still', 'defeat', 'race'].map((value) => ({ value, label: NAMES[value]! })) }];
    }
    const field = fieldOf(key, inner, at);
    // Small talk is not part of a story, so it cannot move one on.
    if (key === 'leads' && at.path[0] !== 'stories') return [];
    return field ? [field] : [];
  });
  // What is said reads better before what comes of it.
  return at.trail.at(-1) === 'steps' ? fields.sort((a, b) => STEP_ORDER.indexOf(a.key) - STEP_ORDER.indexOf(b.key)) : fields;
};
const STEP_ORDER = ['do', 'task', 'race', 'win', 'who', 'to', 'good', 'group', 'faction', 'count', 'breath', 'seconds', 'nodes', 'reward', 'next'];

/** Everything the player can fill in about something. */
export const formFor = (draft: SystemDef, pick: Pick, path: Path): Field[] => {
  const { shape } = systemSchema as unknown as { shape: Record<string, Schema> };
  const at: At = { draft, pick, path, trail: [pick.list] };
  if (pick.list === 'system') return ['name', 'author', 'description', 'theme', 'peaceful', 'sky', 'storms'].flatMap((key) => fieldOf(key, shape[key]!, at) ?? []);
  if (pick.list === 'star' || pick.list === 'spawn') return fieldsOf(shape[pick.list]!, at);
  const list = (pick.ground === null ? shape[pick.list]! : landShape(shape)[pick.list]!);
  let schema = list;
  while (!schema.def.element) schema = schema.def.innerType!;
  return fieldsOf(schema.def.element, at);
};

const landShape = (shape: Record<string, Schema>): Record<string, Schema> => {
  let planet = shape.planets!;
  while (!planet.def.element) planet = planet.def.innerType!;
  return planet.def.element.shape!.land!.def.innerType!.shape!;
};

export const isListName = (list: Pick['list']): list is ListName => list !== 'system' && list !== 'star' && list !== 'spawn';
