import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { damageTarget, targets } from '../src/sim/combat';
import { fromHull, isInHull, toHull } from '../src/sim/hulls';
import { add, distance, length, lookRotation, rotate, scale, sub, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { SystemFileError, parseSystem } from '../src/sim/system';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] =>
  stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();

/** At a point on a ring's own axes, drifting along its way through at `speed`. */
const near = (id: string, at: [number, number, number], speed = 0) => {
  const world = createWorld(loadSystems()[0]!, S);
  const ring = world.rings.find((r) => r.place.id === id)!;
  const { ship } = world;
  ship.position = ship.previousPosition = fromHull(ring.place, vec(...at));
  const inwards = rotate(ring.place.orientation, vec(0, 0, -1));
  ship.orientation = ship.previousOrientation = lookRotation(inwards);
  ship.velocity = scale(inwards, speed);
  ship.engineCut = true;
  return { world, ring };
};
const alone = (world: World): void => {
  world.raiders = [];
};
/** Sends the nearest raider after the player from `at`, on the ring's axes. */
const attackFrom = ({ world, ring }: ReturnType<typeof near>, at: [number, number, number]) => {
  const raider = world.raiders.find((r) => r.groupId === 'lone-raider')!;
  raider.position = raider.previousPosition = fromHull(ring.place, vec(...at));
  raider.mode = 'attack';
  world.raiders = [raider];
  return raider;
};

describe('robot rings', () => {
  it.each([150, 1000, 4000])('let a ship through the middle at %i m/s without slowing it for the ring', (speed) => {
    const { world, ring } = near('the-kind-halo', [60, 0, 1500], speed);
    alone(world);
    const free = near('the-kind-halo', [60, 0, 1500], speed).world;
    alone(free);
    free.places = free.places.filter((p) => p.kind !== 'ring');
    for (let i = 0; i < 60 * 14 && toHull(ring.place, world.ship.position).z > -400; i++) {
      step(world);
      step(free);
    }
    expect(toHull(ring.place, world.ship.position).z).toBeLessThan(-400);
    expect(distance(world.ship.position, free.ship.position)).toBeLessThan(0.1);
  });

  it.each([150, 1000, 4000])('are solid metal at %i m/s', (speed) => {
    const { world, ring } = near('the-kind-halo', [240, 0, 3000], speed);
    alone(world);
    for (let i = 0; i < 60 * 25; i++) {
      step(world);
      expect(isInHull({ ...ring.place, hull: ring.place.hull! }, world.ship.position)).toBe(false);
    }
    expect(toHull(ring.place, world.ship.position).z).toBeGreaterThan(40);
  });

  it('do not stop the warp drive', () => {
    const { world, ring } = near('the-kind-halo', [0, 0, 800]);
    alone(world);
    run(world, 1);
    expect(world.gravitySource?.kind).not.toBe('ring');
    expect(ring.place.gravityRadius).toBe(0);
  });

  it('kill whoever attacks you, if they are friendly', () => {
    const scene = near('the-kind-halo', [0, 0, 600]);
    const raider = attackFrom(scene, [300, 200, 1600]);
    const events = run(scene.world, 10);
    expect(events.filter((e) => e.type === 'ring')).toMatchObject([{ phase: 'defending' }]);
    expect(raider.alive).toBe(false);
  });

  it('leave raiders alone who are not after you', () => {
    const scene = near('the-kind-halo', [0, 0, 600]);
    const raider = attackFrom(scene, [300, 200, 1600]);
    scene.world.ship.position = add(scene.ring.place.position, vec(0, 40_000, 0));
    raider.mode = 'patrol';
    expect(run(scene.world, 3).some((e) => e.type === 'shot')).toBe(false);
  });

  it('are not targets when friendly, and never shoot you', () => {
    const { world, ring } = near('the-kind-halo', [100, 0, 500]);
    alone(world);
    expect(targets(world).some((t) => t.kind === 'gun' && ring.guns.includes(t))).toBe(false);
    expect(run(world, 5).some((e) => e.type === 'shot')).toBe(false);
  });

  it('attack you when hostile, but cannot see into their own hole', () => {
    const { world } = near('the-grudge', [0, 0, 900]);
    alone(world);
    const events = run(world, 6);
    expect(events.filter((e) => e.type === 'ring')).toMatchObject([{ phase: 'firing' }]);
    expect(events.some((e) => e.type === 'hit' && e.onPlayer)).toBe(true);
    const inside = near('the-grudge', [0, 0, 0]).world;
    alone(inside);
    expect(run(inside, 5).some((e) => e.type === 'shot')).toBe(false);
  });

  it('go dark once every eye is shot out, and recover while nobody is near', () => {
    const { world, ring } = near('the-grudge', [0, 0, 900]);
    alone(world);
    const events: WorldEvent[] = [];
    for (const eye of ring.guns) damageTarget(world, eye, 1000, events);
    expect(events.filter((e) => e.type === 'ring')).toMatchObject([{ phase: 'dark' }]);
    expect(run(world, 5).some((e) => e.type === 'shot')).toBe(false);
    world.ship.position = add(ring.place.position, vec(0, 60_000, 0));
    run(world, 235);
    expect(ring.guns.some((g) => g.alive)).toBe(false);
    run(world, 10);
    expect(ring.guns.every((g) => g.alive)).toBe(true);
  });

  it('can have their eyes shot out with lasers', () => {
    const { world, ring } = near('the-grudge', [0, 0, 700]);
    alone(world);
    const eye = ring.guns.find((g) => g.up.z > 0)!;
    for (let i = 0; i < 10 * 60 && eye.alive; i++) {
      world.lock = eye;
      world.defences.hull = 100;
      step(world, { fireLaser: true, aim: sub(eye.position, world.ship.position) });
    }
    expect(eye.alive).toBe(false);
  });

  it('are lined up with by the autopilot, out of reach of hostile ones', () => {
    for (const [id, least] of [['the-kind-halo', 500], ['the-grudge', 1900]] as const) {
      const { world, ring } = near(id, [3000, 2000, -9000]);
      alone(world);
      world.ship.engineCut = false;
      const events = [...step(world, { autopilot: id }), ...run(world, 60)];
      expect(events.some((e) => e.type === 'autopilot' && e.status === 'arrived')).toBe(true);
      const at = toHull(ring.place, world.ship.position);
      expect(Math.hypot(at.x, at.y)).toBeLessThan(280);
      expect(at.z).toBeLessThan(-least);
      expect(length(world.ship.velocity)).toBeLessThan(20);
    }
  });

  it('must be kept away from where players start if hostile', () => {
    const file = JSON.parse(JSON.stringify(loadSystems()[0]!));
    file.rings[1].position = [36000, 4000, 15000];
    try {
      parseSystem(file);
      expect.unreachable();
    } catch (error) {
      expect((error as SystemFileError).problems).toContain('the-grudge: a hostile ring is too close to where players start');
    }
  });
});
