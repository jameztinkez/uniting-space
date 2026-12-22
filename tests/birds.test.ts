import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { BEAST_HULL } from '../src/sim/beasts';
import { NEST_REACH, TERRITORY } from '../src/sim/birds';
import { damageTarget, isAttacking } from '../src/sim/combat';
import { fromHull, overlap } from '../src/sim/hulls';
import { add, cross, distance, lookRotation, normalize, scale, vec } from '../src/sim/math';
import { createPilot } from '../src/sim/pilot';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { parseSystem } from '../src/sim/system';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const DEF = loadSystems()[1]!;
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, each: (world: World) => Partial<Controls> = () => ({})): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, each(world))).flat();
const phases = (events: WorldEvent[]): string[] => events.flatMap((e) => (e.type === 'beast' ? [e.phase] : []));

const visit = (away: number) => {
  const world = createWorld(DEF, S, createPilot());
  world.raiders = [];
  world.freighters = [];
  world.storm = null;
  const bird = world.birds[0]!;
  world.ship.position = world.ship.previousPosition = add(bird.nest.position, vec(0, 0, away));
  world.ship.orientation = lookRotation(vec(0, 0, 1));
  world.ship.velocity = vec();
  return { world, bird };
};
/** Never dies, so a chase can be watched for as long as it takes. */
const tough = (world: World): void => { world.defences.hull = 100; world.defences.shield = 100; };

describe('a giant bird', () => {
  it('circles its nest, out of the way of it, while nobody is near', () => {
    const { world, bird } = visit(TERRITORY + 3000);
    const events = run(world, 60, () => {
      expect(distance(bird.position, bird.nest.position)).toBeGreaterThan(NEST_REACH);
      expect(distance(bird.position, bird.nest.position)).toBeLessThan(3000);
      return {};
    });
    expect(phases(events)).toEqual([]);
    expect(isAttacking(world, bird)).toBe(false);
  });

  it('screams before it dives, and catches a ship that flies straight on', () => {
    const { world } = visit(TERRITORY - 500);
    const events = run(world, 14, (w) => { tough(w); return { throttleChange: 1 }; });
    const seen = phases(events);
    expect(seen[0]).toBe('seen');
    expect(seen.indexOf('strike')).toBeGreaterThan(0);
    expect(seen.indexOf('caught')).toBeGreaterThan(seen.indexOf('strike'));
  });

  it('misses a ship that breaks hard to the side', () => {
    const { world, bird } = visit(3000);
    const events = run(world, 60, (w) => {
      tough(w);
      if (bird.mode === 'striking' || bird.mode === 'winding') {
        const across = normalize(cross(bird.heading, vec(0, 1, 0)));
        w.ship.orientation = lookRotation(across);
        return { throttleChange: 1, thruster: true };
      }
      w.ship.velocity = scale(w.ship.velocity, 0.9);
      return {};
    });
    const dives = phases(events).filter((p) => p === 'strike').length;
    expect(dives).toBeGreaterThan(3);
    expect(phases(events).filter((p) => p === 'caught').length).toBeLessThan(dives / 3);
  });

  it('gives up on a ship that goes to warp', () => {
    const { world, bird } = visit(5000);
    run(world, 1);
    expect(bird.hunting).toBe(true);
    world.ship.drive = 'warp';
    world.ship.velocity = vec(0, 0, S.warpSpeed);
    const events = run(world, 3);
    expect(phases(events)).toContain('lost');
    expect(bird.mode).toBe('circling');
  });

  it('is driven off for a while, never killed, and comes back whole', () => {
    const { world, bird } = visit(TERRITORY + 3000);
    const events: WorldEvent[] = [];
    damageTarget(world, bird, BEAST_HULL.bird + 1, events);
    expect(phases(events)).toEqual(['driven-off']);
    run(world, 30);
    expect(bird.alive).toBe(false);
    expect(distance(bird.position, bird.nest.position)).toBeGreaterThan(8000);
    run(world, 120);
    expect(bird.alive).toBe(true);
    expect(bird.defences.hull).toBe(BEAST_HULL.bird);
    expect(distance(bird.position, bird.nest.position)).toBeLessThan(3000);
  });
});

describe('its nest', () => {
  it('holds treasure that a ship can reach, and that is there only once', () => {
    const { world, bird } = visit(TERRITORY + 3000);
    const inside = world.crates.filter((c) => c.stowedIn === bird.nest);
    expect(inside).toHaveLength(5);
    for (const { position } of inside) expect(overlap({ ...bird.nest, hull: bird.nest.hull! }, position, 12)).toBeNull();
    // The way in is from above.
    for (let up = 0; up < 1000; up += 5) expect(overlap({ ...bird.nest, hull: bird.nest.hull! }, fromHull(bird.nest, vec(0, 0, up - 30)), 16)).toBeNull();
    const pilot = createPilot();
    pilot.taken.push(...inside.map((c) => c.once!));
    expect(createWorld(DEF, S, pilot).crates.filter((c) => c.stowedIn?.kind === 'nest')).toHaveLength(0);
  });

  it('may not be built where peaceful ships go', () => {
    const near = structuredClone(DEF);
    const { x, y, z } = add(vec(...near.stations[0]!.position), scale(normalize(vec(1, 1, 0)), 3000));
    near.birds[0]!.position = [x, y, z];
    expect(() => parseSystem(near)).toThrow(/nest/);
  });
});
