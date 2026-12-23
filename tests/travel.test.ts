import { describe, expect, it } from 'vitest';
import { HOME_SYSTEM, loadSystems } from '../src/data/systems';
import { add, distance, dot, length, normalize, scale, sub, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, forwardOf } from '../src/sim/ship';
import { SystemFileError, networkProblems, parseSystem } from '../src/sim/system';
import { type Universe, createUniverse, exitOf, jump, neighbours } from '../src/sim/travel';
import { type World, type WorldEvent, knownPlaces, stepWorld } from '../src/sim/world';

const start = (): Universe => createUniverse(loadSystems(), HOME_SYSTEM);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] => {
  const events: WorldEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) events.push(...stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60));
  return events;
};
const doorOf = (world: World) => world.places.find((p) => p.kind === 'wormhole')!;
const goThrough = (universe: Universe): World => jump(universe, exitOf(universe, doorOf(universe.current))!);

describe('the network', () => {
  it('ships with every link leading there and back', () => {
    const systems = loadSystems();
    expect(networkProblems(systems)).toEqual([]);
    expect(neighbours(start()).map((s) => s.id)).toEqual(['lantern-reach', 'the-orchard', 'leo', 'vrindavan']);
  });

  it('explains broken links', () => {
    const [a, b] = loadSystems().map((s) => structuredClone(s)) as [any, any];
    a.wormholes = a.wormholes.filter((w: any) => w.leadsTo?.system === b.id);
    b.wormholes = b.wormholes.filter((w: any) => w.leadsTo?.system === a.id);
    b.wormholes[0].leadsTo = undefined;
    expect(networkProblems([a, b])).toEqual(['first-light, quiet-door: lantern-door in lantern-reach does not lead back here']);
    a.wormholes[0].leadsTo.wormhole = 'nope';
    expect(networkProblems([a, b])[0]).toMatch(/no wormhole called nope/);
    expect(networkProblems([a])[0]).toMatch(/no system called lantern-reach/);
    expect(networkProblems([a, a])[0]).toMatch(/share this id/);
  });

  it('treats a link to a missing system as closed', () => {
    const universe = createUniverse(loadSystems().slice(0, 1), HOME_SYSTEM);
    expect(exitOf(universe, doorOf(universe.current))).toBeNull();
  });

  it('refuses systems where ships would arrive somewhere dangerous', () => {
    const problems = (change: (file: any) => void): string[] => {
      const file = structuredClone(loadSystems()[1]) as any;
      change(file);
      try {
        parseSystem(file);
      } catch (error) {
        if (error instanceof SystemFileError) return error.problems;
      }
      return [];
    };
    expect(problems((f) => { f.raiders[0].position = [-97000, 6500, 29000]; })).toContain(
      'toll-keepers: raiders are too close to where ships arrive from lantern-door');
    expect(problems((f) => { f.fields[0].position = [-96500, 6700, 29400]; })).toContain(
      'lantern-door: ships would arrive too close to the-scree');
  });
});

describe('going through a wormhole', () => {
  it('happens when you fly into one', () => {
    const { current } = start();
    const door = doorOf(current);
    current.ship.position = add(door.position, vec(0, 0, -600));
    current.ship.orientation = { x: 0, y: 0, z: 0, w: 1 };
    const events = run(current, 6, { throttleChange: 1 });
    expect(events.filter((e) => e.type === 'wormhole').map((e) => e.place.id)).toEqual(['quiet-door']);
  });

  it('brings the ship out in front of the other end, facing in, without falling back through', () => {
    const universe = start();
    const world = goThrough(universe);
    expect(universe.current).toBe(world);
    expect(world.def.id).toBe('lantern-reach');
    const door = doorOf(world);
    expect(door.id).toBe('lantern-door');
    expect(distance(world.ship.position, door.position)).toBeLessThan(1000);
    expect(dot(forwardOf(world.ship), normalize(sub(door.position, world.ship.position)))).toBeLessThan(-0.99);
    const events = run(world, 10);
    expect(events.some((e) => e.type === 'wormhole')).toBe(false);
    expect(events.some((e) => e.type === 'under-attack')).toBe(false);
    expect(events.some((e) => e.type === 'charted' && e.place === door)).toBe(true);
  });

  it('carries damage, ammunition, energy and speed', () => {
    const universe = start();
    const { ship, defences, arms } = universe.current;
    defences.hull = 42;
    defences.shield = 7;
    arms.torpedoes = 2;
    ship.thrusterEnergy = 33;
    ship.engineCut = true;
    ship.velocity = scale(normalize(vec(1, 2, 3)), 1800);
    const world = goThrough(universe);
    expect(world.defences).toMatchObject({ hull: 42, shield: 7 });
    expect(world.arms.torpedoes).toBe(2);
    expect(world.ship.thrusterEnergy).toBe(33);
    expect(world.ship.engineCut).toBe(true);
    expect(length(world.ship.velocity)).toBeCloseTo(1800);
    expect(dot(normalize(world.ship.velocity), forwardOf(world.ship))).toBeCloseTo(1);
  });

  it('leaves pursuers and shots behind', () => {
    const universe = start();
    const home = universe.current;
    home.ship.position = add(home.raiders[0]!.position, vec(0, 0, -700));
    run(home, 3);
    run(home, 1 / 60, { fireLaser: true, fireTorpedo: true });
    expect(home.bolts.length + home.torpedoes.length).toBeGreaterThan(0);
    expect(home.raiders[0]!.mode).toBe('attack');
    const away = goThrough(universe);
    expect(away.bolts).toHaveLength(0);
    expect(away.raiders.every((r) => r.mode === 'patrol')).toBe(true);
    const back = goThrough(universe);
    expect(back).toBe(home);
    expect(back.bolts).toHaveLength(0);
    expect(back.torpedoes).toHaveLength(0);
    expect(back.raiders[0]!.mode).toBe('patrol');
  });

  it('remembers what you charted when you come back', () => {
    const universe = start();
    run(universe.current, 0.1);
    const before = universe.current.places.filter((p) => p.charted).map((p) => p.id);
    expect(before.length).toBeGreaterThan(0);
    goThrough(universe);
    const home = goThrough(universe);
    expect(home.places.filter((p) => p.charted).map((p) => p.id)).toEqual(before);
    run(home, 0.1);
    expect(knownPlaces(home).some((p) => p.id === 'quiet-door')).toBe(true);
  });

  it('keeps destroyed raiders away until enough time has passed', () => {
    const wait = (seconds: number): boolean => {
      const universe = start();
      const raider = universe.current.raiders[0]!;
      raider.alive = false;
      run(goThrough(universe), seconds);
      goThrough(universe);
      return raider.alive;
    };
    expect(wait(10)).toBe(false);
    expect(wait(130)).toBe(true);
  });

  it('relaunches in the system where you were destroyed', () => {
    const universe = start();
    const world = goThrough(universe);
    world.defences = { shield: 0, hull: 1, sinceHit: 0 };
    world.relaunchIn = 0.5;
    expect(run(world, 1).some((e) => e.type === 'relaunched')).toBe(true);
    expect(distance(world.ship.position, vec(...world.def.spawn.position))).toBeLessThan(50);
  });
});

it.each(loadSystems().map((s) => [s.name, s.id] as const))('keeps %s playable from its start', (_, id) => {
  const { current } = createUniverse(loadSystems(), id);
  expect(run(current, 60).some((e) => e.type === 'under-attack')).toBe(false);
}, 20_000);
