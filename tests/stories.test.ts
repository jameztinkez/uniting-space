import { describe, expect, it } from 'vitest';
import { loadSystems, withDialogue } from '../src/data/systems';
import firstLight from '../src/data/first-light.json';
import { damageTarget } from '../src/sim/combat';
import { standingWith } from '../src/sim/factions';
import { fitPart, partProblem, toggleFinery } from '../src/sim/market';
import { add, scale, sub, vec } from '../src/sim/math';
import { FINERY_IDS, PARTS, PRIZE_IDS, SLOTS, partsFor, powerSupply, starterLoadout, statsFor } from '../src/sim/parts';
import { createPilot, parseProgress, progressOf } from '../src/sim/pilot';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S, forwardOf } from '../src/sim/ship';
import { type Topic, answer, canDeliver, deliver, follow, followed, nodesOf, objective, stepNow, stepStories, topicsAt } from '../src/sim/stories';
import { type DialogueFile, readRef } from '../src/sim/story-file';
import { networkProblems, parseSystem } from '../src/sim/system';
import { createUniverse, descend, surfaceBelow } from '../src/sim/travel';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const SYSTEMS = loadSystems();
const [HOME] = SYSTEMS;
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const start = (): World => createWorld(HOME!, S, createPilot(), SYSTEMS);
const tale = (world: World, id: string) => world.tales.find((t) => t.def.id === id)!;
const topic = (world: World, station: string, id: string): Topic => {
  const found = topicsAt(world, station).find((t) => (t.kind === 'story' ? t.tale.def.id : t.conversation.id) === id);
  if (!found) throw new Error(`nobody at ${station} is talking about ${id}`);
  return found;
};
/** Walks a talk to a choice that moves the story, taking the shortest way there. */
const agree = (world: World, about: Topic, leads = 'next'): WorldEvent[] => {
  const events: WorldEvent[] = [];
  const nodes = nodesOf(about);
  const paths = [[nodes[0]!]].map((p) => ({ nodes: p, choices: [] as (typeof nodes)[0]['choices'] }));
  for (const path of paths) {
    const at = path.nodes.at(-1)!;
    const last = at.choices.find((c) => c.leads === leads);
    if (last) {
      for (const choice of [...path.choices, last]) answer(world, about, choice, events);
      return events;
    }
    for (const c of at.choices) {
      const next = nodes.find((n) => n.id === c.then);
      if (next && !path.nodes.includes(next)) paths.push({ nodes: [...path.nodes, next], choices: [...path.choices, c] });
    }
  }
  throw new Error(`no way to ${leads}`);
};
const flyTo = (world: World, id: string): WorldEvent[] => {
  const place = world.places.find((p) => p.id === id)!;
  world.raiders = [];
  world.ship.position = world.ship.previousPosition = add(place.position, vec(0, 0, place.radius + 500));
  world.ship.velocity = vec();
  return step(world);
};
const shootDown = (world: World, group: string, count: number): WorldEvent[] => {
  const events: WorldEvent[] = [];
  for (const raider of world.raiders.filter((r) => r.groupId === group).slice(0, count)) damageTarget(world, raider, 9999, events);
  return events;
};

describe('people', () => {
  it('are somewhere to be found, and everyone has something to say', () => {
    for (const def of SYSTEMS) {
      const world = createWorld(def, S, createPilot(), SYSTEMS);
      const stations = [...def.stations, ...def.planets.flatMap((p) => p.land?.stations ?? [])];
      for (const person of def.people) {
        expect(stations.map((x) => x.id)).toContain(person.station);
        const speaks = def.conversations.some((c) => c.who === person.id) || def.stories.some((t) => t.steps.some((x) => (x.do === 'talk' || x.do === 'bring') && x.who === person.id));
        expect(speaks, person.id).toBe(true);
      }
      expect(def.stations.some((x) => topicsAt(world, x.id).length > 0)).toBe(true);
    }
  });

  it('say something new each time, then start again with what they said longest ago', () => {
    const world = start();
    const said = [1, 2, 3, 4, 5].map(() => {
      const about = topicsAt(world, 'concord-station').find((t) => t.kind === 'chat' && t.person.id === 'nub')!;
      answer(world, about, null, []);
      return about.kind === 'chat' ? about.conversation.id : '';
    });
    expect(said).toEqual(['nub-maps', 'nub-advice', 'nub-lions', 'nub-quiet', 'nub-maps']);
  });

  it('give what they give only once', () => {
    const world = createWorld(SYSTEMS[1]!, S, createPilot(), SYSTEMS);
    const about = topic(world, 'lantern-station', 'wick-lamp');
    const gift = () => {
      const choice = nodesOf(about).find((n) => n.id === 'thanks')!.choices.find((c) => c.reward)!;
      answer(world, about, choice, []);
    };
    const before = world.pilot.credits;
    gift();
    expect(world.pilot.credits).toBe(before + 150);
    gift();
    expect(world.pilot.credits).toBe(before + 150);
  });

  it('can put a hidden place on the charts', () => {
    const world = start();
    const door = world.places.find((p) => p.id === 'quiet-door')!;
    expect(door.detected).toBe(false);
    const about = topic(world, 'concord-station', 'nub-maps');
    answer(world, about, nodesOf(about).find((n) => n.id === 'map')!.choices[0]!, []);
    expect(door.detected).toBe(true);
  });
});

describe('a story', () => {
  it('is only begun by agreeing to it', () => {
    const world = start();
    const about = topic(world, 'concord-station', 'the-short-shelf');
    expect(about.kind === 'story' && about.isNew).toBe(true);
    answer(world, about, nodesOf(about)[0]!.choices.find((c) => !c.then && !c.leads)!, []);
    expect(world.pilot.stories).toEqual({});
    const [event] = agree(world, about);
    expect(event).toMatchObject({ type: 'story', phase: 'begun' });
    expect(followed(world)?.def.id).toBe('the-short-shelf');
    expect(topicsAt(world, 'concord-station').some((t) => t.kind === 'story' && t.tale.def.id === 'the-short-shelf')).toBe(false);
  });

  it('points at the planet when the next step is down on it, and at the town once there', () => {
    const universe = createUniverse(SYSTEMS, HOME!.id, null);
    agree(universe.current, topic(universe.current, 'concord-station', 'the-short-shelf'));
    const first = tale(universe.current, 'the-short-shelf');
    expect(objective(universe.current, first)).toMatchObject({ system: HOME!.id, progress: '0 of 4 medicine aboard', place: { id: 'haven' } });
    const haven = universe.current.places.find((p) => p.id === 'haven')!;
    const below = descend(universe, surfaceBelow(universe, haven)!);
    expect(objective(below, first)!.place!.id).toBe('landfall');
  });

  it('runs from start to finish: carrying, fighting, talking, and a prize at the end', () => {
    const universe = createUniverse(SYSTEMS, HOME!.id, null);
    const above = universe.current;
    agree(above, topic(above, 'concord-station', 'the-short-shelf'));
    const world = descend(universe, surfaceBelow(universe, above.places.find((p) => p.id === 'haven')!)!);
    const carrying = topic(world, 'landfall', 'the-short-shelf');
    expect(canDeliver(world, carrying)).toBe(false);
    expect(deliver(world, carrying, [])).toBe(false);
    world.hold.medicine = 5;
    const { credits } = world.pilot;
    expect(deliver(world, carrying, [])).toBe(true);
    expect(world.hold.medicine).toBe(1);
    expect(world.pilot.credits).toBe(credits + 700);
    agree(world, topic(world, 'landfall', 'the-short-shelf'));

    const story = tale(world, 'the-short-shelf');
    expect(objective(world, story)!.progress).toBe('0 of 3');
    stepStories(world, shootDown(world, 'cloud-rustlers', 3));
    expect(stepNow(world, story)!.id).toBe('done');
    const last = agree(world, topic(world, 'landfall', 'the-short-shelf'), 'end');
    expect(last).toContainEqual(expect.objectContaining({ type: 'story', phase: 'over', got: ['Running lights'] }));
    expect(world.pilot.finery).toEqual(['lamps']);
    expect(topicsAt(world, 'landfall').some((t) => t.kind === 'story')).toBe(false);
  });

  it('counts only the right ships, and only those the pilot shot down', () => {
    const world = start();
    const story = tale(world, 'room-for-the-others');
    world.pilot.stories[story.key] = { step: 'crew', count: 0, done: false };
    const crew = world.raiders.filter((r) => r.faction === 'shoal-crew');
    const others = world.raiders.filter((r) => r.faction !== 'shoal-crew');
    expect(crew.length).toBeGreaterThan(1);
    // Shots land as part of a step, so fire from inside one.
    const kill = (target: (typeof crew)[number]): void => {
      world.raiders = [target];
      target.alive = true;
      target.defences.hull = 1;
      target.defences.shield = 0;
      world.ship.position = world.ship.previousPosition = vec(0, 60_000, 0);
      target.position = target.previousPosition = add(world.ship.position, scale(forwardOf(world.ship), 300));
      world.ship.velocity = vec();
      world.bolts.length = 0;
      for (let i = 0; i < 120 && target.alive; i++) step(world, { fireLaser: true, aim: sub(target.position, world.ship.position) });
      expect(target.alive).toBe(false);
    };
    kill(others[0]!);
    expect(world.pilot.stories[story.key]!.count).toBe(0);
    kill(crew[0]!);
    kill(crew[1]!);
    expect(world.pilot.stories[story.key]!.count).toBe(2);
    expect(objective(world, story)!.progress).toBe('2 of 5');
  });

  it('notices when the pilot gets to where it leads', () => {
    const world = start();
    const story = tale(world, 'forty-thousand-goodbyes');
    world.pilot.stories[story.key] = { step: 'look', count: 0, done: false };
    step(world);
    expect(stepNow(world, story)!.id).toBe('look');
    expect(flyTo(world, 'old-faithless')).toContainEqual(expect.objectContaining({ type: 'story', phase: 'step' }));
    expect(stepNow(world, story)!.id).toBe('report');
  });

  it('can lead to another system', () => {
    const world = start();
    const story = tale(world, 'one-star-too-many');
    world.pilot.stories[story.key] = { step: 'keeper', count: 0, done: false };
    expect(objective(world, story)).toMatchObject({ system: 'lantern-reach', place: null });
    const there = createWorld(SYSTEMS[1]!, S, world.pilot, SYSTEMS);
    expect(objective(there, tale(there, 'one-star-too-many'))!.place!.id).toBe('lantern-station');
    expect(topic(there, 'lantern-station', 'one-star-too-many').person.id).toBe('wick');
  });

  it('waits for the one before it', () => {
    const world = start();
    const offered = () => topicsAt(world, 'unison').some((t) => t.kind === 'story');
    expect(offered()).toBe(false);
    world.pilot.stories['first-light/the-short-shelf'] = { step: 'done', count: 0, done: true };
    expect(offered()).toBe(true);
  });

  it('can branch, and be left for later without losing anything', () => {
    const world = createWorld(SYSTEMS[1]!, S, createPilot(), SYSTEMS);
    const story = tale(world, 'what-umbra-dropped');
    world.pilot.stories[story.key] = { step: 'report', count: 0, done: false };
    follow(world, story);
    follow(world, null);
    expect(followed(world)).toBeNull();
    expect(stepNow(world, story)!.id).toBe('report');
    agree(world, topic(world, 'saltmere-anchorage', 'what-umbra-dropped'), 'sold');
    const before = world.pilot.credits;
    agree(world, topic(world, 'saltmere-anchorage', 'what-umbra-dropped'), 'end');
    expect(world.pilot.stories[story.key]!.done).toBe(true);
    expect(world.pilot.credits).toBe(before + 4500);
    // The other way round pays in wings.
    expect(world.pilot.parts).not.toContain('wings-umbra');
  });

  it('is kept with everything else the pilot has', () => {
    const world = start();
    agree(world, topic(world, 'concord-station', 'the-short-shelf'));
    world.pilot.finery.push('halo');
    toggleFinery(world, 'halo');
    const saved = parseProgress(JSON.parse(JSON.stringify(progressOf([world], world, null, null))))!;
    const { pilot } = saved;
    expect(pilot.stories).toEqual(world.pilot.stories);
    expect(pilot.following).toBe('first-light/the-short-shelf');
    expect(pilot.loadout.finery).toEqual(['halo']);
  });

  it('points at the ships to shoot down, and a scan finds them', () => {
    const leo = SYSTEMS.find((s) => s.id === 'leo')!;
    const world = createWorld(leo, S, createPilot(), SYSTEMS);
    const story = world.tales.find((t) => t.key === 'leo/the-little-king')!;
    world.pilot.stories[story.key] = { step: 'hyenas', count: 0, done: false };
    world.ship.position = { ...world.places.find((p) => p.id === 'the-scratchings')!.position };
    expect(objective(world, story)).toMatchObject({ quarry: { groupId: 'lunch-thieves' }, away: false });
    const scan = stepWorld(world, { ...NO_CONTROLS, scan: true }, 1 / 60).find((e) => e.type === 'scan');
    expect(scan?.type === 'scan' && scan.ships.map((r) => r.groupId)).toEqual(['lunch-thieves', 'lunch-thieves']);
    for (const r of world.raiders) if (r.groupId === 'lunch-thieves') r.alive = false;
    expect(objective(world, story)).toMatchObject({ quarry: null, away: true });
  });

  it('can be finished, every one of them, by every pilot', () => {
    for (const { def, system } of start().tales) {
      const world = createWorld(system, S, createPilot(), SYSTEMS);
      const story = world.tales.find((t) => t.def.id === def.id && t.system.id === system.id)!;
      for (const at of def.steps) {
        world.pilot.stories[story.key] = { step: at.id, count: 0, done: false };
        const now = objective(world, story)!;
        // Somewhere to go, unless it is a matter of finding the right ships.
        if (at.do !== 'defeat' && now.system === system.id) expect(now.place !== null || now.isLost, `${def.id}, ${at.id}`).toBe(true);
        if (at.do !== 'defeat') continue;
        const inSystem = [...system.raiders, ...system.planets.flatMap((p) => p.land?.raiders ?? [])];
        const ships = inSystem.filter((r) => (at.group ? r.id === readRef(at.group, system.id).id : r.faction === at.faction));
        expect(ships.length, `${def.id}, ${at.id}`).toBeGreaterThan(0);
        // The pilot is shown the way: to a ship, or to the planet they are over.
        expect(now.quarry !== null || now.place !== null, `${def.id}, ${at.id} has nothing to follow`).toBe(true);
      }
    }
  });
});

describe('prizes', () => {
  it('cannot be bought, but fit like anything else once won', () => {
    for (const id of PRIZE_IDS) {
      const world = start();
      world.pilot.credits = 1e6;
      expect(partProblem(world, id)).toBe('Not for sale');
      expect(fitPart(world, id)).toBe(false);
      world.pilot.parts.push(id, 'engine-colossus');
      if (PARTS[id].slot !== 'engine') fitPart(world, 'engine-colossus');
      expect(fitPart(world, id), id).toBe(true);
      expect(world.pilot.loadout.parts[PARTS[id].slot]).toBe(id);
    }
  });

  it('beat what the money can buy at something', () => {
    const fitted = (id: (typeof PRIZE_IDS)[number]) => statsFor({ ...starterLoadout(), parts: { ...starterLoadout().parts, [PARTS[id].slot]: id } });
    const bought = (slot: (typeof SLOTS)[number]) => partsFor(slot).filter((id) => !PARTS[id].prize).map((id) => statsFor({ ...starterLoadout(), parts: { ...starterLoadout().parts, [slot]: id } }));
    const most = (list: ReturnType<typeof bought>, pick: (s: ReturnType<typeof fitted>) => number) => Math.max(...list.map(pick));
    expect(fitted('engine-lodestar').maxSpeed).toBeGreaterThan(most(bought('engine'), (s) => s.maxSpeed));
    expect(fitted('shield-verger').shield).toBeGreaterThan(most(bought('shield'), (s) => s.shield));
    expect(fitted('lasers-answer').laser.damage / fitted('lasers-answer').laser.interval).toBeGreaterThan(most(bought('lasers'), (s) => s.laser.damage / s.laser.interval));
    expect(fitted('thrusters-comet').thrusterCapacity).toBeGreaterThan(most(bought('thrusters'), (s) => s.thrusterCapacity));
    expect(powerSupply({ ...starterLoadout(), parts: { ...starterLoadout().parts, engine: 'engine-lodestar' } })).toBeGreaterThan(0);
  });

  it('are each won somewhere', () => {
    const given = SYSTEMS.flatMap((s) => [...s.stories.flatMap((t) => t.steps.map((x) => x.reward)), ...s.secrets.map((x) => x.gives)]);
    for (const id of PRIZE_IDS) expect(given.some((r) => r?.part === id), id).toBe(true);
    for (const id of FINERY_IDS) expect(given.some((r) => r?.finery === id), id).toBe(true);
  });

  it('count towards nothing until they are really owned', () => {
    const world = start();
    expect(toggleFinery(world, 'halo')).toBe(false);
    expect(standingWith(world, HOME!.factions[0]!)).toBe(HOME!.factions[0]!.starts);
  });
});

describe('a story file', () => {
  const file = (change: (d: DialogueFile) => void): (() => unknown) => {
    const talk: DialogueFile = {
      formatVersion: 1, system: 'first-light', theme: 'Testing', author: 'A player',
      people: [{ id: 'ann', name: 'Ann', role: 'Tester', station: 'concord-station' }], conversations: [],
      stories: [{ id: 'tale', name: 'Tale', description: 'A tale.', steps: [
        { id: 'one', task: 'Talk', do: 'talk', who: 'ann', nodes: [{ id: 'start', says: 'Hello', choices: [{ says: 'Yes', leads: 'next' }] }] },
        { id: 'two', task: 'Go', do: 'go', to: 'haven' },
      ] }],
    };
    change(talk);
    return () => withDialogue(firstLight, talk);
  };

  it('is accepted when it makes sense', () => {
    expect(file(() => {})).not.toThrow();
  });

  it.each<[string, (d: DialogueFile) => void, RegExp]>([
    ['somebody at a station that is not there', (d) => { d.people[0]!.station = 'nowhere'; }, /no station called nowhere/],
    ['a place that is not there', (d) => { d.stories[0]!.steps[1] = { id: 'two', task: 'Go', do: 'go', to: 'nowhere' }; }, /no place called nowhere/],
    ['somebody who is not there', (d) => { d.stories[0]!.steps[1] = { id: 'two', task: 'Talk', do: 'bring', who: 'bob', good: 'food', count: 1 }; }, /no person called bob/],
    ['a talk that leads nowhere', (d) => { const s = d.stories[0]!.steps[0]!; if (s.do === 'talk') s.nodes[0]!.choices.push({ says: 'Hm', then: 'gone' }); }, /leads to gone/],
    ['something nobody will ever hear', (d) => { const s = d.stories[0]!.steps[0]!; if (s.do === 'talk') s.nodes.push({ id: 'lost', says: 'Psst', choices: [] }); }, /nothing leads to lost/],
    ['a step nobody can reach', (d) => { d.stories[0]!.steps[0]!.next = 'end'; }, /nothing leads to the step two/],
    ['a story that never ends', (d) => { d.stories[0]!.steps[1]!.next = 'two'; }, /can never end/],
    ['a story nobody can begin', (d) => { d.stories[0]!.steps.reverse(); }, /first step has to be talk/],
    ['the wrong system', (d) => { d.system = 'elsewhere'; }, /written for elsewhere/],
    ['a reward for the asking', (d) => { const s = d.stories[0]!.steps[0]!; if (s.do === 'talk') s.nodes[0]!.choices.push({ says: 'Pay me', reward: { credits: 9 } }); }, /has to move the story on/],
  ])('is turned down for %s', (_, change, problem) => {
    expect(file(change)).toThrow(problem);
  });

  it('is checked against the other systems too', () => {
    const lost = parseSystem({ ...HOME, stories: [{ ...HOME!.stories[0]!, steps: [HOME!.stories[0]!.steps[0]!, { id: 'far', task: 'Go', do: 'go', to: 'lantern-reach/nowhere' }] }] });
    expect(networkProblems([lost, ...SYSTEMS.slice(1)])).toContainEqual(expect.stringMatching(/lantern-reach has no place called nowhere/));
  });
});
