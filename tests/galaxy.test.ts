import { describe, expect, it } from 'vitest';
import { HOME_SYSTEM, loadSystems } from '../src/data/systems';
import { chartedIn, galaxyChart, galaxyLayout, isDiscovered } from '../src/sim/galaxy';
import { parseProgress, progressOf } from '../src/sim/pilot';
import { type SystemDef, networkProblems, parseSystem } from '../src/sim/system';
import { type Universe, createUniverse, exitOf, jump, neighbours, setCourse } from '../src/sim/travel';
import { createWorld } from '../src/sim/world';
import { STARTER_SHIP } from '../src/sim/ship';

/** The two real systems and a third, joined in a line: first-light, lantern-reach, far-shore. */
const network = (): SystemDef[] => {
  const [first, lantern] = loadSystems().map((s) => structuredClone(s)) as [any, any];
  first.wormholes = first.wormholes.filter((w: any) => w.leadsTo?.system === 'lantern-reach');
  lantern.wormholes = lantern.wormholes.filter((w: any) => w.leadsTo?.system === 'first-light');
  lantern.stories = [];
  // People point at doors that are not there any more.
  first.conversations = [];
  lantern.conversations = [];
  const far = structuredClone(first);
  Object.assign(far, { id: 'far-shore', name: 'Far Shore' });
  far.wormholes[0].leadsTo = { system: 'lantern-reach', wormhole: 'drowned-door' };
  delete far.wormholes[1].leadsTo;
  lantern.wormholes[1].leadsTo = { system: 'far-shore', wormhole: 'quiet-door' };
  delete first.wormholes[1].leadsTo;
  return [first, lantern, far].map(parseSystem);
};
const start = (): Universe => createUniverse(network(), HOME_SYSTEM);
const door = (universe: Universe, id: string) => universe.current.places.find((p) => p.id === id)!;
const through = (universe: Universe, id: string): string => jump(universe, exitOf(universe, door(universe, id))!).def.id;
/** Out to the far end and back home, the slow way. */
const explore = (): Universe => {
  const universe = start();
  expect(through(universe, 'quiet-door')).toBe('lantern-reach');
  expect(through(universe, 'drowned-door')).toBe('far-shore');
  expect(through(universe, 'quiet-door')).toBe('lantern-reach');
  expect(through(universe, 'lantern-door')).toBe('first-light');
  return universe;
};

describe('choosing a system on the galaxy map', () => {
  it('uses a network that fits together', () => {
    expect(networkProblems(network())).toEqual([]);
  });

  it('only works for systems already discovered', () => {
    const universe = start();
    expect(isDiscovered(universe, 'first-light')).toBe(true);
    expect(isDiscovered(universe, 'far-shore')).toBe(false);
    setCourse(universe, 'far-shore');
    expect(universe.bound).toBeNull();
    setCourse(universe, 'nowhere');
    expect(universe.bound).toBeNull();
    expect(exitOf(universe, door(universe, 'quiet-door'))?.system.id).toBe('lantern-reach');
  });

  it('makes every wormhole lead there, even one that is normally closed', () => {
    const universe = explore();
    expect(exitOf(universe, door(universe, 'short-way'))).toBeNull();
    setCourse(universe, 'far-shore');
    for (const id of ['quiet-door', 'short-way']) expect(exitOf(universe, door(universe, id))?.system.id).toBe('far-shore');
    expect(through(universe, 'short-way')).toBe('far-shore');
  });

  it('is over on arrival, and wormholes go back to where they normally lead', () => {
    const universe = explore();
    setCourse(universe, 'far-shore');
    through(universe, 'quiet-door');
    expect(universe.bound).toBeNull();
    expect(exitOf(universe, door(universe, 'quiet-door'))?.system.id).toBe('lantern-reach');
  });

  it('can be cleared, and makes no sense for the system you are in', () => {
    const universe = explore();
    setCourse(universe, 'far-shore');
    setCourse(universe, null);
    expect(exitOf(universe, door(universe, 'quiet-door'))?.system.id).toBe('lantern-reach');
    setCourse(universe, 'first-light');
    expect(universe.bound).toBeNull();
  });

  it('brings you out of a wormhole you already know', () => {
    const universe = explore();
    // Only the second wormhole of the far system is on the charts.
    const far = universe.worlds.get('far-shore')!;
    for (const p of far.places) p.charted = p.detected = p.id === 'short-way';
    setCourse(universe, 'far-shore');
    expect(exitOf(universe, door(universe, 'quiet-door'))?.wormhole.id).toBe('short-way');
  });

  it('leaves everything but wormholes alone', () => {
    const universe = explore();
    setCourse(universe, 'far-shore');
    expect(universe.current.places.filter((p) => exitOf(universe, p)).map((p) => p.id)).toEqual(['quiet-door', 'short-way']);
  });

  it('gets both the chosen system and the usual one ready', () => {
    const universe = explore();
    setCourse(universe, 'far-shore');
    expect(neighbours(universe).map((s) => s.id).sort()).toEqual(['far-shore', 'lantern-reach']);
  });

  it('is still set after saving and coming back, and older saves still load', () => {
    const universe = explore();
    setCourse(universe, 'far-shore');
    const saved = JSON.parse(JSON.stringify(progressOf(universe.worlds.values(), universe.current, null, universe.bound)));
    expect(createUniverse(network(), HOME_SYSTEM, parseProgress(saved)).bound).toBe('far-shore');
    delete saved.bound;
    expect(createUniverse(network(), HOME_SYSTEM, parseProgress(saved)).bound).toBeNull();
    // The system may have been withdrawn since.
    expect(createUniverse(network().slice(0, 2), HOME_SYSTEM, parseProgress({ ...saved, bound: 'far-shore' })).bound).toBeNull();
  });
});

describe('the galaxy map', () => {
  const names = (universe: Universe) => galaxyChart(universe).systems.map((s) => `${s.def.id}${s.discovered ? '' : '?'}`);

  it('starts with only the home system, since its wormholes are hidden', () => {
    expect(names(start())).toEqual(['first-light']);
  });

  it('hints at systems beyond the wormholes you know, and links the ones you have been to', () => {
    const universe = start();
    door(universe, 'quiet-door').charted = true;
    expect(names(universe)).toEqual(['first-light', 'lantern-reach?']);
    expect(galaxyChart(universe).links).toEqual([
      { from: 'first-light', to: 'lantern-reach', door: { name: 'The Quiet Door', system: 'First Light' } },
    ]);
    expect(names(explore())).toContain('far-shore');
  });

  it('counts the same places as the instruments do', () => {
    const universe = start();
    for (const def of loadSystems()) {
      const fixed = createWorld(def, STARTER_SHIP).places.filter((p) => p.kind !== 'freighter' && p.kind !== 'train' && !p.image);
      expect(chartedIn(universe, def).total).toBe(fixed.length);
    }
  });

  it('spreads systems out, with linked ones closest, the same way every time', () => {
    const layout = galaxyLayout(network());
    const gap = (a: string, b: string): number => Math.hypot(layout.get(a)!.x - layout.get(b)!.x, layout.get(a)!.y - layout.get(b)!.y);
    expect(gap('first-light', 'lantern-reach')).toBeGreaterThan(0.6);
    expect(gap('lantern-reach', 'far-shore')).toBeGreaterThan(0.6);
    expect(gap('first-light', 'far-shore')).toBeGreaterThan(gap('first-light', 'lantern-reach'));
    expect(galaxyLayout(network())).toEqual(layout);
  });
});
