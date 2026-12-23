import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { damagePlayer } from '../src/sim/combat';
import { heatAt } from '../src/sim/heat';
import { add, distance, lookRotation, scale, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { type SystemFileError, parseSystem } from '../src/sim/system';
import { type Place, type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] =>
  stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();

/** Above the star's pole, this far from the surface, facing it. */
const above = (height: number): { world: World; star: Place } => {
  const world = createWorld(loadSystems()[0]!, S);
  const star = world.places.find((p) => p.kind === 'star')!;
  world.raiders = [];
  world.defences = { shield: S.shield, hull: S.hull, sinceHit: 0 };
  world.ship.position = add(star.position, vec(0, star.radius + height, 0));
  world.ship.orientation = lookRotation(vec(0, -1, 0));
  return { world, star };
};

describe('heat near a star', () => {
  it('starts well above the surface and grows towards it', () => {
    const { world, star } = above(0);
    const reach = star.heatRadius - star.radius;
    const at = (height: number) => heatAt(world, add(star.position, vec(0, star.radius + height, 0)));
    expect(at(reach + 1)).toBe(0);
    expect(at(reach * 0.5)).toBeCloseTo(0.5);
    expect(at(10)).toBeGreaterThan(0.99);
  });

  it('destroys a ship that flies into it, but gives time to turn back', () => {
    const { world, star } = above(0);
    world.ship.position = add(star.position, vec(0, star.heatRadius + 100, 0));
    const events: WorldEvent[] = [];
    let seconds = 0;
    for (; world.relaunchIn <= 0 && seconds < 60; seconds += 1 / 60) events.push(...step(world, { throttleChange: 1, thruster: true }));
    expect(events).toContainEqual({ type: 'heat' });
    expect(events).toContainEqual({ type: 'player-destroyed' });
    expect(seconds).toBeGreaterThan(8);
    expect(seconds).toBeLessThan(45);
  });

  it('goes straight through a battleship shield, which weapons do not', () => {
    const { world } = above(500);
    world.gear.timers.aegis = { phase: 'active', left: 60 };
    damagePlayer(world, 50, []);
    expect(world.defences.shield).toBe(S.shield);
    run(world, 1);
    expect(world.defences.shield).toBeLessThan(S.shield - 20);
  });

  it('does not stop a fast pass from being survivable', () => {
    const { world, star } = above(0);
    world.ship.position = add(star.position, vec(star.radius * 1.2, 0, -20_000));
    world.ship.velocity = vec(0, 0, 4500);
    world.ship.engineCut = true;
    const events = run(world, 12);
    expect(events).toContainEqual({ type: 'heat' });
    expect(world.defences.hull).toBe(S.hull);
  });

  it('burns raiders as well, and the bounty is yours', () => {
    const world = createWorld(loadSystems()[0]!, S);
    const star = world.places.find((p) => p.kind === 'star')!;
    world.raiders = world.raiders.slice(0, 1);
    const raider = world.raiders[0]!;
    raider.position = raider.previousPosition = raider.home = add(star.position, vec(0, star.radius + 300, 0));
    const before = world.pilot.credits;
    run(world, 5);
    expect(raider.alive).toBe(false);
    expect(world.pilot.credits).toBeGreaterThan(before);
  });

  it('never touches the autopilot, even when the star is in the way', () => {
    const { world, star } = above(0);
    const target = world.places.find((p) => p.id === 'haven')!;
    world.ship.position = add(star.position, scale(target.position, -1));
    step(world, { autopilot: target.id });
    const events = run(world, 60);
    expect(events).toContainEqual({ type: 'autopilot', status: 'arrived', place: target });
    expect(events).not.toContainEqual({ type: 'heat' });
    expect(distance(world.ship.position, target.position)).toBeLessThan(target.gravityRadius);
  });

  it('is kept away from stations and starting points by the system file checks', () => {
    const file = structuredClone(loadSystems()[0]) as any;
    file.stations.find((s: any) => s.id === 'concord-station').position = [14_000, 0, 0];
    let problems: string[] = [];
    try {
      parseSystem(file);
    } catch (error) {
      problems = (error as SystemFileError).problems;
    }
    expect(problems).toContain('concord-station: too close to the heat of solace');
  });
});
