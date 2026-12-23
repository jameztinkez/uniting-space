import { describe, expect, it } from 'vitest';
import { HOME_SYSTEM, loadSystems } from '../src/data/systems';
import { BANDIT_CHANCE, JAM_TIME, inEmptySpace, isBandit, jamChance, strike } from '../src/sim/bandits';
import { add, distance, length, lookRotation, scale, vec } from '../src/sim/math';
import { createRng } from '../src/sim/rng';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { createUniverse, exitOf, jump } from '../src/sim/travel';
import { type World, type WorldEvent, stepWorld } from '../src/sim/world';

const systems = loadSystems();
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();
/** High above everything, with nobody else about. */
const out = (roll: () => number): World => {
  const { current: world } = createUniverse(systems, HOME_SYSTEM, null, [], roll);
  world.raiders = world.raiders.filter(isBandit);
  world.ship.position = world.ship.previousPosition = vec(0, 90_000, 0);
  world.ship.orientation = lookRotation(vec(0, 1, 0.01));
  world.prowl!.rest = 0;
  return world;
};
const never = () => 0.99;
/** Gives these numbers in turn, then never lets anything happen. */
const rolls = (...given: number[]) => () => given.shift() ?? 0.99;
const about = (world: World) => world.raiders.filter((r) => r.alive && isBandit(r));

describe('bandits', () => {
  it('come on about three trips in ten, in twos or threes', () => {
    const rng = createRng(7);
    const world = out(rng);
    const counts: number[] = [];
    const trips = 1500;
    for (let i = 0; i < trips; i++) {
      Object.assign(world.prowl!, { out: false, rest: 0 });
      for (const r of world.raiders) r.alive = false;
      world.jammed = 0;
      // Only the watch itself matters here.
      for (let t = 0; t < 9 * 60 && about(world).length === 0; t += 60) {
        world.prowl!.due -= 59 / 60;
        for (const e of step(world)) if (e.type === 'bandits') counts.push(e.count);
      }
    }
    expect(counts.length / trips).toBeGreaterThan(BANDIT_CHANCE - 0.04);
    expect(counts.length / trips).toBeLessThan(BANDIT_CHANCE + 0.04);
    expect(new Set(counts)).toEqual(new Set([2, 3]));
  });

  it('knock out the warp drive more often the more is aboard: 10% when empty, 95% when full', () => {
    const rng = createRng(11);
    const world = out(rng);
    for (const [share, chance] of [[0, 0.1], [0.5, 0.525], [1, 0.95]] as const) {
      world.hold = { iron: Math.round(world.stats.holdSize * share) };
      expect(jamChance(world)).toBeCloseTo(chance);
      let jams = 0;
      for (let i = 0; i < 3000; i++) {
        const events: WorldEvent[] = [];
        strike(world, rng, events);
        if (events.some((e) => e.type === 'jammed')) jams += 1;
      }
      expect(Math.abs(jams / 3000 - chance)).toBeLessThan(0.03);
    }
  });

  it('turn up behind the ship and go for it', () => {
    // How long until the roll, the roll itself, how many, from which side, and no trouble with the warp drive.
    const world = out(rolls());
    world.prowl!.roll = rolls(0, 0, 0.9, 0.2, 0.9);
    const events = run(world, 4);
    expect(events.filter((e) => e.type === 'bandits')).toEqual([{ type: 'bandits', count: 3 }]);
    expect(about(world)).toHaveLength(3);
    expect(about(world).every((r) => r.mode === 'attack')).toBe(true);
    expect(world.jammed).toBe(0);
    expect(run(world, 20).some((e) => e.type === 'hit' && e.onPlayer)).toBe(true);
  });

  it('keep up with a ship in warp', () => {
    const world = out(never);
    step(world, { toggleWarp: true });
    run(world, 8);
    strike(world, rolls(0, 0, 0.9), []);
    run(world, 2);
    expect(length(world.ship.velocity)).toBeGreaterThan(4500);
    for (const r of about(world)) expect(distance(r.position, world.ship.position)).toBeLessThan(4000);
  });

  it('can take the warp drive away for twenty seconds, and no longer', () => {
    const world = out(never);
    step(world, { toggleWarp: true });
    run(world, 6);
    expect(world.ship.drive).toBe('warp');
    strike(world, rolls(0, 0, 0), []);
    for (const r of world.raiders) r.alive = false;
    run(world, 1);
    expect(world.ship.drive).toBe('normal');
    // Still under way, not left sitting there.
    expect(length(world.ship.velocity)).toBeGreaterThan(S.maxSpeed * 0.95);
    expect(step(world, { toggleWarp: true })).toContainEqual({ type: 'ship', event: 'warp-blocked', gravitySource: null });
    expect(run(world, JAM_TIME - 1.5).some((e) => e.type === 'jammed')).toBe(false);
    expect(run(world, 1)).toContainEqual({ type: 'jammed', on: false });
    run(world, 0.1, {});
    expect(step(world, { toggleWarp: true })).toContainEqual({ type: 'ship', event: 'warp-charging', gravitySource: null });
  });

  it('do not confuse the autopilot while the warp drive is out', () => {
    const world = out(never);
    world.jammed = 5;
    const events = [...step(world, { autopilot: 'concord-station' }), ...run(world, 4.5)];
    expect(events.some((e) => e.type === 'ship' && e.event === 'warp-blocked')).toBe(false);
    expect(run(world, 6).some((e) => e.type === 'ship' && e.event === 'warp-engaged')).toBe(true);
  });

  it('leave for good once a pilot gets to safety', () => {
    const world = out(never);
    const door = world.places.find((p) => p.kind === 'wormhole' && !p.hidden)!;
    world.ship.position = world.ship.previousPosition = add(door.position, vec(0, 700, 0));
    strike(world, rolls(0, 0, 0.9), []);
    run(world, 1);
    expect(about(world).every((r) => r.leaving)).toBe(true);
    // Coming straight back out does not start it again.
    world.ship.position = world.ship.previousPosition = add(door.position, vec(0, 1100, 0));
    const events = run(world, 15);
    expect(events.some((e) => e.type === 'hit' && e.onPlayer)).toBe(false);
    expect(about(world)).toHaveLength(0);
  });

  it('stay away from places, planets and pilots who have only just started', () => {
    const world = out(() => 0);
    world.ship.position = add(world.places.find((p) => p.kind === 'station')!.position, vec(0, 2000, 0));
    expect(inEmptySpace(world)).toBe(false);
    expect(run(world, 12).some((e) => e.type === 'bandits')).toBe(false);
    const fresh = createUniverse(systems, HOME_SYSTEM, null, [], () => 0).current;
    fresh.raiders = fresh.raiders.filter(isBandit);
    fresh.ship.position = vec(0, 90_000, 0);
    expect(run(fresh, 30).some((e) => e.type === 'bandits')).toBe(false);
  });

  it('do not follow through a wormhole, and the warp drive is mended by then', () => {
    const universe = createUniverse(systems, HOME_SYSTEM, null, [], never);
    const from = universe.current;
    strike(from, rolls(0, 0, 0), []);
    expect(from.jammed).toBe(JAM_TIME);
    const exit = from.places.map((p) => exitOf(universe, p)).find((e) => e !== null)!;
    const to = jump(universe, exit);
    expect(to.jammed).toBe(0);
    expect(about(to)).toHaveLength(0);
    jump(universe, to.places.map((p) => exitOf(universe, p)).find((e) => e?.system.id === HOME_SYSTEM)!);
    expect(about(from)).toHaveLength(0);
  });

  it('are worth a bounty and drop what they carry', () => {
    const world = out(never);
    strike(world, rolls(0, 0, 0.9), []);
    const before = world.pilot.credits;
    const target = about(world)[0]!;
    target.defences = { shield: 0, hull: 1, sinceHit: 0 };
    const at = add(target.position, scale(vec(0, 0, 1), -5));
    world.bolts.push({ from: 'player', position: at, previousPosition: at, carry: target.velocity, own: vec(0, 0, 1000), life: 1, damage: 10 });
    expect(step(world).some((e) => e.type === 'raider-destroyed')).toBe(true);
    expect(world.pilot.credits).toBeGreaterThan(before);
  });
});
