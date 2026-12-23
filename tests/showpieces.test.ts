import { describe, expect, it } from 'vitest';
import { distance, length } from '../src/sim/math';
import { HULK_STEP, ROCK_VARIANTS } from '../src/sim/world';
import { load, systems } from './routes';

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
