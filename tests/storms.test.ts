import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { fromHull } from '../src/sim/hulls';
import { type Vec3, add, distance, length, normalize, scale, sub, vec } from '../src/sim/math';
import { NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { STORM_NOTICE, gale, isSheltered, nearestShelter } from '../src/sim/storms';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const run = (world: World, seconds: number): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => stepWorld(world, NO_CONTROLS, 1 / 60)).flat();
const phases = (events: WorldEvent[]): string[] => events.flatMap((e) => (e.type === 'storm' ? [e.phase] : []));
const OPEN = vec(-60_000, 30_000, 60_000);

/** Drifting somewhere, with a storm due in a moment. */
const at = (point: Vec3, system = 0): World => {
  const world = createWorld(loadSystems()[system]!, S);
  world.raiders = world.raiders.slice(0, 1);
  world.ship.engineCut = true;
  world.ship.position = world.ship.previousPosition = point;
  Object.assign(world.storm!, { phase: 'coming', left: 0.5 });
  return world;
};
const placeOf = (world: World, id: string) => world.places.find((p) => p.id === id)!;
/** Just behind something, seen from the star. */
const behind = (world: World, id: string): Vec3 => {
  const p = placeOf(world, id);
  return add(p.position, scale(normalize(p.position), p.radius * 1.3));
};

describe('solar storms', () => {
  it('leave new arrivals alone, then give fair warning', () => {
    for (const def of loadSystems().filter((d) => d.storms)) {
      const world = createWorld(def, S);
      expect(world.storm!.phase).toBe('calm');
      expect(world.storm!.left).toBeGreaterThanOrEqual(240);
    }
    const world = at(OPEN);
    Object.assign(world.storm!, { phase: 'calm', left: 0.01 });
    expect(phases(run(world, 0.1))).toEqual(['coming']);
    expect(world.storm!.left).toBeGreaterThan(STORM_NOTICE - 1);
  });

  it('strip the shield of a ship in the open and hold it down, but leave the hull', () => {
    const world = at(OPEN);
    expect(phases(run(world, 9))).toEqual(['blowing']);
    expect(world.defences.shield).toBe(0);
    run(world, 20);
    expect(world.defences.shield).toBe(0);
    expect(world.defences.hull).toBe(S.hull);
  });

  it('pass, and let the shield recover', () => {
    const world = at(OPEN);
    const events = run(world, world.def.storms!.seconds + 1);
    expect(phases(events)).toEqual(['blowing', 'calm']);
    expect(gale(world)).toBe(0);
    run(world, 15);
    expect(world.defences.shield).toBe(S.shield);
  });

  it('cannot reach a ship behind a planet, but can in front of it', () => {
    const world = at(OPEN);
    const haven = placeOf(world, 'haven');
    expect(isSheltered(world, behind(world, 'haven'))).toBe(true);
    expect(isSheltered(world, sub(haven.position, scale(normalize(haven.position), haven.radius * 1.3)))).toBe(false);
    const hiding = at(behind(world, 'haven'));
    run(hiding, 12);
    expect(hiding.defences.shield).toBe(S.shield);
  });

  it('are kept off by stations, spheres and the insides of wrecks', () => {
    const world = at(OPEN);
    expect(isSheltered(world, add(placeOf(world, 'concord-station').position, vec(400, 0, 0)))).toBe(true);
    expect(isSheltered(world, add(world.places.find((p) => p.shell)!.position, vec(0, 9000, 0)))).toBe(true);
    expect(isSheltered(world, fromHull(placeOf(world, 'the-long-patience'), vec(0, 0, 300)))).toBe(true);
    expect(isSheltered(world, fromHull(placeOf(world, 'the-long-patience'), vec(0, 400, 300)))).toBe(false);
  });

  it('take the shields of raiders too', () => {
    const world = at(OPEN);
    const raider = world.raiders[0]!;
    expect(raider.defences.shield).toBeGreaterThan(0);
    run(world, 6);
    expect(raider.defences.shield).toBe(0);
  });

  it('come with directions to somewhere safe', () => {
    for (const system of [0, 1, 2]) {
      const world = at(OPEN, system);
      const shelter = nearestShelter(world)!;
      expect(isSheltered(world, shelter.point)).toBe(true);
      expect(distance(shelter.point, OPEN)).toBeGreaterThan(0);
      // Warp gets there in time from almost anywhere worth being.
      expect(length(sub(shelter.point, OPEN)) / S.warpSpeed).toBeLessThan(STORM_NOTICE - 10);
    }
  });
});
