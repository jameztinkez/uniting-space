import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { damageTarget } from '../src/sim/combat';
import { stepFreighters } from '../src/sim/freighters';
import { GUN_BOUNTY } from '../src/sim/guns';
import { fromHull, isInHull, roomOf } from '../src/sim/hulls';
import { add, distance, length, lookRotation, rotate, scale, sub, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { SystemFileError, parseSystem } from '../src/sim/system';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] =>
  stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();

const load = () => {
  const world = createWorld(loadSystems()[0]!, S);
  world.crates = [];
  world.raiders = [];
  return { world, freighter: world.freighters[0]! };
};
/** Puts the ship at a point on the freighter's own axes, moving along with it. */
const park = (world: World, at: [number, number, number]): void => {
  const { place } = world.freighters[0]!;
  world.ship.position = world.ship.previousPosition = fromHull(place, vec(...at));
  world.ship.velocity = place.velocity;
  world.ship.orientation = lookRotation(sub(place.position, world.ship.position));
  world.ship.engineCut = true;
};
const disarm = (world: World): WorldEvent[] => {
  const events: WorldEvent[] = [];
  for (const gun of world.freighters[0]!.guns) damageTarget(world, gun, 1000, events);
  return events;
};

describe('raider cargo ships', () => {
  it('sail round their route and keep to it', () => {
    const { world, freighter } = load();
    const reached = new Set<number>();
    for (let i = 0; i < 1800 * 60; i++) {
      stepFast(world);
      reached.add(freighter.leg);
      const [a, b] = freighter.route as [typeof freighter.route[0], typeof freighter.route[0]];
      const line = sub(b, a);
      const t = Math.min(1, Math.max(0, (sub(freighter.place.position, a).x * line.x + sub(freighter.place.position, a).y * line.y + sub(freighter.place.position, a).z * line.z) / length(line) ** 2));
      if (i % 600 === 0) expect(distance(freighter.place.position, add(a, scale(line, t)))).toBeLessThan(3000);
    }
    expect([...reached].sort()).toEqual([0, 1]);
  });

  it('open fire on anyone in range, but not on a cloaked ship', () => {
    const { world } = load();
    park(world, [0, 700, 0]);
    world.gear.timers.cloak = { phase: 'active', left: 100 };
    expect(run(world, 4).some((e) => e.type === 'shot')).toBe(false);
    world.gear.timers.cloak = { phase: 'ready', left: 0 };
    const events = run(world, 6);
    expect(events.filter((e) => e.type === 'freighter')).toMatchObject([{ phase: 'firing' }]);
    expect(events.some((e) => e.type === 'hit' && e.onPlayer)).toBe(true);
  });

  it('can only be hit where the turrets are', () => {
    const { world, freighter } = load();
    park(world, [600, 0, -60]);
    world.gear.timers.aegis = { phase: 'active', left: 0.01 };
    run(world, 3, { fireLaser: true });
    expect(freighter.guns.every((g) => g.alive)).toBe(true);
    const gun = freighter.guns[2]!;
    for (const other of freighter.guns) if (other !== gun) other.stunnedFor = 99;
    park(world, [0, 500, -20]);
    for (let i = 0; i < 8 * 60 && gun.alive; i++) {
      world.lock = gun;
      world.defences.hull = 100;
      step(world, { fireLaser: true, aim: sub(gun.position, world.ship.position) });
    }
    expect(gun.alive).toBe(false);
  });

  it('stop and open up once every turret is gone', () => {
    const { world, freighter } = load();
    park(world, [0, 900, 0]);
    const before = world.pilot.credits;
    expect(disarm(world).filter((e) => e.type === 'freighter')).toMatchObject([{ phase: 'disabled' }]);
    expect(world.pilot.credits).toBe(before + 6 * GUN_BOUNTY);
    expect(world.crates).toHaveLength(0);
    const events = run(world, 12);
    expect(events.filter((e) => e.type === 'freighter')).toMatchObject([{ phase: 'open' }]);
    expect(length(freighter.place.velocity)).toBe(0);
    expect(world.crates).toHaveLength(8);
    for (const crate of world.crates) {
      expect(roomOf(freighter.place, crate.position)).toBe(0);
      expect(isInHull({ ...freighter.place, hull: freighter.place.hull! }, crate.position)).toBe(false);
    }
  });

  it('keep their cargo out of reach until you fly in through the back', () => {
    const { world, freighter } = load();
    park(world, [0, 0, -700]);
    // The doors are shut, so there is no way in yet.
    world.ship.velocity = add(freighter.place.velocity, rotate(freighter.place.orientation, vec(0, 0, 150)));
    for (const gun of freighter.guns) gun.stunnedFor = 99;
    run(world, 6);
    expect(roomOf(freighter.place, world.ship.position)).toBe(-1);

    disarm(world);
    run(world, 12);
    park(world, [0, 0, -500]);
    run(world, 2, { useBeam: true });
    expect(world.hold).toEqual({});
    world.ship.velocity = rotate(freighter.place.orientation, vec(0, 0, 120));
    const events = run(world, 4, { useBeam: true });
    expect(roomOf(freighter.place, world.ship.position)).toBe(0);
    events.push(...run(world, 15, { useBeam: true }));
    expect(events.filter((e) => e.type === 'salvaged').length).toBeGreaterThan(2);
    expect(Object.values(world.hold).reduce((a, b) => a + b, 0)).toBeGreaterThan(10);
  });

  it('push a ship aside rather than passing through it', () => {
    const { world, freighter } = load();
    for (const gun of freighter.guns) gun.stunnedFor = 999;
    park(world, [0, 0, 400]);
    world.ship.velocity = vec();
    for (let i = 0; i < 15 * 60; i++) {
      step(world);
      expect(isInHull({ ...freighter.place, hull: freighter.place.hull! }, world.ship.position)).toBe(false);
    }
  });

  it('are patched up once nobody has been near for a while', () => {
    const { world, freighter } = load();
    park(world, [0, 900, 0]);
    disarm(world);
    run(world, 10);
    world.ship.position = add(freighter.place.position, vec(0, 60_000, 0));
    run(world, 235);
    expect(freighter.state).toBe('open');
    run(world, 10);
    expect(freighter.state).toBe('sailing');
    expect(freighter.guns.every((g) => g.alive)).toBe(true);
    expect(world.crates).toHaveLength(0);
  });

  it('need a route clear of everything else', () => {
    const file = JSON.parse(JSON.stringify(loadSystems()[0]!));
    file.freighters[0].route[1] = [48000, 0, 26000];
    try {
      parseSystem(file);
      expect.unreachable();
    } catch (error) {
      expect((error as SystemFileError).problems).toContain('the-fat-magpie: its route passes too close to haven');
    }
  });
});

/** Only the cargo ships, for long trips. */
const stepFast = (world: World): void => {
  world.ship.position = vec(0, 200_000, 0);
  stepFreighters(world, 1 / 60, []);
};
