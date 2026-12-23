import { describe, expect, it } from 'vitest';
import { HOME_SYSTEM, loadSystems } from '../src/data/systems';
import { bubbleAt } from '../src/sim/bubble';
import { ANSWER_TIME, addDuels, rivalShip, tally } from '../src/sim/duel';
import { HIRE_PRICE, MOST_COMPANIONS, RANKS, hire, strengthOfEscort, train, trainPrice } from '../src/sim/escort';
import { add, distance, lookRotation, vec } from '../src/sim/math';
import { createPilot, parseProgress, progressOf } from '../src/sim/pilot';
import { RETREAT_POINTS, RIVALS, UPSET_POINTS, WIN_POINTS, league } from '../src/sim/rivals';
import { createRng } from '../src/sim/rng';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { type Universe, createUniverse, exileFrom, exitOf, isBanished, jump, setCourse } from '../src/sim/travel';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const systems = loadSystems();
const AWAY = 'lantern-reach';
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();
const phases = (events: WorldEvent[]): string[] => events.flatMap((e) => (e.type === 'duel' ? [e.phase] : []));

/** High above a system, with another pilot a little way off who will not ask first unless told to. */
const meet = (mine: number[], theirs: number[], { at = AWAY, asks = false, seed = 3 } = {}): { universe: Universe; world: World } => {
  const universe = createUniverse(systems, at, null, [], () => 0.99);
  universe.home = HOME_SYSTEM;
  const world = universe.current;
  world.raiders = world.raiders.filter((r) => r.role);
  world.prowl = null;
  world.pilot.escort = [...mine];
  world.random = createRng(seed);
  Object.assign(world.duel!, { rival: { ...RIVALS[0]!, escort: theirs }, safe: at === HOME_SYSTEM, stage: 'apart', roll: () => (asks ? 0 : 0.99) });
  world.ship.position = world.ship.previousPosition = vec(0, 120_000, 0);
  world.ship.orientation = lookRotation(vec(0, 0, 1));
  const other = rivalShip(world)!;
  Object.assign(other, { alive: true, position: vec(0, 120_000, 2000), previousPosition: vec(0, 120_000, 2000), home: vec(0, 120_000, 2000), route: null });
  return { universe, world };
};

describe('an escort', () => {
  it('is hired and trained for money, up to a limit', () => {
    const world = createWorld(systems[0]!, S);
    world.pilot.credits = HIRE_PRICE - 1;
    expect(hire(world)).toBe(false);
    world.pilot.credits = 100_000;
    for (let i = 0; i < MOST_COMPANIONS; i++) expect(hire(world)).toBe(true);
    expect(hire(world)).toBe(false);
    expect(world.pilot.credits).toBe(100_000 - MOST_COMPANIONS * HIRE_PRICE);
    const before = world.pilot.credits;
    expect(train(world, 1) && train(world, 1)).toBe(true);
    expect(train(world, 1)).toBe(false);
    expect(world.pilot.credits).toBe(before - trainPrice(0)! - trainPrice(1)!);
    expect(world.pilot.escort).toEqual([0, 2, 0, 0]);
    expect(strengthOfEscort(world.pilot.escort)).toBe(RANKS[0].strength * 3 + RANKS[2].strength);
  });

  it('is out of sight until there is a duel', () => {
    const { world } = meet([0, 1], [1]);
    run(world, 2);
    expect(tally(world)).toEqual({ mine: 0, theirs: 0 });
    step(world, { challenge: true });
    expect(tally(world)).toEqual({ mine: 2, theirs: 1 });
    expect(world.raiders.filter((r) => r.role === 'companion' && r.alive).map((r) => r.defences.hull)).toEqual([RANKS[0].hull, RANKS[1].hull]);
  });
});

describe('a challenge', () => {
  it('needs companions, room, and a system where duels are allowed', () => {
    const none = meet([], [0]).world;
    step(none);
    expect(step(none, { challenge: true })).toContainEqual({ type: 'duel-refused', reason: 'escort' });
    const safe = meet([0], [0], { at: HOME_SYSTEM }).world;
    expect(phases(step(safe))).toEqual(['met']);
    expect(step(safe, { challenge: true })).toContainEqual({ type: 'duel-refused', reason: 'safe' });
    const bubble = meet([0], [0]).world;
    const door = bubble.places.find((p) => p.kind === 'wormhole')!;
    bubble.ship.position = bubble.ship.previousPosition = add(door.position, vec(0, 700, 0));
    Object.assign(rivalShip(bubble)!, { position: add(door.position, vec(0, 2500, 0)), home: add(door.position, vec(0, 2500, 0)) });
    step(bubble);
    expect(step(bubble, { challenge: true })).toContainEqual({ type: 'duel-refused', reason: 'place' });
  });

  it('never comes in the safe zone', () => {
    const { world } = meet([0], [0], { at: HOME_SYSTEM, asks: true });
    expect(phases(run(world, 3))).toEqual(['met']);
    expect(createUniverse(systems, HOME_SYSTEM).current.duel!.safe).toBe(true);
  });

  it('can come from the other pilot, and saying no is a retreat to a wormhole', () => {
    const { world } = meet([0, 0], [0, 0], { asks: true });
    expect(phases(step(world))).toEqual(['challenged']);
    expect(phases(step(world, { decline: true }))).toEqual(['retreated']);
    expect(bubbleAt(world, world.ship.position)).not.toBeNull();
    expect(world.pilot.score).toEqual({ wins: 0, losses: 0, retreats: 1, points: RETREAT_POINTS });
    // Nobody was shot down.
    expect(world.pilot.escort).toEqual([0, 0]);
    expect(world.pilot.banished).toEqual({});
    expect(phases(run(world, 5))).toEqual([]);
  });

  it('counts as turned down if nobody answers', () => {
    const { world } = meet([0], [0], { asks: true });
    expect(phases(run(world, ANSWER_TIME - 1))).toEqual(['challenged']);
    expect(phases(run(world, 2))).toEqual(['retreated']);
  });

  it('is turned down by somebody with no chance', () => {
    const { world } = meet([2, 2, 2, 2], [0]);
    step(world);
    expect(phases(step(world, { challenge: true }))).toEqual(['fled']);
    expect(rivalShip(world)!.alive).toBe(false);
    expect(world.pilot.rivals[RIVALS[0]!.id]).toMatchObject({ retreats: 1 });
    expect(world.pilot.score.points).toBe(0);
  });
});

describe('a duel', () => {
  it('is fought by the companions, and the pilots cannot be hurt by theirs or hurt each other', () => {
    const { world } = meet([1, 1], [1, 1]);
    step(world);
    const other = rivalShip(world)!;
    const shield = { ...other.defences };
    const events = step(world, { challenge: true });
    for (let t = 0; t < 60 * 60; t++) {
      events.push(...step(world));
      expect(world.bolts.some((b) => b.duel?.at === other)).toBe(false);
    }
    expect(phases(events)[0]).toBe('begun');
    expect(phases(events)).toContain('down');
    expect(events.some((e) => e.type === 'hit' && e.onPlayer)).toBe(false);
    expect({ shield: other.defences.shield, hull: other.defences.hull }).toEqual({ shield: shield.shield, hull: shield.hull });
    expect(events.some((e) => e.type === 'raider-destroyed')).toBe(false);
  });

  it('is lost by a pilot who only watches while the other one shoots', () => {
    const { world } = meet([0, 0], [0, 0]);
    step(world);
    step(world, { challenge: true });
    for (let t = 0; t < 180 && world.duel!.stage === 'fight'; t++) run(world, 1);
    expect(world.pilot.score).toMatchObject({ wins: 0, losses: 1 });
  });

  it('comes to an end by itself, and the stronger companions mostly win if neither pilot helps', () => {
    let wins = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { world } = meet([2, 2], [0, 0], { seed });
      world.duel!.rival!.escort = [0, 0, 0];
      step(world);
      let events = step(world, { challenge: true });
      rivalShip(world)!.build = { ...rivalShip(world)!.build, damage: 0 };
      for (let t = 0; t < 180 && world.duel!.stage === 'fight'; t++) events = [...events, ...run(world, 1)];
      expect(['done', 'lost']).toContain(world.duel!.stage);
      if (phases(events).includes('won')) wins += 1;
    }
    expect(wins).toBeGreaterThanOrEqual(4);
  }, 30_000);

  const begin = (mine: number[], theirs: number[]) => {
    const both = meet(mine, theirs);
    step(both.world);
    step(both.world, { challenge: true });
    expect(both.world.duel!.stage).toBe('fight');
    return both;
  };
  const down = (world: World, role: 'companion' | 'foe', n = 9): void => {
    world.raiders.filter((r) => r.role === role && r.alive).slice(0, n).forEach((r) => { r.alive = false; });
  };

  it('is won by shooting down all of theirs, and the other pilot goes', () => {
    const { world } = begin([0, 1], [1, 1, 0]);
    down(world, 'companion', 1);
    down(world, 'foe');
    expect(phases(step(world))).toEqual(['won']);
    expect(world.pilot.score).toEqual({ wins: 1, losses: 0, retreats: 0, points: UPSET_POINTS });
    expect(world.pilot.escort).toEqual([0, 1]);
    expect(rivalShip(world)!.alive).toBe(false);
    expect(tally(world)).toEqual({ mine: 0, theirs: 0 });
  });

  it('is worth less against a weaker escort', () => {
    const { world } = begin([0, 1], [1]);
    down(world, 'foe');
    step(world);
    expect(world.pilot.score.points).toBe(WIN_POINTS);
  });

  it('costs the loser their companions and their place in the system, and nothing else', () => {
    const { universe, world } = begin([0, 1], [0, 1]);
    world.pilot.credits = 777;
    world.hold = { iron: 5 };
    down(world, 'companion');
    expect(phases(step(world))).toEqual(['lost']);
    expect(world.pilot).toMatchObject({ escort: [], credits: 777, score: { wins: 0, losses: 1 } });
    expect(world.hold).toEqual({ iron: 5 });
    expect(run(world, 5)).toContainEqual({ type: 'banished' });
    expect(isBanished(universe, AWAY)).toBe(true);
    const exit = exileFrom(universe);
    expect(exit.system.id).not.toBe(AWAY);
    const to = jump(universe, exit);
    // Neither the door just come through nor a course on the map leads back.
    for (const p of to.places) expect(exitOf(universe, p)?.system.id).not.toBe(AWAY);
    setCourse(universe, AWAY);
    expect(universe.bound).toBeNull();
    to.raiders = [];
    to.pilot.banished[AWAY] = 0.5;
    expect(run(to, 1)).toContainEqual({ type: 'pardoned', system: AWAY });
    expect(to.places.some((p) => exitOf(universe, p)?.system.id === AWAY)).toBe(true);
  });

  it('is lost with your own ship, but the cargo is safe', () => {
    const { world } = begin([0], [0]);
    world.hold = { iron: 5 };
    world.defences = { shield: 0, hull: 1, sinceHit: 0 };
    const at = world.ship.position;
    world.bolts.push({ from: 'raider', position: at, previousPosition: at, carry: vec(), own: vec(0, 0, 1), life: 1, damage: 50 });
    const events = run(world, 5);
    expect(phases(events)).toContain('lost');
    expect(events.some((e) => e.type === 'relaunched')).toBe(true);
    expect(events).toContainEqual({ type: 'banished' });
    expect(world.hold).toEqual({ iron: 5 });
  });

  it('can be left at a price: whoever was shot down stays lost', () => {
    const { world } = begin([0, 1, 2], [2, 1]);
    world.raiders.filter((r) => r.role === 'companion')[1]!.alive = false;
    expect(phases(step(world, { decline: true }))).toEqual(['retreated']);
    expect(world.pilot.escort).toEqual([0, 2]);
    expect(world.pilot.banished).toEqual({});
    expect(bubbleAt(world, world.ship.position)).not.toBeNull();
  });

  it('counts warping off, or flying too far away, as a retreat', () => {
    const warp = begin([0, 0], [0, 0]).world;
    const events = [...step(warp, { toggleWarp: true }), ...run(warp, 3.5)];
    expect(phases(events)).toContain('retreated');
    const far = begin([0, 0], [0, 0]).world;
    far.ship.position = add(far.ship.position, vec(0, 12_000, 0));
    expect(phases(step(far))).toEqual(['retreated']);
  });

  it('counts leaving the game as a retreat too', () => {
    const { universe, world } = begin([0, 0], [0, 0]);
    const saved = parseProgress(JSON.parse(JSON.stringify(progressOf([world], world, null))));
    expect(saved).not.toBeNull();
    const again = createUniverse(systems, HOME_SYSTEM, saved).current.pilot;
    expect(again.score).toMatchObject({ retreats: 1, points: RETREAT_POINTS });
    expect(again.duelling).toBe(false);
    expect(universe.current).toBe(world);
  });

  it('lets the pilot shoot their companions but never their own', () => {
    const { world } = begin([2], [2]);
    const [ours, theirs] = (['companion', 'foe'] as const).map((role) => world.raiders.find((r) => r.role === role && r.alive)!);
    for (const t of [ours!, theirs!]) world.bolts.push({ from: 'player', position: t.position, previousPosition: t.position, carry: t.velocity, own: vec(0, 0, 1), life: 1, damage: 20 });
    step(world);
    expect(ours!.defences.shield).toBe(RANKS[2].shield);
    expect(theirs!.defences.shield).toBe(RANKS[2].shield - 20);
    // And now they are angry about it.
    expect(theirs!.mode).toBe('attack');
  });
});

describe('the league table', () => {
  it('has everybody in it, in order', () => {
    const pilot = createPilot();
    const table = league(pilot);
    expect(table).toHaveLength(RIVALS.length + 1);
    expect(table.map((r) => r.points)).toEqual(table.map((r) => r.points).sort((a, b) => b - a));
    pilot.score = { wins: 90, losses: 0, retreats: 0, points: 300 };
    expect(league(pilot)[0]).toMatchObject({ name: 'You', isPlayer: true });
  });
});

describe('other pilots', () => {
  it('are met in most systems, on a clear way round the sights', () => {
    const rng = createRng(5);
    let here = 0;
    for (let i = 0; i < 5; i++) {
      for (const { id } of systems) {
        const world = createUniverse(systems, id, null, [], rng).current;
        const { rival } = world.duel!;
        expect(rivalShip(world)!.alive).toBe(rival !== null);
        if (!rival) continue;
        here += 1;
        for (const p of world.places) if (p.kind === 'planet' || p.kind === 'star') expect(distance(p.position, rivalShip(world)!.position)).toBeGreaterThan(p.radius);
      }
    }
    expect(here / (5 * systems.length)).toBeGreaterThan(0.45);
  });

  it('are not on planets', () => {
    const world = createWorld(systems[0]!, S);
    addDuels({ ...world, def: { ...world.def, ground: {} as never } }, () => 0, false);
    expect(world.duel).toBeNull();
  });
});
