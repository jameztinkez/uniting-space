import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { add, distance, length, lookRotation, scale, sub, vec } from '../src/sim/math';
import { type HollowPlace, doorstep, isHollow, isInside } from '../src/sim/shell';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { insideSolid } from '../src/sim/solids';
import { type SystemFileError, parseSystem } from '../src/sim/system';
import { type World, type WorldEvent, createWorld, knownPlaces, stepWorld } from '../src/sim/world';

const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] =>
  stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();

const load = (): { world: World; sphere: HollowPlace } => {
  const world = createWorld(loadSystems()[0]!, S);
  world.raiders = [];
  return { world, sphere: world.places.find(isHollow)! };
};
/** Puts the ship somewhere, moving with its engine cut. */
const send = (world: World, position: ReturnType<typeof vec>, velocity: ReturnType<typeof vec>): void => {
  world.ship.position = world.ship.previousPosition = position;
  world.ship.velocity = velocity;
  world.ship.orientation = lookRotation(velocity);
  world.ship.engineCut = true;
};
/** A direction with no door in it. */
const WALL = vec(0, -1, 0);

describe('a Dyson sphere', () => {
  it.each([250, 2500, 4500])('keeps out a ship flying at its wall at %i m/s, from either side', (speed) => {
    for (const outside of [true, false]) {
      const { world, sphere } = load();
      const from = add(sphere.position, scale(WALL, outside ? sphere.radius + 6000 : sphere.shell.inner - 6000));
      send(world, from, scale(WALL, outside ? -speed : speed));
      for (let i = 0; i < 15 * 60; i++) {
        step(world);
        expect(isInside(sphere, world.ship.position)).toBe(!outside);
      }
    }
  });

  it('lets ships in through a door at full coasting speed, and shows what is inside only then', () => {
    const { world, sphere } = load();
    const door = sphere.shell.doors[0]!;
    send(world, add(doorstep(sphere, door, true), scale(door.axis, 3000)), scale(door.axis, -4000));
    const known = () => knownPlaces(world).map((p) => p.id);
    expect(known()).toContain(sphere.id);
    expect(known()).not.toContain('hollow-harbour');
    const events = run(world, 1.9);
    expect(events).toContainEqual({ type: 'sphere', place: sphere, inside: true });
    expect(isInside(sphere, world.ship.position)).toBe(true);
    expect(length(world.ship.velocity)).toBeGreaterThan(2500);
    expect(known()).toEqual(expect.arrayContaining(['hollow-harbour', 'ember']));
  });

  it('has doorways with solid sides', () => {
    const { world, sphere } = load();
    const door = sphere.shell.doors[0]!;
    const middle = add(sphere.position, scale(door.axis, (sphere.radius + sphere.shell.inner) / 2));
    send(world, middle, scale(vec(0, 1, 0), 200));
    run(world, 20);
    const offset = sub(world.ship.position, sphere.position);
    expect(insideSolid(world, world.ship.position)).toBe(false);
    expect(length(offset)).toBeGreaterThan(0);
  });

  it('stops shots at the wall but not in the doorway', () => {
    const { world, sphere } = load();
    const deep = (sphere.radius + sphere.shell.inner) / 2;
    expect(insideSolid(world, add(sphere.position, scale(WALL, deep)))).toBe(true);
    expect(insideSolid(world, add(sphere.position, scale(sphere.shell.doors[1]!.axis, deep)))).toBe(false);
    expect(insideSolid(world, add(sphere.position, scale(WALL, 8000)))).toBe(false);
  });

  it('hides you from raiders on the other side of the wall', () => {
    const def = loadSystems()[0]!;
    const world = createWorld(def, S);
    const sphere = world.places.find(isHollow)!;
    const raider = world.raiders[0]!;
    world.raiders = [raider];
    raider.home = raider.position = raider.previousPosition = add(sphere.position, scale(WALL, sphere.radius + 900));
    send(world, add(sphere.position, scale(WALL, sphere.shell.inner - 900)), vec(1, 0, 0));
    run(world, 5);
    expect(raider.mode).toBe('patrol');
    world.ship.position = add(raider.position, vec(0, -900, 0));
    run(world, 1);
    expect(raider.mode).toBe('attack');
  });

  it('can be left again by autopilot, from the harbour to Haven', () => {
    const { world, sphere } = load();
    const harbour = world.places.find((p) => p.id === 'hollow-harbour')!;
    send(world, add(harbour.position, vec(0, 600, 0)), vec(0, 1, 0));
    step(world, { autopilot: 'haven' });
    const events = run(world, 150);
    expect(events).toContainEqual({ type: 'sphere', place: sphere, inside: false });
    expect(events).not.toContainEqual({ type: 'heat' });
    expect(events.some((e) => e.type === 'autopilot' && e.status === 'arrived')).toBe(true);
  });

  it('is reached by autopilot at a door, facing the way in', () => {
    const { world, sphere } = load();
    step(world, { autopilot: sphere.id });
    const events = run(world, 90);
    expect(events.some((e) => e.type === 'autopilot' && e.status === 'arrived')).toBe(true);
    const nearest = Math.min(...sphere.shell.doors.map((d) => distance(doorstep(sphere, d, true), world.ship.position)));
    expect(nearest).toBeLessThan(400);
  });

  it('has its layout checked', () => {
    const problems = (change: (file: any) => void): string[] => {
      const file = structuredClone(loadSystems()[0]) as any;
      change(file);
      try {
        parseSystem(file);
      } catch (error) {
        return (error as SystemFileError).problems;
      }
      return [];
    };
    const at = (x: number, y: number, z: number) => [16_000 + x, 9000 + y, 104_000 + z];
    const harbour = (f: any) => f.stations.find((s: any) => s.id === 'hollow-harbour');
    expect(problems((f) => { harbour(f).position = at(0, -14_700, 0); })).toContain('hollow-harbour: touches the shell of the-hollow');
    expect(problems((f) => { harbour(f).position = at(3000, 600, -12_000); })).toContain('hollow-harbour: blocks a door of the-hollow');
    expect(problems((f) => { harbour(f).position = at(0, -4000, 0); })).toContain('hollow-harbour: too close to the heat of ember');
    expect(problems((f) => { f.spheres[0].core.radius = 8000; })).toContain('ember: too big for the-hollow');
    expect(problems((f) => { f.spheres[0].doors[0].towards = [0, 0, 0]; })).toContain('the-hollow: a door needs a direction');
  });
});
