import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { leadPoint } from '../src/sim/combat';
import { add, angleBetween, length, lookRotation, normalize, sub, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S, forwardOf } from '../src/sim/ship';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();

/** Open space with raiders at these places around the ship, which points along +Z. */
const scene = (...at: [number, number, number][]): World => {
  const world = createWorld(loadSystems()[0]!, S);
  world.ship.position = vec(0, 90_000, 0);
  world.ship.orientation = lookRotation(vec(0, 0, 1));
  world.raiders = world.raiders.slice(0, at.length);
  world.raiders.forEach((r, i) => {
    r.position = r.previousPosition = add(world.ship.position, vec(...at[i]!));
    r.home = r.position;
    r.mode = 'attack';
  });
  step(world);
  return world;
};
const offAim = ({ ship, lock }: World): number =>
  angleBetween(forwardOf(ship), normalize(leadPoint(sub(lock!.position, ship.position), sub(lock!.velocity, ship.velocity), S.laser.speed)));
const settle = (world: World, controls: Partial<Controls> = {}): number => {
  let steps = 0;
  for (; world.swing && steps < 200; steps++) step(world, controls);
  return steps / 60;
};

describe('picking the next enemy', () => {
  it.each([[0, 0, -900], [900, 0, 0], [-300, 700, -400], [0, -900, 1]] as const)('swings the guns onto one at %i, %i, %i within a second', (...at) => {
    const world = scene([...at]);
    step(world, { nextLock: true });
    expect(world.lock).toBe(world.raiders[0]);
    expect(settle(world)).toBeLessThan(1);
    expect(offAim(world)).toBeLessThan(0.05);
  });

  it('lets shots land straight away', () => {
    const world = scene([200, 100, -800]);
    step(world, { nextLock: true });
    settle(world);
    expect(run(world, 1, { fireLaser: true }).some((e) => e.type === 'hit' && !e.onPlayer)).toBe(true);
  });

  it('turns to a different one each time', () => {
    const world = scene([800, 0, 0], [-1000, 0, 0]);
    const first = world.lock;
    step(world, { nextLock: true });
    settle(world);
    expect(world.lock).not.toBe(first);
    expect(offAim(world)).toBeLessThan(0.05);
  });

  it('keeps the drift while the engine is cut, and steers the ship while it is on', () => {
    const world = scene([0, 0, -900]);
    world.ship.velocity = vec(0, 0, 3000);
    world.ship.engineCut = true;
    step(world, { nextLock: true });
    settle(world);
    expect(forwardOf(world.ship).z).toBeLessThan(-0.9);
    expect(world.ship.velocity.z).toBeGreaterThan(2500);

    const powered = scene([0, 0, -900]);
    powered.ship.throttle = 1;
    run(powered, 1);
    step(powered, { nextLock: true });
    settle(powered);
    step(powered);
    expect(angleBetween(forwardOf(powered.ship), normalize(powered.ship.velocity))).toBeLessThan(0.02);
  });

  it('hands the steering back as soon as it is there', () => {
    const world = scene([0, 0, -900]);
    step(world, { nextLock: true });
    settle(world, { yaw: 1 });
    const before = forwardOf(world.ship);
    run(world, 0.5, { yaw: 1 });
    expect(angleBetween(before, forwardOf(world.ship))).toBeGreaterThan(0.2);
  });

  it('leaves the ship alone in warp, on autopilot and with nobody about', () => {
    const warping = scene([0, 0, -900]);
    warping.ship.drive = 'warp';
    warping.ship.velocity = vec(0, 0, 3000);
    step(warping, { nextLock: true });
    expect(warping.swing).toBeNull();

    const flying = scene([0, 0, -900]);
    step(flying, { autopilot: 'haven' });
    step(flying, { nextLock: true });
    expect(flying.swing).toBeNull();

    const alone = scene();
    step(alone, { nextLock: true });
    expect(alone.swing).toBeNull();
  });

  it('does not shake raiders off by itself', () => {
    const world = scene([900, 0, 0], [-900, 0, 100]);
    world.ship.throttle = 1;
    run(world, 1, { thruster: true });
    const events = [...step(world, { nextLock: true, thruster: true })];
    while (world.swing) events.push(...step(world, { thruster: true }));
    events.push(...run(world, 0.5, { thruster: true }));
    expect(length(world.ship.velocity)).toBeGreaterThan(300);
    expect(events.some((e) => e.type === 'lock-broken')).toBe(false);
  });
});
