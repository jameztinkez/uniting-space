import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { knownRaces } from '../src/sim/galaxy';
import { createPilot, parseProgress, progressOf } from '../src/sim/pilot';
import { RACES } from '../src/sim/race/events';
import { type Universe, createUniverse } from '../src/sim/travel';
import { laterOf } from '../src/ui/steering';

const SYSTEMS = loadSystems();
const names = (universe: Universe, id: string): string[] => knownRaces(universe, universe.systems.get(id)!).map((r) => r.id);

describe('races on the map', () => {
  it('appear once their planet is found, or somebody points it out', () => {
    const found = createUniverse(SYSTEMS, 'first-light');
    const ochre = found.current.places.find((p) => p.id === 'ochre')!;
    expect(names(found, 'first-light')).toEqual([]);
    ochre.charted = true;
    expect(names(found, 'first-light')).toEqual(['stop-thief']);
    const told = createUniverse(SYSTEMS, 'first-light');
    told.current.places.find((p) => p.id === 'ochre')!.named = true;
    expect(names(told, 'first-light')).toEqual(['stop-thief']);
  });

  it('appear once flown, stay in a saved game, and are only in their own system', () => {
    const universe = createUniverse(SYSTEMS, 'first-light');
    universe.current.pilot.races['the-tea-round'] = { place: 2, time: 100, lap: 48 };
    expect(names(universe, 'fairweather')).toEqual(['the-tea-round']);
    expect(names(universe, 'the-quarrel')).toEqual([]);
    const narrows = createUniverse(SYSTEMS, 'the-narrows');
    narrows.current.places.find((p) => p.id === 'grandstand')!.charted = true;
    const saved = parseProgress(JSON.parse(JSON.stringify(progressOf(narrows.worlds.values(), narrows.current, null, null))));
    // Two on one planet, seen from another system.
    expect(names(createUniverse(SYSTEMS, 'first-light', saved), 'the-narrows')).toEqual(['grandstand-cup', 'grandstand-scramble']);
  });

  it('can all be found', () => {
    for (const def of SYSTEMS) {
      const universe = createUniverse(SYSTEMS, def.id);
      for (const p of universe.current.places) p.charted = true;
      expect(names(universe, def.id)).toEqual(RACES.filter((r) => r.surface.startsWith(`${def.id}/`)).map((r) => r.id));
    }
    expect(createPilot().races).toEqual({});
  });
});

describe('steering a race with two keys down', () => {
  it('goes the way that was pressed last', () => {
    const way = (...held: string[]): number => laterOf(new Set(held), 'ArrowRight', 'ArrowLeft');
    expect(way()).toBe(0);
    expect(way('ArrowLeft')).toBe(-1);
    expect(way('ArrowRight', 'ShiftRight', 'ArrowLeft')).toBe(-1);
    expect(way('ArrowLeft', 'ArrowRight', 'ShiftRight')).toBe(1);
  });
});
