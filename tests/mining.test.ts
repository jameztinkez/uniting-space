import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { type GoodId, holdUsed, pickYield } from '../src/sim/goods';
import { add, lookRotation, sub, vec } from '../src/sim/math';
import { createUniverse, exitOf, jump } from '../src/sim/travel';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { type Place, type Rock, type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const systems = loadSystems();
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] =>
  stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();
const placeOf = (world: World, id: string): Place => world.places.find((p) => p.id === id)!;

/** Alone, 200 m from the surface of the biggest rock in The Shoals and facing it. */
const atRock = (): { world: World; rock: Rock } => {
  const world = createWorld(systems[0]!, S);
  world.raiders = [];
  const field = placeOf(world, 'the-shoals');
  const rock = world.rocks.get(field.id)!.reduce((a, b) => (a.radius > b.radius ? a : b));
  world.rocks.set(field.id, [rock]);
  const centre = add(field.position, rock.position);
  world.ship.position = add(centre, vec(0, rock.radius + 200, 0));
  world.ship.orientation = lookRotation(vec(0, -1, 0));
  return { world, rock };
};

/** Alone, a few hundred metres above a planet and facing down. */
const above = (system: number, id: string, height: number): World => {
  const world = createWorld(systems[system]!, S);
  world.raiders = [];
  const planet = placeOf(world, id);
  world.ship.position = add(planet.position, vec(0, planet.radius + height, 0));
  world.ship.orientation = lookRotation(sub(planet.position, world.ship.position));
  return world;
};

describe('mining', () => {
  it('fills the hold with what the rock is made of', () => {
    const { world, rock } = atRock();
    const before = rock.ore;
    const events = run(world, 5, { useBeam: true });
    expect(world.hold[rock.good]).toBeGreaterThanOrEqual(5);
    expect(rock.ore).toBe(before - holdUsed(world.hold));
    expect(events.filter((e) => e.type === 'collected')).toHaveLength(holdUsed(world.hold));
  });

  it('empties a rock for a while, then finds more in it', () => {
    const { world, rock } = atRock();
    rock.ore = 2;
    const events = run(world, 6, { useBeam: true });
    expect(holdUsed(world.hold)).toBe(2);
    expect(events.filter((e) => e.type === 'mined-out')).toHaveLength(1);
    expect(world.mining.target).toBeNull();
    world.time += 1000;
    step(world);
    expect(world.mining.target?.rock).toBe(rock);
  });

  it('stops when the hold is full, saying so once', () => {
    const { world } = atRock();
    world.hold = { water: S.holdSize - 1 };
    const events = run(world, 6, { useBeam: true });
    expect(holdUsed(world.hold)).toBe(S.holdSize);
    expect(events.filter((e) => e.type === 'hold-full')).toHaveLength(1);
  });

  it('needs the ship to be close and pointing the right way', () => {
    const { world } = atRock();
    world.ship.orientation = lookRotation(vec(0, 1, 0));
    step(world);
    expect(world.mining.target).toBeNull();
    world.ship.orientation = lookRotation(vec(0, -1, 0));
    world.ship.position = add(world.ship.position, vec(0, 900, 0));
    step(world);
    expect(world.mining.target).toBeNull();
  });

  it.each([
    [0, 'goliath', ['hydrogen', 'helium']],
    [0, 'cinder', ['titanium', 'crystals']],
    [1, 'mother-dun', ['hydrogen', 'helium']],
  ] as const)('draws the right goods from planets (%s, %s)', (system, id, allowed) => {
    const world = above(system, id, 400);
    run(world, 20, { useBeam: true });
    expect(holdUsed(world.hold)).toBeGreaterThan(8);
    for (const good of Object.keys(world.hold) as GoodId[]) expect(allowed).toContain(good);
  });

  it('does not reach planets from high up', () => {
    const world = above(0, 'goliath', 1500);
    step(world);
    expect(world.mining.target).toBeNull();
  });

  it('keeps cargo through a wormhole and loses it with the ship', () => {
    const universe = createUniverse(systems, 'first-light', S);
    universe.current.hold = { iron: 7 };
    const door = placeOf(universe.current, 'quiet-door');
    const world = jump(universe, exitOf(universe, door)!);
    expect(world.hold).toEqual({ iron: 7 });
    world.relaunchIn = 0.01;
    step(world);
    expect(world.hold).toEqual({});
  });

  it('makes the first good in a list the common one', () => {
    const picks = Array.from({ length: 100 }, (_, i) => pickYield(['iron', 'silicates', 'titanium'], i / 100));
    expect(picks.filter((g) => g === 'iron').length).toBe(60);
    expect(picks.filter((g) => g === 'silicates').length).toBe(20);
  });
});
