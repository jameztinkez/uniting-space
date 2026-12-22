import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { BEAST_HULL } from '../src/sim/beasts';
import { damageTarget } from '../src/sim/combat';
import { type Vec3, add, distance, lookRotation, normalize, scale, sub, vec } from '../src/sim/math';
import { createPilot } from '../src/sim/pilot';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { parseSystem } from '../src/sim/system';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';
import { BELLY, WORM } from '../src/sim/worms';

const DEF = loadSystems()[2]!;
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, each: (world: World) => Partial<Controls> = () => ({})): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, each(world))).flat();
const phases = (events: WorldEvent[]): string[] => events.flatMap((e) => (e.type === 'beast' ? [e.phase] : []));

/** In the worm's field, with nothing else about. */
const visit = (offset: Vec3, pilot = createPilot()) => {
  const world = createWorld(DEF, S, pilot);
  world.raiders = [];
  world.storm = null;
  const worm = world.worms[0]!;
  world.rocks.set(worm.field.id, []);
  world.ship.position = world.ship.previousPosition = add(worm.position, offset);
  world.ship.velocity = vec();
  world.ship.engineCut = true;
  return { world, worm };
};

const swallowed = (pilot = createPilot()) => {
  const { world, worm } = visit(vec(0, 0, 900), pilot);
  worm.mode = 'lunging';
  worm.hunting = true;
  world.ship.position = add(worm.position, vec(0, 0, 60));
  const events = step(world);
  return { world, worm, events };
};

describe('a giant worm', () => {
  it('prowls its field in one piece', () => {
    const { world, worm } = visit(vec(0, 30_000, 0));
    run(world, 120, () => {
      expect(distance(worm.position, worm.field.position)).toBeLessThan(worm.field.radius + 600);
      return {};
    });
    worm.spine.slice(1).forEach((p, i) => {
      expect(distance(p, worm.spine[i]!)).toBeGreaterThan(WORM.spacing * 0.7);
      expect(distance(p, worm.spine[i]!)).toBeLessThan(WORM.spacing * 1.1);
    });
  });

  it('takes no notice of a ship that drifts, and comes for one that thrusts', () => {
    const { world, worm } = visit(vec(1500, 0, 1500));
    expect(phases(run(world, 5))).toEqual([]);
    expect(phases(run(world, 1, () => ({ thruster: true })))).toEqual(['seen']);
    expect(worm.hunting).toBe(true);
  });

  it('loses a ship that goes quiet', () => {
    const { world, worm } = visit(vec(2500, 0, 2500));
    run(world, 1, () => ({ thruster: true }));
    // It drifts on out of the way, with everything off.
    world.ship.velocity = vec(400, 200, 0);
    const events = run(world, 25);
    expect(phases(events)).toContain('lost');
    expect(phases(events)).not.toContain('swallowed');
    expect(worm.hunting).toBe(false);
  });

  it('catches a ship that sits still and makes a noise', () => {
    const { world } = visit(vec(0, 0, 3000));
    world.ship.orientation = lookRotation(vec(0, 1, 0));
    const events = run(world, 40, (w) => {
      w.arms.power = 100;
      return { fireLaser: true };
    });
    expect(phases(events).slice(0, 2)).toEqual(['seen', 'strike']);
    expect(phases(events)).toContain('swallowed');
  });

  it('eats the rocks in its way', () => {
    const { world, worm } = visit(vec(0, 30_000, 0));
    const rock = { ...createWorld(DEF, S).rocks.get(worm.field.id)![0]!, position: sub(add(worm.position, scale(worm.heading, 100)), worm.field.position) };
    world.rocks.set(worm.field.id, [rock]);
    expect(run(world, 5).some((e) => e.type === 'rock-eaten' && e.rock === rock)).toBe(true);
    expect(world.rocks.get(worm.field.id)).toHaveLength(0);
  });
});

describe('being swallowed', () => {
  it('carries the ship along inside, and hurts', () => {
    const { world, worm, events } = swallowed();
    expect(phases(events)).toEqual(['swallowed']);
    run(world, 3, () => ({ thruster: true, throttleChange: 1, toggleWarp: true }));
    expect(world.swallowedBy).toBe(worm);
    expect(distance(world.ship.position, worm.spine[WORM.gullet]!)).toBeLessThan(1);
    expect(world.defences.shield).toBeLessThan(S.shield);
  });

  it('ends when the pilot shoots enough, facing open space', () => {
    const { world, worm } = swallowed();
    const events = run(world, 6, () => (world.swallowedBy ? { fireLaser: true, fireTorpedo: true } : {}));
    expect(phases(events)).toContain('spat-out');
    expect(world.swallowedBy).toBeNull();
    expect(worm.defences.hull).toBeLessThan(BEAST_HULL.worm);
    expect(world.relaunchIn).toBeLessThanOrEqual(0);
  });

  it('ends by itself for a pilot with nothing left to fire', () => {
    const { world } = swallowed();
    expect(phases(run(world, BELLY.longest + 1))).toContain('spat-out');
    expect(world.defences.hull).toBeGreaterThan(0);
  });
});

describe('driving it off', () => {
  it('brings up its treasure, once for each pilot', () => {
    const pilot = createPilot();
    const { world, worm } = visit(vec(0, 0, 1200), pilot);
    const events: WorldEvent[] = [];
    const before = world.crates.length;
    damageTarget(world, worm, BEAST_HULL.worm + 1, events);
    expect(phases(events)).toEqual(['driven-off']);
    const crates = world.crates.slice(before);
    expect(crates).toHaveLength(worm.def.cargo.length + 1);
    pilot.taken.push(...crates.map((c) => c.once!));
    const again = visit(vec(0, 0, 1200), pilot);
    damageTarget(again.world, again.worm, BEAST_HULL.worm + 1, []);
    expect(again.world.crates.filter((c) => c.once?.startsWith(worm.id))).toHaveLength(0);
  });

  it('can be done by hitting it anywhere along its length', () => {
    const { world, worm } = visit(vec());
    world.ship.position = add(worm.spine[30]!, vec(600, 0, 0));
    world.ship.orientation = lookRotation(normalize(vec(-1, 0, 0)));
    run(world, 1.5, () => ({ fireLaser: true }));
    expect(worm.defences.hull).toBeLessThan(BEAST_HULL.worm);
  });
});

it('has to live in a field of rocks', () => {
  const wrong = structuredClone(DEF);
  wrong.worms[0]!.field = 'last-garden';
  expect(() => parseSystem(wrong)).toThrow(/field of rocks/);
});
