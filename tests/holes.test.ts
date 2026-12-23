import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { NO_RETURN, fallAt, fallSpeed, wayOut } from '../src/sim/holes';
import { type Vec3, add, angleBetween, distance, dot, length, lookRotation, normalize, sub, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { SystemFileError, parseSystem } from '../src/sim/system';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const DT = 1 / 60;
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, DT);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();

/** A ship so many radii from the hole, facing away from it unless told otherwise. */
const near = (radii: number, facing: Vec3 = vec(1, 0, 0)) => {
  const world = createWorld(loadSystems()[1]!, S);
  world.crates = [];
  world.raiders = world.raiders.slice(0, 1);
  const hole = world.places.find((p) => p.kind === 'hole')!;
  world.ship.position = world.ship.previousPosition = add(hole.position, vec(hole.radius * radii, 0, 0));
  world.ship.orientation = lookRotation(facing);
  const range = (): number => distance(world.ship.position, hole.position) / hole.radius;
  return { world, hole, range };
};

describe('black holes', () => {
  it('pull harder the closer you get, and not at all from far away', () => {
    expect(fallSpeed(1000, 9000)).toBe(0);
    expect(fallSpeed(1000, 5000)).toBeCloseTo(500);
    for (let r = 8900; r > 1000; r -= 100) expect(fallSpeed(1000, r - 100)).toBeGreaterThan(fallSpeed(1000, r));
  });

  it('let a ship fly away on engines from outside the point of no return', () => {
    const outside = near(NO_RETURN + 0.8);
    outside.world.ship.throttle = 1;
    outside.world.ship.velocity = vec(S.maxSpeed, 0, 0);
    const events = run(outside.world, 90, { throttleChange: 1 });
    expect(events.filter((e) => e.type === 'hole')).toMatchObject([{ inside: true }, { inside: false }]);
  }, 20_000);

  it('keep a ship on engines that was inside the point of no return', () => {
    const inside = near(NO_RETURN - 1);
    inside.world.ship.throttle = 1;
    inside.world.ship.velocity = vec(S.maxSpeed, 0, 0);
    expect(run(inside.world, 60, { throttleChange: 1 }).some((e) => e.type === 'swallowed')).toBe(true);
  }, 20_000);

  it('can be escaped on thrusters from closer in, up to a point', () => {
    const lucky = near(3.2);
    lucky.world.ship.throttle = 1;
    expect(run(lucky.world, 40, { throttleChange: 1, thruster: true }).some((e) => e.type === 'swallowed')).toBe(false);
    const doomed = near(1.7);
    doomed.world.ship.throttle = 1;
    expect(run(doomed.world, 20, { throttleChange: 1, thruster: true }).some((e) => e.type === 'swallowed')).toBe(true);
  });

  it('say which way out is left', () => {
    const at = (radii: number) => {
      const { world } = near(radii);
      step(world);
      return wayOut(world);
    };
    expect([at(10), at(7), at(4), at(1.5)]).toEqual([null, 'engine', 'thruster', 'coast']);
  });

  it('bend the path of a ship that drifts past, and give back the speed they lent it', () => {
    const { world, hole, range } = near(9.2);
    // In from the side, aimed to miss by four radii.
    world.ship.position = add(hole.position, vec(-9.2 * hole.radius, 0, 4 * hole.radius));
    world.ship.engineCut = true;
    world.ship.velocity = vec(1000, 0, 0);
    let fastest = 0;
    let closest = Infinity;
    for (let t = 0; t < 60 * 60 && (range() < 9.2 || closest > 9); t++) {
      step(world);
      fastest = Math.max(fastest, length(world.ship.velocity));
      closest = Math.min(closest, range());
    }
    expect(closest).toBeGreaterThan(1.5);
    expect(fastest).toBeGreaterThan(1120);
    expect(length(world.ship.velocity)).toBeGreaterThan(900);
    expect(length(world.ship.velocity)).toBeLessThan(1100);
    // Turned towards the side the hole is on.
    expect(angleBetween(normalize(world.ship.velocity), vec(1, 0, 0))).toBeGreaterThan(0.4);
    expect(world.ship.velocity.z).toBeLessThan(0);
  });

  it('destroy a ship that falls in, which starts again as usual', () => {
    const { world } = near(1.2);
    const events = run(world, 5);
    expect(events.filter((e) => e.type === 'swallowed' || e.type === 'player-destroyed').map((e) => e.type)).toEqual(['swallowed', 'player-destroyed']);
    expect(events.some((e) => e.type === 'relaunched')).toBe(true);
    expect(world.fall).toBeNull();
    expect(world.defences.hull).toBe(S.hull);
  });

  it('knock a ship out of warp at the edge of the pull', () => {
    const { world, range } = near(20, vec(-1, 0, 0));
    world.ship.drive = 'warp';
    world.ship.velocity = vec(-5000, 0, 0);
    for (let t = 0; t < 600 && world.ship.drive === 'warp'; t++) step(world);
    expect(range()).toBeGreaterThan(8);
  });

  it('swallow raiders lured too close, and pay their bounty', () => {
    const { world, hole } = near(30);
    const raider = world.raiders[0]!;
    raider.position = raider.home = add(hole.position, vec(0, 0, hole.radius * 1.3));
    const before = world.pilot.credits;
    run(world, 4);
    expect(raider.alive).toBe(false);
    expect(world.pilot.credits).toBeGreaterThan(before);
    expect(world.crates).toHaveLength(0);
  });

  it('curve shots', () => {
    const { world, hole } = near(6, vec(0, 0, 1));
    world.ship.engineCut = true;
    step(world, { fireLaser: true });
    const [bolt] = world.bolts;
    run(world, 0.8);
    expect(dot(bolt!.carry, normalize(sub(hole.position, bolt!.position)))).toBeGreaterThan(10);
    expect(length(bolt!.own)).toBeGreaterThan(1000);
  });

  it('pull at nothing in systems without one', () => {
    expect(fallAt(createWorld(loadSystems()[0]!, S), vec(1, 2, 3))).toBeNull();
  });

  it('need room around them', () => {
    const problems = (position: number[]): string[] => {
      const file = structuredClone(loadSystems()[1]!) as any;
      file.holes[0].position = position;
      try {
        parseSystem(file);
      } catch (error) {
        if (error instanceof SystemFileError) return error.problems;
        throw error;
      }
      return [];
    };
    expect(problems([26_600, 3800, 85_000])).toContain('the-scree: within the pull of the-undertow');
    expect(problems([58_900, -2800, 50_000])).toContain('saltmere and the-undertow overlap');
    expect(problems([-88_900, 4700, 30_000])).toContain('spawn: players would start inside the-undertow');
  });
});
