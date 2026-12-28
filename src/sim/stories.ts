import { type Moment, type TechniqueId, SETTLE, TECHNIQUES, breathingTime, momentAt } from './breathing';
import { FROM } from './standing';
import { changeStanding, factionOf, standingWith } from './factions';
import { changeRelation } from './relations';
import { GOODS, adjustHold, holdSpace } from './goods';
import { distance, length } from './math';
import { FINERY, PARTS, SHIP_SHAPES } from './parts';
import { RACES } from './race/events';
import { SKINS } from './race/skins';
import type { Raider } from './raiders';
import { type ChoiceDef, type ConversationDef, type NodeDef, type PersonDef, type RewardDef, type StepDef, type StoryDef, readRef } from './story-file';
import type { SystemDef } from './system';
import { type Place, type World, type WorldEvent, knownPlaces } from './world';

/** How close to be, from its surface, to ping something, and to zip past it. That takes thrusters. */
export const PING_RANGE = 6000;
export const ZIP_RANGE = 1500;
export const ZIP_SPEED = 600;
/** Slower than this counts as being still. */
export const STILL_SPEED = 30;

/** How far along one pilot is with one story. */
export interface Thread {
  step: string;
  /** For steps with something to count. */
  count: number;
  done: boolean;
}

/** A story, and the system it belongs to. */
export interface Tale {
  key: string;
  system: SystemDef;
  def: StoryDef;
}

/** Something a person at a station has to say. */
export type Topic =
  | { kind: 'story'; person: PersonDef; tale: Tale; step: StepDef; isNew: boolean }
  | { kind: 'chat'; person: PersonDef; conversation: ConversationDef; key: string };

/** Where the pilot is for the purposes of a story: on a planet still counts as being in its system. */
export const systemOf = (world: World): string => world.def.ground?.system ?? world.def.id;

export const talesOf = (systems: Iterable<SystemDef>): Tale[] =>
  [...systems].flatMap((system) => system.stories.map((def) => ({ key: `${system.id}/${def.id}`, system, def })));

const threadOf = (world: World, tale: Tale): Thread | undefined => world.pilot.stories[tale.key];

/** The step the pilot is on, or null if the story is not under way. A step may have gone since if the story was rewritten. */
export const stepNow = (world: World, tale: Tale): StepDef | null => {
  const thread = threadOf(world, tale);
  return thread && !thread.done ? tale.def.steps.find((s) => s.id === thread.step) ?? tale.def.steps[1]! : null;
};

export const activeTales = (world: World): Tale[] => world.tales.filter((tale) => stepNow(world, tale) !== null);

const isOnOffer = (world: World, tale: Tale): boolean => {
  if (threadOf(world, tale)) return false;
  const { after, standing } = tale.def.needs ?? {};
  if (after) {
    const { system, id } = readRef(after, tale.system.id);
    if (!world.pilot.stories[`${system}/${id}`]?.done) return false;
  }
  const faction = standing && tale.system.factions.find((f) => f.id === standing.faction);
  return !faction || standingWith(world, faction) >= FROM[standing!.level];
};

/** The person a step is about, wherever they are. */
export const personIn = (world: World, tale: Tale, step: StepDef): { system: string; person: PersonDef } | null => {
  if (step.do !== 'talk' && step.do !== 'bring') return null;
  const { system, id } = readRef(step.who, tale.system.id);
  const person = world.network.find((s) => s.id === system)?.people.find((p) => p.id === id);
  return person ? { system, person } : null;
};

const isAt = (world: World, station: string, found: { system: string; person: PersonDef } | null): found is { system: string; person: PersonDef } =>
  found !== null && found.system === systemOf(world) && found.person.station === station;

/** Everyone at a station with something to say, and what it is. Stories come before small talk. */
export const topicsAt = (world: World, station: string): Topic[] => {
  const topics: Topic[] = [];
  for (const tale of world.tales) {
    const step = stepNow(world, tale);
    const at = step ?? (isOnOffer(world, tale) ? tale.def.steps[0]! : null);
    const found = at && personIn(world, tale, at);
    if (at && isAt(world, station, found)) topics.push({ kind: 'story', person: found.person, tale, step: at, isNew: step === null });
  }
  const here = systemOf(world);
  for (const person of world.def.people.filter((p) => p.station === station)) {
    const all = world.def.conversations.filter((c) => c.who === person.id).map((conversation) => ({ conversation, key: `${here}/${conversation.id}` }));
    // Something new if there is anything, or else whatever they said longest ago.
    const next = all.find(({ key }) => !world.pilot.heard.includes(key)) ?? all.sort((a, b) => world.pilot.heard.lastIndexOf(a.key) - world.pilot.heard.lastIndexOf(b.key))[0];
    if (next) topics.push({ kind: 'chat', person, ...next });
  }
  return topics;
};

/** True for the ships that a step wants shot down. */
const isWanted = (tale: Tale, step: StepDef & { do: 'defeat' }, ship: { groupId: string; faction?: string | null | undefined }): boolean =>
  step.group ? ship.groupId === readRef(step.group, tale.system.id).id : ship.faction === step.faction;

/** The nearest ship that a step wants shot down. Reflections count, or the pilot would know which ones are real. */
const quarryFor = (world: World, tale: Tale, step: StepDef & { do: 'defeat' }): Raider | null => {
  if (step.group && readRef(step.group, tale.system.id).system !== systemOf(world)) return null;
  const range = (r: Raider): number => distance(r.position, world.ship.position);
  return world.raiders.filter((r) => r.alive && !r.leaving && isWanted(tale, step, r)).sort((a, b) => range(a) - range(b))[0] ?? null;
};

/** How near is near enough to be still by something. A star is best seen from further off, and is a good deal safer from there. */
const stillRange = (place: Place): number => (place.kind === 'star' ? place.radius * 3 : PING_RANGE);

/** How long the pilot has been still by the place a step is about, or null if they are not close enough. */
const stillBy = (world: World, tale: Tale, step: StepDef & { do: 'still' }): number | null => {
  const { system, id } = readRef(step.to, tale.system.id);
  const place = system === systemOf(world) && world.relaunchIn <= 0 ? world.places.find((p) => p.id === id) : undefined;
  return place && distance(place.position, world.ship.position) - place.radius < stillRange(place) ? world.stillness : null;
};

const stillness = (world: World, tale: Tale, step: StepDef & { do: 'still' }): string => {
  const still = stillBy(world, tale, step);
  const place = world.places.find((p) => p.id === readRef(step.to, tale.system.id).id);
  const { name, how } = TECHNIQUES[breathOf(step)];
  if (!still) return `Stop within ${Math.floor((place ? stillRange(place) : PING_RANGE) / 1000)} km. ${name}: ${how}`;
  const now = momentAt(breathOf(step), step.seconds, still);
  return now && now.breath > 0 ? `${name}, breath ${now.breath} of ${now.breaths}` : `${name}: ${how}`;
};

const breathOf = (step: StepDef & { do: 'still' }): TechniqueId => step.breath ?? 'box';
/** How long the pilot has to be still for, from when they stop. */
export const stillFor = (step: StepDef & { do: 'still' }): number => SETTLE + breathingTime(breathOf(step), step.seconds);

/** The step of being still that the pilot is in the middle of, for the story they are following, and how long they have been. */
const stillNow = (world: World): { step: StepDef & { do: 'still' }; still: number } | null => {
  const tale = followed(world);
  const step = tale && stepNow(world, tale);
  if (step?.do !== 'still') return null;
  const still = stillBy(world, tale!, step);
  return still ? { step, still } : null;
};

/** How far through being still the pilot is, from 0 to 1. */
export const calmOf = (world: World): number => {
  const now = stillNow(world);
  return now ? Math.min(1, now.still / stillFor(now.step)) : 0;
};

/** The breath that the pilot is on, if they are being still for the story they are following. */
export const breathNow = (world: World): Moment & { name: string } | null => {
  const now = stillNow(world);
  const moment = now && momentAt(breathOf(now.step), now.step.seconds, now.still);
  return moment && { ...moment, name: TECHNIQUES[breathOf(now.step)].name };
};

/** The outpost that a race starts from, and the system that is in. */
const hostOf = (step: StepDef & { do: 'race' }): { system: string; id: string } => {
  const { surface, station } = RACES.find((r) => r.id === step.race)!;
  return { system: surface.split('/')[0]!, id: station };
};

/** What the pilot has to do now, and where, if that is somewhere they can see from here. It `isLost` if it is here but still has to be found. For ships to shoot down, `quarry` is the nearest, and they are `away` if none are left for now. */
export const objective = (world: World, tale: Tale): { task: string; progress: string | null; system: string; place: Place | null; isLost: boolean; quarry: Raider | null; away: boolean } | null => {
  const step = stepNow(world, tale);
  if (!step) return null;
  const target = step.do === 'go' || step.do === 'ping' || step.do === 'zip' || step.do === 'still' ? readRef(step.to, tale.system.id)
    : step.do === 'race' ? hostOf(step)
    : step.do === 'defeat' ? { system: readRef(step.group ?? '', tale.system.id).system, id: '' }
    : (() => { const found = personIn(world, tale, step); return { system: found?.system ?? tale.system.id, id: found?.person.station ?? '' }; })();
  const progress = step.do === 'defeat' ? `${threadOf(world, tale)!.count} of ${step.count}`
    : step.do === 'ping' ? `Press V within ${PING_RANGE / 1000} km` : step.do === 'zip' ? `${ZIP_SPEED} m/s or more, within ${ZIP_RANGE / 1000} km`
    : step.do === 'still' ? stillness(world, tale, step)
    : step.do === 'race' ? (step.win ? `Win it to carry on` : 'Any place will do')
    : step.do === 'bring' ? `${Math.min(step.count, world.hold[step.good] ?? 0)} of ${step.count} ${GOODS[step.good].name.toLowerCase()} aboard` : null;
  const near = target.system === systemOf(world);
  const quarry = step.do === 'defeat' ? quarryFor(world, tale, step) : null;
  // From space, something on a planet is reached through the planet.
  const planet = near && !world.def.ground ? world.def.planets.find((p) => p.land && (step.do === 'defeat' ? !quarry && p.land.raiders.some((r) => isWanted(tale, step, { groupId: r.id, faction: r.faction }))
    : [...p.land.stations, ...p.land.derelicts, ...p.land.ruins].some((x) => x.id === target.id))) : undefined;
  const place = near ? knownPlaces(world).find((p) => p.id === (planet?.id ?? target.id)) ?? null : null;
  const fights = step.do === 'defeat' && world.raiders.some((r) => isWanted(tale, step, r));
  return {
    task: step.task, progress, place, quarry, system: quarry ? systemOf(world) : target.system,
    isLost: near && !place && world.places.some((p) => p.id === target.id), away: near && fights && !quarry,
  };
};

/** Gives the reward, as far as there is room for it. Returns what was given, in words. */
const give = (world: World, reward: RewardDef | undefined, tale: Tale | null, events: WorldEvent[]): string[] => {
  if (!reward) return [];
  const { pilot, hold, stats } = world;
  const got: string[] = [];
  if (reward.credits) {
    pilot.credits += reward.credits;
    got.push(`${reward.credits.toLocaleString('en-GB')} credits`);
  }
  if (reward.goods) {
    const count = Math.min(reward.goods.count, holdSpace(hold, stats));
    adjustHold(hold, reward.goods.good, count);
    if (count > 0) got.push(`${count} ${GOODS[reward.goods.good].name.toLowerCase()}`);
  }
  if (reward.part && !pilot.parts.includes(reward.part)) {
    pilot.parts.push(reward.part);
    got.push(PARTS[reward.part].name);
  }
  if (reward.shape && !pilot.shapes.includes(reward.shape)) {
    pilot.shapes.push(reward.shape);
    got.push(`a new shape for your ship: ${SHIP_SHAPES[reward.shape].name}`);
  }
  if (reward.skin && !pilot.skins.includes(reward.skin)) {
    pilot.skins.push(reward.skin);
    got.push(`paint for your racer: ${SKINS[reward.skin].name}`);
  }
  if (reward.finery && !pilot.finery.includes(reward.finery)) {
    pilot.finery.push(reward.finery);
    got.push(FINERY[reward.finery].name);
  }
  for (const { faction, by } of reward.standing ?? []) {
    const def = tale?.system.factions.find((f) => f.id === faction) ?? factionOf(world, faction);
    if (def) changeStanding(world, def, by, events);
  }
  for (const { faction, with: other, by } of reward.relations ?? []) {
    const [a, b] = [faction, other].map((id) => tale?.system.factions.find((f) => f.id === id) ?? factionOf(world, id));
    if (a && b) changeRelation(world, a, b, by, events);
  }
  if (reward.reveals && (!tale || tale.system.id === world.def.id)) {
    const place = world.places.find((p) => p.id === reward.reveals);
    if (place && !place.detected) {
      place.detected = true;
      got.push(`the way to ${place.name}`);
    }
  }
  return got;
};

/** Finishes the step the pilot is on and starts another. */
const moveOn = (world: World, tale: Tale, from: StepDef, to: string | undefined, events: WorldEvent[]): void => {
  const { steps } = tale.def;
  const isNew = !threadOf(world, tale);
  const name = to === undefined || to === 'next' ? from.next : to;
  world.stillness = 0;
  const next = name === 'end' ? undefined : name === undefined ? steps[steps.indexOf(from) + 1] : steps.find((s) => s.id === name);
  const got = give(world, from.reward, tale, events);
  world.pilot.stories[tale.key] = { step: next?.id ?? from.id, count: 0, done: !next };
  if (next) world.pilot.following = tale.key;
  else if (world.pilot.following === tale.key) world.pilot.following = activeTales(world)[0]?.key ?? null;
  events.push({ type: 'story', phase: !next ? 'over' : isNew ? 'begun' : 'step', name: tale.def.name, task: next?.task ?? null, got });
};

export const nodesOf = (topic: Topic): NodeDef[] => (topic.kind === 'chat' ? topic.conversation.nodes : topic.step.do === 'talk' ? topic.step.nodes : []);

/** Says something to them. Returns what they say back, or null if that was the end of it. */
export const answer = (world: World, topic: Topic, choice: ChoiceDef | null, events: WorldEvent[]): NodeDef | null => {
  const { heard } = world.pilot;
  const shown = choice?.shows ? world.places.find((p) => p.id === choice.shows) : undefined;
  if (shown) {
    // Even something hidden can be found once somebody has said where it is.
    shown.named = shown.detected = true;
    events.push({ type: 'lead', place: shown });
  }
  if (choice?.reward) {
    // Small talk pays once, however often it is had.
    const receipt = topic.kind === 'chat' ? `${topic.key}!` : null;
    if (!receipt || !heard.includes(receipt)) {
      const got = give(world, choice.reward, topic.kind === 'story' ? topic.tale : null, events);
      if (got.length > 0) events.push({ type: 'story', phase: 'given', name: topic.person.name, task: null, got });
      if (receipt) heard.push(receipt);
    }
  }
  const nodes = nodesOf(topic);
  const next = choice?.then ? nodes.find((n) => n.id === choice.then) ?? null : null;
  if (topic.kind === 'chat') {
    const said = [nodes.find((n) => !choice || n.choices.includes(choice)), next].flatMap((n) => n?.id ?? []);
    world.pilot.notes[topic.key] = [...new Set([...(world.pilot.notes[topic.key] ?? []), ...said])];
  }
  if (next) return next;
  if (topic.kind === 'chat') {
    // Only the order matters.
    world.pilot.heard = [...heard.filter((key) => key !== topic.key), topic.key].slice(-2000);
  } else if (choice?.leads) moveOn(world, topic.tale, topic.step, choice.leads, events);
  return null;
};

/** True if the pilot has everything this person asked for. */
export const canDeliver = (world: World, topic: Topic): boolean =>
  topic.kind === 'story' && topic.step.do === 'bring' && (world.hold[topic.step.good] ?? 0) >= topic.step.count;

export const deliver = (world: World, topic: Topic, events: WorldEvent[]): boolean => {
  if (!canDeliver(world, topic) || topic.kind !== 'story' || topic.step.do !== 'bring') return false;
  adjustHold(world.hold, topic.step.good, -topic.step.count);
  moveOn(world, topic.tale, topic.step, undefined, events);
  return true;
};

/** Puts a story's next step on the screen, or takes it off. Nothing is lost by leaving one for later. */
export const follow = (world: World, tale: Tale | null): void => {
  world.pilot.following = tale?.key ?? null;
};

/** The story the pilot is following, if there is one. */
export const followed = (world: World): Tale | null => {
  const tale = world.tales.find((t) => t.key === world.pilot.following);
  return tale && stepNow(world, tale) ? tale : null;
};

/** Moves on the stories that were waiting for a race. Also called straight after one, while the pilot is still at the outpost. */
export const checkRaces = (world: World, events: WorldEvent[]): void => {
  for (const tale of world.tales) {
    const step = stepNow(world, tale);
    if (step?.do !== 'race') continue;
    const best = world.pilot.races[step.race];
    if (best && (!step.win || best.place === 1)) moveOn(world, tale, step, undefined, events);
  }
};

/** Watches for steps that are finished by flying somewhere or shooting somebody down. */
export const stepStories = (world: World, events: WorldEvent[], dt = 0): void => {
  const here = systemOf(world);
  const happened = [...events];
  checkRaces(world, events);
  for (const tale of world.tales) {
    const step = stepNow(world, tale);
    if (step?.do === 'go') {
      const { system, id } = readRef(step.to, tale.system.id);
      const place = system === here ? world.places.find((p) => p.id === id) : undefined;
      // Close enough to have a proper look, and not from the other side of a wall.
      if (place && world.relaunchIn <= 0 && (!place.enclosure || place.enclosure === world.sphere?.id)
        && distance(place.position, world.ship.position) < Math.min(place.chartRadius, place.radius + 3000)) moveOn(world, tale, step, undefined, events);
    } else if (step?.do === 'ping' || step?.do === 'zip') {
      const { system, id } = readRef(step.to, tale.system.id);
      const place = system === here ? world.places.find((p) => p.id === id) : undefined;
      if (!place || world.relaunchIn > 0) continue;
      const gap = distance(place.position, world.ship.position) - place.radius;
      if (step.do === 'ping' ? gap < PING_RANGE && happened.some((e) => e.type === 'scan') : gap < ZIP_RANGE && length(world.ship.velocity) >= ZIP_SPEED) moveOn(world, tale, step, undefined, events);
    } else if (step?.do === 'still') {
      const still = stillBy(world, tale, step) ?? 0;
      const guided = still > 0 && tale === followed(world);
      // The first breath starts here, even for a pilot who drifted in.
      if (!guided && tale === followed(world)) world.stillness = 0;
      if (still >= stillFor(step)) {
        if (guided) events.push({ type: 'breath', part: 'over' });
        moveOn(world, tale, step, undefined, events);
      } else if (guided) {
        const now = momentAt(breathOf(step), step.seconds, still);
        const before = momentAt(breathOf(step), step.seconds, Math.max(0, still - dt));
        if (now && now.turn !== before?.turn) events.push({ type: 'breath', part: now.part });
      }
    } else if (step?.do === 'defeat') {
      const group = step.group ? readRef(step.group, tale.system.id) : null;
      if (group && group.system !== here) continue;
      const thread = threadOf(world, tale)!;
      for (const event of happened) {
        if (event.type !== 'raider-destroyed' || event.bounty === null) continue;
        if (isWanted(tale, step, event.raider)) thread.count += 1;
      }
      if (thread.count >= step.count) moveOn(world, tale, step, undefined, events);
    }
  }
};
