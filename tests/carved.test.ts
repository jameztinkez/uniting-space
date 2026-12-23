import { describe, expect, it } from 'vitest';
import { cellFor, meshOf } from '../src/render/nets';
import { type CarvedPlace, isCarved, isOpenBetween, isWalled, mouthsOf, tunnelled } from '../src/sim/carved';
import { add, distance, length, lookRotation, normalize, scale, vec } from '../src/sim/math';
import { findLayoutProblems } from '../src/sim/system';
import { STARTER_SHIP } from '../src/sim/ship';
import { type World, type WorldEvent, createWorld } from '../src/sim/world';
import { load, placeOf, statuses, step, systems, travel } from './routes';

const tangle = systems.find((s) => s.id === 'the-tangle')!;
const ball = (world: World): CarvedPlace => world.places.find((p): p is CarvedPlace => isCarved(p))!;

describe('a ball of tunnels', () => {
  const carve = tunnelled(5000, [{ path: [vec(0, 0, -5100), vec(), vec(0, 0, 5100)], bore: 500 }]);

  it('is solid except in its tunnels', () => {
    expect(carve.free(vec(0, 0, 0))).toBeCloseTo(500);
    expect(carve.free(vec(480, 0, 1000))).toBeCloseTo(20);
    expect(carve.free(vec(2000, 0, 0))).toBeLessThan(0);
    expect(carve.free(vec(6000, 0, 0))).toBeCloseTo(1000);
    expect(mouthsOf(carve)).toHaveLength(2);
  });

  it('is drawn where the walls are, facing the empty side', () => {
    const { positions, normals, indices } = meshOf(carve, cellFor(carve));
    expect(positions.length / 3).toBeLessThan(120_000);
    let [facing, off] = [0, 0];
    for (let i = 0; i < positions.length; i += 3) {
      const at = vec(positions[i]!, positions[i + 1]!, positions[i + 2]!);
      off = Math.max(off, Math.abs(carve.free(at)));
      if (carve.free(add(at, scale(vec(normals[i]!, normals[i + 1]!, normals[i + 2]!), 30))) > 0) facing++;
    }
    expect(off).toBeLessThan(45);
    expect(facing / (positions.length / 3)).toBeGreaterThan(0.97);
    // Every edge is shared by two triangles, so there are no holes in it.
    const edges = new Map<string, number>();
    for (let i = 0; i < indices.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
      const [p, q] = [indices[i + a]!, indices[i + b]!];
      const key = p < q ? `${p}-${q}` : `${q}-${p}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
    expect([...edges.values()].filter((n) => n === 1)).toHaveLength(0);
  });
});

describe('The Tangle', () => {
  it('is flown from the far side to the middle and out again without touching a wall', () => {
    const world = load(tangle);
    const { position, radius } = ball(world);
    world.ship.position = add(position, scale(normalize(vec(1, 0.4, 0.8)), radius + 9000));
    const before = { ...world.defences };
    expect(travel(world, 'the-spool')).toBeGreaterThan(30);
    travel(world, 'moths-nest');
    travel(world, 'loose-end');
    expect(world.defences.hull).toBe(before.hull);
    expect(world.defences.shield).toBeCloseTo(before.shield);
  });

  it('is taken slowly', () => {
    const world = load(tangle);
    world.ship.position = placeOf(world, 'the-spool').position;
    world.ship.position = add(world.ship.position, vec(600, 0, 0));
    step(world, { autopilot: 'loose-end' });
    for (let i = 0; i < 60 * 12; i++) step(world);
    expect(length(world.ship.velocity)).toBeLessThan(300);
    expect(length(world.ship.velocity)).toBeGreaterThan(30);
  });

  it('burns whoever touches the plasma, and throws them back', () => {
    const world = load(tangle);
    const { position, radius } = ball(world);
    const out = normalize(vec(0, 1, 0.1));
    world.ship.position = add(position, scale(out, radius + 300));
    world.ship.orientation = lookRotation(scale(out, -1));
    let [hurt, least] = [0, Infinity];
    for (let i = 0; i < 60 * 10; i++) {
      hurt += step(world, { throttleChange: 1 }).filter((e) => e.type === 'scorched').length;
      least = Math.min(least, world.defences.shield);
    }
    expect(hurt).toBeGreaterThan(1);
    expect(distance(world.ship.position, position)).toBeGreaterThan(radius);
    expect(least).toBeLessThan(world.stats.shield - 10);
  });

  it('hides ships from each other, and gives the pilot the controls when somebody attacks', () => {
    const world = load(tangle);
    const [spool, nest] = [placeOf(world, 'the-spool').position, placeOf(world, 'moths-nest').position];
    expect(isWalled(world, spool, nest)).toBe(true);
    expect(isOpenBetween(ball(world), spool, add(spool, vec(500, 0, 0)), 30)).toBe(true);
    world.ship.position = add(spool, vec(600, 0, 0));
    world.haven = null;
    step(world, { autopilot: 'loose-end' });
    for (let i = 0; i < 60 * 25; i++) step(world);
    expect(world.autopilot).not.toBeNull();
    const moth = createWorld(tangle, STARTER_SHIP).raiders.find((r) => r.groupId === 'corner-moths')!;
    moth.home = moth.position = moth.previousPosition = add(world.ship.position, vec(0, 0, 150));
    world.raiders = [moth];
    const events: WorldEvent[] = [];
    for (let i = 0; i < 120 && world.autopilot; i++) events.push(...step(world));
    expect(statuses(events)).toContain('stopped');
  });

  it('must have a way in to everything inside it', () => {
    const def = structuredClone(tangle);
    def.warrens[0]!.tunnels = def.warrens[0]!.tunnels.filter((t) => t.bore > 1000);
    expect(findLayoutProblems(def).some((p) => p.includes('no way in'))).toBe(true);
    const buried = structuredClone(tangle);
    const [x, y, z] = buried.warrens[0]!.position;
    buried.stations[1]!.position = [x + 3000, y + 6500, z + 3000];
    expect(findLayoutProblems(buried).length).toBeGreaterThan(0);
  });
});
