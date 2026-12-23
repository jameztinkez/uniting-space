import { describe, expect, it } from 'vitest';
import { carveOf, mouthsOf } from '../src/sim/carved';
import { add, distance, length, normalize, scale, vec } from '../src/sim/math';
import { cube, cubeHalf } from '../src/sim/shapes';
import { HULK_STEP, ROCK_VARIANTS } from '../src/sim/world';
import { load, placeOf, step, systems } from './routes';

const named = (id: string) => systems.find((s) => s.id === id)!;

describe('a field of dead warships', () => {
  it('is made of whole ships, bow to stern, that stay in the field and out of each other', () => {
    const def = named('armistice');
    const world = load(def);
    for (const field of def.fields) {
      const pieces = world.rocks.get(field.id)!;
      expect(pieces.length % ROCK_VARIANTS).toBe(0);
      const ships = Array.from({ length: pieces.length / ROCK_VARIANTS }, (_, i) => pieces.slice(i * ROCK_VARIANTS, (i + 1) * ROCK_VARIANTS));
      for (const ship of ships) {
        expect(ship.map((p) => p.variant)).toEqual([0, 1, 2, 3]);
        for (const p of ship) expect(length(p.position)).toBeLessThan(field.radius * 1.15);
        expect(distance(ship[0]!.position, ship[1]!.position)).toBeCloseTo(ship[0]!.radius * HULK_STEP, 3);
        expect(distance(ship[1]!.position, ship[2]!.position)).toBeLessThan(ship[0]!.radius * 4);
      }
    }
  });
});

describe('a broken planet', () => {
  const def = named('the-pieces');
  const carve = carveOf(def.planets.find((p) => p.id === 'hearth')!)!;

  it('has pieces to hit, gaps to fly through and a core in the middle', () => {
    expect(carve.free(vec())).toBeLessThan(0);
    const mouths = mouthsOf(carve);
    expect(mouths.length).toBeGreaterThan(5);
    for (const { path, bore } of carve.tunnels) for (const p of path) expect(carve.free(p)).toBeGreaterThan(bore * 0.7);
    // Most of it is still there.
    const spots = Array.from({ length: 500 }, (_, i) => {
      const y = 1 - (i + 0.5) / 250;
      const ring = Math.sqrt(1 - y * y);
      return scale(vec(Math.cos(i * 2.4) * ring, y, Math.sin(i * 2.4) * ring), carve.reach * 0.7);
    });
    const solid = spots.filter((p) => carve.free(p) < 0).length / spots.length;
    expect(solid).toBeGreaterThan(0.5);
    expect(solid).toBeLessThan(0.9);
  });

  it('burns only close to the core', () => {
    const hearth = placeOf(load(def), 'hearth');
    const way = normalize(carve.tunnels.find((t) => t.path.length === 2)!.path[0]!);
    const heatAt = (far: number) => {
      const w = load(def);
      w.ship.position = add(hearth.position, scale(way, far));
      const before = w.defences.shield + w.defences.hull;
      for (let i = 0; i < 60; i++) { w.ship.position = add(hearth.position, scale(way, far)); w.ship.velocity = vec(); step(w); }
      return before - (w.defences.shield + w.defences.hull);
    };
    expect(heatAt(9000)).toBeLessThanOrEqual(0);
    expect(heatAt(2600 + 25)).toBeGreaterThan(0);
  });
});

describe('a cube planet', () => {
  it('is flat on the sides, and reaches furthest at the corners', () => {
    const carve = cube(6000);
    const half = cubeHalf(6000);
    expect(Math.abs(carve.free(vec(half, 0, 0)))).toBeLessThan(1);
    expect(carve.free(vec(half, half * 0.8, 0))).toBeCloseTo(carve.free(vec(half, 0, 0)), 3);
    expect(carve.free(scale(normalize(vec(1, 1, 1)), 6001))).toBeGreaterThan(0);
    expect(carve.free(scale(normalize(vec(1, 1, 1)), 5700))).toBeLessThan(60);
  });
});
