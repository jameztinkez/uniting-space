import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { carriedBy, gasAt, orbitPoint, tailWidth } from '../src/sim/comets';
import { holdUsed } from '../src/sim/goods';
import { type Vec3, add, angleBetween, distance, dot, length, lookRotation, normalize, scale, sub, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S, forwardOf } from '../src/sim/ship';
import { SystemFileError, parseSystem } from '../src/sim/system';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const DT = 1 / 60;
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, DT);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();
const comingFrom = (world: World): Vec3 => world.comets[0]!.place.position;

const load = () => {
  const world = createWorld(loadSystems()[0]!, S);
  world.raiders = [];
  return { world, comet: world.comets[0]! };
};
/** Puts a ship at rest `along` metres down the tail and `aside` from the middle of it, facing the ice. */
const inTail = (along: number, aside = 0) => {
  const { world, comet } = load();
  step(world);
  const side = normalize(vec(comet.tail.y, -comet.tail.x, 0));
  world.ship.position = add(comet.place.position, add(scale(comet.tail, along), scale(side, aside)));
  world.ship.velocity = vec();
  world.ship.orientation = lookRotation(sub(comet.place.position, world.ship.position));
  return { world, comet };
};

describe('comets', () => {
  it('go round the star, quick close in and slow far out, and come back', () => {
    for (const def of loadSystems()) {
      for (const comet of def.comets) {
        const lap = comet.minutes * 60;
        const speed = (at: number): number => distance(orbitPoint(comet, vec(), at), orbitPoint(comet, vec(), at + 1));
        const near = (1 - comet.startsAt) * lap;
        expect(speed(near)).toBeGreaterThan(speed(near + lap / 2) * 2);
        expect(length(orbitPoint(comet, vec(), near))).toBeCloseTo(Math.hypot(...comet.position), -1);
        expect(length(orbitPoint(comet, vec(), near + lap / 2))).toBeCloseTo(comet.furthest, -1);
        expect(distance(orbitPoint(comet, vec(), 10), orbitPoint(comet, vec(), 10 + lap))).toBeLessThan(1);
      }
    }
  });

  it('stream their tails away from the star', () => {
    const { world, comet } = load();
    run(world, 2);
    expect(dot(comet.tail, normalize(comet.place.position))).toBeGreaterThan(0.7);
    expect(gasAt(comet, add(comet.place.position, scale(comet.tail, 8000)))).toBeGreaterThan(0.9);
    expect(gasAt(comet, sub(comet.place.position, scale(comet.tail, 8000)))).toBe(0);
    expect(gasAt(comet, add(comet.place.position, scale(comet.tail, comet.def.tail + 100)))).toBe(0);
  });

  it('carry a ship along with them, engine on or off', () => {
    for (const cut of [true, false]) {
      const { world, comet } = inTail(5000);
      world.ship.engineCut = cut;
      const events = run(world, 15);
      expect(events.filter((e) => e.type === 'comet')).toMatchObject([{ inside: true }]);
      const before = distance(world.ship.position, comet.place.position);
      run(world, 20);
      expect(Math.abs(distance(world.ship.position, comet.place.position) - before)).toBeLessThan(700);
      expect(length(world.ship.velocity)).toBeGreaterThan(350);
    }
  });

  it('let a ship fly as usual on top of being carried', () => {
    const { world, comet } = inTail(9000);
    run(world, 1);
    const before = distance(world.ship.position, comet.place.position);
    run(world, 6, { throttleChange: 1 });
    expect(before - distance(world.ship.position, comet.place.position)).toBeGreaterThan(2000);
    const own = sub(world.ship.velocity, carriedBy(world));
    expect(length(own)).toBeCloseTo(S.maxSpeed, -1);
    expect(angleBetween(normalize(own), forwardOf(world.ship))).toBeLessThan(0.01);
  });

  it('fling a ship out at their own speed if it leaves with the engine cut', () => {
    const { world, comet } = inTail(5000);
    world.ship.engineCut = true;
    run(world, 12);
    const speed = length(comet.place.velocity);
    const side = normalize(vec(comet.tail.y, -comet.tail.x, 0));
    world.ship.position = add(world.ship.position, scale(side, tailWidth(comet.def, 14_000) * 2));
    const events = run(world, 1);
    expect(events.filter((e) => e.type === 'comet')).toMatchObject([{ inside: false }]);
    expect(length(world.ship.velocity)).toBeGreaterThan(speed * 0.9);
  });

  it('do not hold up a ship passing through in warp', () => {
    const { world } = inTail(6000);
    world.ship.drive = 'warp';
    const forward = normalize(vec(1, 0.2, 0));
    world.ship.orientation = lookRotation(forward);
    world.ship.velocity = scale(forward, 5000);
    run(world, 0.5);
    expect(world.ship.drive).toBe('warp');
    expect(length(world.ship.velocity)).toBeGreaterThan(4900);
  });

  it('barely slow a ship coasting through at warp speed', () => {
    const { world } = inTail(6000);
    const forward = normalize(vec(1, 0.2, 0));
    world.ship.engineCut = true;
    world.ship.velocity = scale(forward, 4800);
    run(world, 0.6);
    expect(length(world.ship.velocity)).toBeGreaterThan(4000);
  });

  it('shove a waiting ship along rather than running through it', () => {
    const { world, comet } = load();
    world.ship.position = add(comingFrom(world), scale(normalize(comet.place.velocity), 6000));
    for (let i = 0; i < 25 * 60; i++) {
      step(world);
      expect(distance(world.ship.position, comet.place.position)).toBeGreaterThan(comet.def.radius);
    }
  });

  it('stop a ship from flying into the ice', () => {
    const { world, comet } = inTail(4000);
    for (let i = 0; i < 20 * 60; i++) {
      world.ship.orientation = lookRotation(sub(comet.place.position, world.ship.position));
      step(world, { throttleChange: 1, thruster: true });
      expect(distance(world.ship.position, comet.place.position)).toBeGreaterThan(comet.def.radius);
    }
    expect(distance(world.ship.position, comet.place.position)).toBeLessThan(comet.def.radius + 200);
  });

  it('give gas anywhere in the tail, and more of it near the ice', () => {
    const gathered = (along: number): number => {
      const { world, comet } = inTail(along);
      // Look away from the ice, so that the beam has nothing solid to catch.
      world.ship.orientation = lookRotation(comet.tail);
      world.ship.engineCut = true;
      run(world, 15, { useBeam: true });
      return holdUsed(world.hold);
    };
    const [near, far] = [gathered(1500), gathered(10_000)];
    expect(far).toBeGreaterThan(2);
    expect(near).toBeGreaterThan(far * 1.5);
  });

  it('can have the ice itself mined up close', () => {
    const { world } = inTail(900);
    world.ship.engineCut = true;
    run(world, 0.2);
    expect(world.mining.target).toMatchObject({ gas: false, yields: ['water', 'crystals', 'helium'] });
    run(world, 12, { useBeam: true });
    expect(world.hold.water).toBeGreaterThan(0);
  });

  it('give nothing to a ship outside the tail', () => {
    const { world } = inTail(5000, 6000);
    run(world, 1, { useBeam: true });
    expect(world.ride).toBeNull();
    expect(world.mining.target).toBeNull();
  });

  const starts = [vec(38_300, 2350, 16_700), vec(-60_000, 20_000, 30_000), vec(3000, 40_000, -80_000)];
  it.each(starts.flatMap((from) => [0, 200, 400, 600].map((later) => [from.x, later, from] as const)))('can be caught by the autopilot from x = %d after %d s, which ends up riding along', (_, later, from) => {
    const { world, comet } = load();
    world.time = later;
    world.ship.position = from;
    const events = step(world, { autopilot: 'old-faithless' });
    let seconds = 0;
    for (; seconds < 120 && !events.some((e) => e.type === 'autopilot' && e.status === 'arrived'); seconds += DT) events.push(...step(world));
    expect(seconds).toBeLessThan(75);
    expect(world.ride?.comet).toBe(comet);
    expect(angleBetween(forwardOf(world.ship), normalize(sub(comet.place.position, world.ship.position)))).toBeLessThan(0.3);
    run(world, 10);
    expect(distance(world.ship.position, comet.place.position)).toBeLessThan(comet.place.gravityRadius);
  }, 20_000);

  it('need a clear way round', () => {
    const problems = (change: (comet: any) => void): string[] => {
      const file = structuredClone(loadSystems()[0]!) as any;
      change(file.comets[0]);
      try {
        parseSystem(file);
      } catch (error) {
        if (error instanceof SystemFileError) return error.problems;
        throw error;
      }
      return [];
    };
    expect(problems(() => {})).toEqual([]);
    expect(problems((c) => { c.position = [49_400, 3000, 26_600]; c.towards = [-1, 0, 2]; })).toContain('old-faithless: its orbit passes too close to haven');
    expect(problems((c) => { c.towards = c.position; })).toEqual(['old-faithless: towards must point across the line to the star']);
    expect(problems((c) => { c.minutes = 5; })).toContain('old-faithless: too fast to catch, so give it more minutes');
    expect(problems((c) => { c.furthest = 20_000; })).toContain('old-faithless: furthest is closer to the star than its closest point');
    expect(problems((c) => { c.id = 'haven'; })).toContain('haven: this id is used more than once');
  }, 20_000);
});
