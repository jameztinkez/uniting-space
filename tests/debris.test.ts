import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { add, distance, length, lookRotation, sub, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { type Place, type World, type WorldEvent, createWorld, knownPlaces, stepWorld } from '../src/sim/world';

const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] =>
  stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();
const placeOf = (world: World, id: string): Place => world.places.find((p) => p.id === id)!;

/** Alone, `out` metres from the middle of the wreck and facing it. */
const near = (out: number): { world: World; wreck: Place } => {
  const world = createWorld(loadSystems()[0]!, S);
  world.raiders = [];
  const wreck = placeOf(world, 'meridian-wreck');
  world.ship.position = add(wreck.position, vec(0, out, 0));
  world.ship.orientation = lookRotation(vec(0, -1, 0));
  return { world, wreck };
};

describe('debris fields', () => {
  it.each([false, true])('knock a ship out of warp (engine cut: %s)', (engineCut) => {
    const { world, wreck } = near(5000);
    world.ship.drive = engineCut ? 'normal' : 'warp';
    world.ship.engineCut = engineCut;
    world.ship.velocity = vec(0, -4500, 0);
    run(world, 4);
    expect(world.ship.drive).toBe('normal');
    expect(length(world.ship.velocity)).toBeLessThan(S.thrusterSpeed * 1.05);
    expect(distance(world.ship.position, wreck.position)).toBeLessThan(wreck.radius);
  });

  it('choke the engine but leave the thruster working', () => {
    const { world, wreck } = near(1000);
    world.rocks.set(wreck.id, []);
    world.ship.throttle = 1;
    run(world, 2);
    expect(length(world.ship.velocity)).toBeLessThan(1);
    run(world, 2, { thruster: true });
    expect(length(world.ship.velocity)).toBeGreaterThan(100);
  });

  it('never strand anyone, even with the thruster run dry in the middle', () => {
    const { world, wreck } = near(0);
    world.ship.thrusterEnergy = 0;
    world.ship.thrusterLockout = true;
    let seconds = 0;
    for (; world.debris || seconds === 0; seconds += 1 / 60) {
      step(world, { thruster: true });
      if (seconds > 60) throw new Error(`still ${distance(world.ship.position, wreck.position)} m from the middle`);
    }
    expect(seconds).toBeLessThan(45);
  });

  it('catch the autopilot, which hands back the controls', () => {
    const { world, wreck } = near(40_000);
    world.places = world.places.filter((p) => p === wreck || p.id === 'cinder');
    const target = placeOf(world, 'cinder');
    target.position = add(wreck.position, vec(0, -40_000, 0));
    world.ship.orientation = lookRotation(sub(target.position, world.ship.position));
    step(world, { autopilot: target.id });
    const events = run(world, 25);
    expect(events).toContainEqual({ type: 'autopilot', status: 'lost', place: target });
    expect(world.autopilot).toBeNull();
    expect(world.debris).toBe(wreck);
    expect(step(world, { autopilot: target.id })).toContainEqual({ type: 'autopilot', status: 'lost', place: target });
  });

  it('lie across the way to Goliath from where players start', () => {
    const world = createWorld(loadSystems()[0]!, S);
    world.raiders = [];
    step(world, { autopilot: 'goliath' });
    expect(run(world, 30)).toContainEqual(expect.objectContaining({ type: 'autopilot', status: 'lost' }));
  });

  it('stay off the contact list until scanned', () => {
    const { world, wreck } = near(15_000);
    expect(knownPlaces(world)).not.toContain(wreck);
    const scan = step(world, { scan: true }).find((e) => e.type === 'scan');
    expect(knownPlaces(world)).toContain(wreck);
    expect(scan?.type === 'scan' && scan.revealed).toEqual([]);
  });

  it('can be mined for salvage', () => {
    const { world, wreck } = near(0);
    const goods = new Set(world.rocks.get(wreck.id)!.map((r) => r.good));
    expect(goods).toEqual(new Set(['scrap', 'alloys', 'relics']));
  });
});
