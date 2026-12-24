import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { reshape, shapeProblem, showroom } from '../src/sim/market';
import { PRIZE_SHAPES, SHAPE_COLOURS, SHIP_SHAPES, SHIP_SHAPE_IDS, statsFor } from '../src/sim/parts';
import { createUniverse } from '../src/sim/travel';

const systems = loadSystems();
const world = () => createUniverse(systems, 'first-light', null, [], () => 0.5).current;

describe('the showroom', () => {
  it('sells a ship once, and gives the old one back for nothing', () => {
    const w = world();
    w.pilot.credits = 7000;
    expect(shapeProblem(w, 'rocket')).toBeNull();
    expect(reshape(w, 'rocket')).toBe(true);
    expect(w.pilot.credits).toBe(1000);
    expect(w.pilot.loadout.shape).toBe('rocket');
    expect(w.pilot.loadout.colours).toEqual(SHAPE_COLOURS.rocket);
    expect(reshape(w, 'standard')).toBe(true);
    expect(reshape(w, 'rocket')).toBe(true);
    expect(w.pilot.credits).toBe(1000);
  });

  it('does not sell what the pilot can’t pay for, or what has to be won', () => {
    const w = world();
    w.pilot.credits = 100;
    expect(reshape(w, 'manta')).toBe(false);
    w.pilot.credits = 1_000_000;
    expect(shapeProblem(w, 'hawk')).toBe('Not for sale');
    expect(reshape(w, 'hawk')).toBe(false);
    expect(w.pilot.credits).toBe(1_000_000);
    expect(w.pilot.loadout.shape).toBe('standard');
  });

  it('keeps quiet about a secret ship until it has been won', () => {
    const w = world();
    expect(showroom(w).map((s) => s.id)).not.toContain('sweetheart');
    expect(reshape(w, 'sweetheart')).toBe(false);
    w.pilot.shapes.push('sweetheart');
    expect(showroom(w).map((s) => s.id)).toContain('sweetheart');
  });

  it('changes nothing but the looks', () => {
    const w = world();
    w.pilot.credits = 1_000_000;
    const before = statsFor(w.pilot.loadout);
    reshape(w, 'saucer');
    expect(statsFor(w.pilot.loadout)).toEqual(before);
    expect(w.stats).toEqual(before);
  });

  it('has a way to get every ship, and a prize ship in a story for each that is not sold', () => {
    const given = new Set<string | undefined>(systems.flatMap((s) => s.stories.flatMap((t) => t.steps.map((step) => step.reward?.shape))));
    for (const id of SHIP_SHAPE_IDS.filter((id) => id !== 'standard')) {
      const { price }: { name: string; price?: number } = SHIP_SHAPES[id];
      expect(price !== undefined || given.has(id), id).toBe(true);
      expect(price === undefined, id).toBe((PRIZE_SHAPES as readonly string[]).includes(id));
    }
  });

  it('gives the ship to somebody who finished the story before there was one', () => {
    const w = world();
    const tale = w.tales.find((t) => t.def.steps.some((s) => s.reward?.shape === 'ladybird'))!;
    w.pilot.stories[tale.key] = { step: 'end', count: 0, done: true };
    expect(reshape(w, 'ladybird')).toBe(true);
  });
});
