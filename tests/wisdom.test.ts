import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { galaxyLayout } from '../src/sim/galaxy';
import { distance, vec } from '../src/sim/math';
import { FINERY_IDS } from '../src/sim/parts';
import { type Pilot, createPilot } from '../src/sim/pilot';
import { NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { type Tale, PING_RANGE, ZIP_SPEED, answer, calmOf, canDeliver, deliver, nodesOf, objective, personIn, stepNow, topicsAt } from '../src/sim/stories';
import { readRef } from '../src/sim/story-file';
import { type SystemDef, isCrossroads } from '../src/sim/system';
import { surfaceOf } from '../src/sim/surface';
import { type World, type WorldEvent, createWorld, knownPlaces, stepWorld } from '../src/sim/world';

const SYSTEMS = loadSystems();
const named = (id: string): SystemDef => SYSTEMS.find((s) => s.id === id)!;
const HUB = named('vrindavan');
const TALES = SYSTEMS.flatMap((system) => system.stories.map((def) => ({ name: `${system.id}/${def.id}`, system, def })));
/** Every way a talk can go, as the choices made. */
const walks = (nodes: ReturnType<typeof nodesOf>, from = nodes[0]!, seen: string[] = []): (typeof from)['choices'][] =>
  from.choices.flatMap((c) => {
    const next = c.then && !seen.includes(c.then) ? nodes.find((n) => n.id === c.then) : undefined;
    return next ? walks(nodes, next, [...seen, from.id]).map((rest) => [c, ...rest]) : [[c]];
  });
const step = (world: World): WorldEvent[] => {
  // Nobody else is around, so that only the story is tested.
  world.raiders = [];
  world.storm = null;
  return stepWorld(world, NO_CONTROLS, 1 / 60);
};
/** Somewhere safe and close by, on the side away from the star. */
const goTo = (world: World, id: string, gap: number): void => {
  const place = world.places.find((p) => p.id === id)!;
  const far = Math.hypot(place.position.x, place.position.z) || 1;
  const out = (place.kind === 'star' ? place.heatRadius + 1000 : place.radius + gap) / far;
  const { x, y, z } = place.position;
  world.ship.position = place.kind === 'star' ? vec(x, y, z + place.heatRadius + 1000) : vec(x * (1 + out), y, z * (1 + out));
  world.ship.previousPosition = { ...world.ship.position };
  world.ship.velocity = vec();
};
/** The system a place is in, or the planet it is on. */
const whereIs = (pilot: Pilot, system: string, id: string): World => {
  const home = named(system);
  const land = home.planets.find(({ land: on }) => on && [...on.stations, ...on.derelicts, ...on.ruins].some((x) => x.id === id));
  return createWorld(land ? surfaceOf(home, land) : home, S, pilot, SYSTEMS);
};
const tell = (world: World, tale: Tale): World => {
  const at = stepNow(world, tale) ?? tale.def.steps[0]!;
  const { system, person } = personIn(world, tale, at)!;
  const there = whereIs(world.pilot, system, person.station);
  there.hold = world.hold;
  return there;
};

/** Plays a story all the way through with a new pilot, choosing one way at every talk. Returns the pilot. */
const play = (name: string, choose: (ways: number) => number): Pilot => {
  const { system, def } = TALES.find((t) => t.name === name)!;
  let world = createWorld(system, S, createPilot(), SYSTEMS);
  const tale = world.tales.find((t) => t.key === name)!;
  if (def.needs?.after) {
    const { system: from, id } = readRef(def.needs.after, system.id);
    world.pilot.stories[`${from}/${id}`] = { step: '', count: 0, done: true };
  }
  for (let turns = 0; !world.pilot.stories[name]?.done; turns++) {
    expect(turns, `${name} never ends`).toBeLessThan(40);
    const at = stepNow(world, tale) ?? def.steps[0]!;
    const { pilot } = world;
    if (at.do === 'talk' || at.do === 'bring') {
      world = tell(world, tale);
      const { person } = personIn(world, tale, at)!;
      const topic = topicsAt(world, person.station).find((t) => t.kind === 'story' && t.tale.key === name);
      expect(topic, `${name}, ${at.id}: ${person.name} has nothing to say`).toBeDefined();
      if (at.do === 'bring') {
        expect(canDeliver(world, topic!)).toBe(false);
        world.hold[at.good] = at.count;
        expect(deliver(world, topic!, [])).toBe(true);
      } else {
        // Ways that lead somewhere. The others only put it off.
        const ways = walks(at.nodes).filter((w) => w.at(-1)!.leads);
        for (const choice of ways[choose(ways.length)]!) answer(world, topic!, choice, []);
      }
    } else if (at.do === 'race') {
      pilot.races[at.race] = { place: 1, time: 1, lap: 1 };
      stepWorld(world, NO_CONTROLS, 1 / 60);
    } else if (at.do === 'defeat') pilot.stories[name] = { step: def.steps[def.steps.indexOf(at) + 1]!.id, count: 0, done: false };
    else {
      const { system: where, id } = readRef(at.to, system.id);
      const { hold } = world;
      world = whereIs(pilot, where, id);
      world.hold = hold;
      goTo(world, id, at.do === 'go' || at.do === 'zip' ? 600 : PING_RANGE / 2);
      if (at.do === 'zip') {
        const place = world.places.find((p) => p.id === id)!;
        const way = Math.hypot(place.position.x, place.position.z) || 1;
        world.ship.velocity = vec((-place.position.z / way) * ZIP_SPEED * 1.4, 0, (place.position.x / way) * ZIP_SPEED * 1.4);
        world.ship.engineCut = true;
      }
      if (at.do === 'ping') world.pingIn = 0;
      for (let i = 0; i < ((at.do === 'still' ? at.seconds : 0) + 2) * 60 && stepNow(world, tale) === at; i++) {
        world.raiders = [];
        world.storm = null;
        stepWorld(world, { ...NO_CONTROLS, scan: at.do === 'ping' && i % 10 === 0 }, 1 / 60);
      }
      expect(stepNow(world, tale), `${name}, ${at.id} did not finish`).not.toBe(at);
    }
  }
  return world.pilot;
};

describe('wise stories', () => {
  const quiet = TALES.filter((t) => !t.def.steps.some((s) => s.do === 'defeat'));

  it('are everywhere: at least one for every system that can be told without shooting anybody', () => {
    expect(SYSTEMS.map((s) => s.id).filter((id) => !quiet.some((t) => t.system.id === id))).toEqual([]);
  });

  it.each(quiet)('$name can be played to the end, whatever the pilot says', ({ name, def }) => {
    const most = Math.max(...def.steps.map((s) => (s.do === 'talk' ? walks(s.nodes).filter((w) => w.at(-1)!.leads).length : 1)));
    for (const way of [0, most - 1]) {
      const pilot = play(name, (ways) => Math.min(way, ways - 1));
      expect(pilot.stories[name]!.done).toBe(true);
      if (def.steps.at(-1)!.reward?.credits) expect(pilot.credits).toBeGreaterThan(createPilot().credits);
    }
  });

  it('never leave the pilot at a dead end in a talk', () => {
    for (const { name, def } of TALES) for (const at of def.steps) {
      if (at.do !== 'talk') continue;
      const reached = new Set(walks(at.nodes).flatMap((w) => [at.nodes[0]!.id, ...w.flatMap((c) => c.then ?? [])]));
      expect(at.nodes.map((n) => n.id).filter((id) => !reached.has(id)), `${name}, ${at.id}`).toEqual([]);
      expect(walks(at.nodes).some((w) => w.at(-1)!.leads), `${name}, ${at.id}`).toBe(true);
    }
  });
});

describe('being still', () => {
  const start = (): { world: World; tale: Tale } => {
    const world = createWorld(HUB, S, createPilot(), SYSTEMS);
    const tale = world.tales.find((t) => t.def.id === 'the-stopped-chariot-story')!;
    world.pilot.stories[tale.key] = { step: 'lotus', count: 0, done: false };
    world.pilot.following = tale.key;
    return { world, tale };
  };

  it('takes as long as it takes, and starts again if the pilot moves', () => {
    const { world, tale } = start();
    goTo(world, 'rohini', 0);
    for (let i = 0; i < 60 * 20; i++) step(world);
    expect(calmOf(world)).toBeCloseTo(20 / 30, 1);
    world.ship.velocity = vec(0, 0, 200);
    step(world);
    expect(calmOf(world)).toBe(0);
    goTo(world, 'rohini', 0);
    for (let i = 0; i < 60 * 25; i++) step(world);
    expect(stepNow(world, tale)!.id).toBe('lotus');
    for (let i = 0; i < 60 * 6; i++) step(world);
    expect(stepNow(world, tale)!.id).toBe('talk');
  });

  it('only counts close by, and tells the pilot to breathe', () => {
    const { world, tale } = start();
    for (let i = 0; i < 60 * 3; i++) step(world);
    expect(calmOf(world)).toBe(0);
    expect(objective(world, tale)!.progress).toBe('Stop within 30 km, and do nothing for 30 seconds');
    goTo(world, 'rohini', 0);
    step(world);
    expect(objective(world, tale)!.progress).toMatch(/^Breathe (in|out)\. \d+$/);
  });
});

describe('the middle of everything', () => {
  it('has a door to every other system, and every system has a door to it', () => {
    const others = SYSTEMS.filter((s) => s !== HUB);
    expect(HUB.wormholes.flatMap((w) => w.leadsTo?.system ?? []).sort()).toEqual(others.map((s) => s.id).sort());
    for (const s of others) {
      const door = s.wormholes.find((w) => w.leadsTo?.system === HUB.id)!;
      expect([door.id, door.hidden], s.id).toEqual(['lotus-door', false]);
    }
  });

  it('has a sign on every door, except for the two that are secrets', () => {
    const world = createWorld(HUB, S, createPilot(), SYSTEMS);
    const signed = world.places.filter((p) => p.kind === 'wormhole' && p.charted);
    expect(HUB.wormholes.filter((w) => w.hidden).map((w) => w.leadsTo!.system).sort()).toEqual(['stadium', 'youw-velkome']);
    expect(signed).toHaveLength(HUB.wormholes.length - 2);
    expect(knownPlaces(world).some((p) => p.id === 'a-warm-door' || p.id === 'a-noisy-door')).toBe(false);
    // Nowhere else does.
    const home = createWorld(SYSTEMS[0]!, S, createPilot(), SYSTEMS);
    expect(home.places.some((p) => p.kind === 'wormhole' && p.charted)).toBe(false);
    expect(SYSTEMS.filter(isCrossroads)).toEqual([HUB]);
  });

  it('is somewhere nobody fights', () => {
    const world = createWorld(HUB, S, createPilot(), SYSTEMS);
    const events = Array.from({ length: 60 * 60 }, () => stepWorld(world, NO_CONTROLS, 1 / 60)).flat();
    expect(events.some((e) => e.type === 'under-attack')).toBe(false);
    expect(world.prowl).toBeNull();
  });

  it('is in the middle of the map, with room round everybody', () => {
    const spots = galaxyLayout(SYSTEMS);
    expect(spots.get(HUB.id)).toEqual({ x: 0, y: 0 });
    const all = [...spots.values()].map(({ x, y }) => vec(x, y, 0));
    const gaps = all.flatMap((a, i) => all.slice(i + 1).map((b) => distance(a, b)));
    expect(Math.min(...gaps)).toBeGreaterThan(0.9);
  });

  it('gives a feather that nobody can buy', () => {
    expect(FINERY_IDS).toContain('peacock-feather');
    expect(play('vrindavan/the-stopped-chariot-story', () => 0).finery).toContain('peacock-feather');
  });
});
