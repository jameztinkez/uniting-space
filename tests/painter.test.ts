import { describe, expect, it } from 'vitest';
import { HOME_SYSTEM, loadSystems } from '../src/data/systems';
import { type Job, Painter } from '../src/render/painter';
import type { SystemPainting } from '../src/render/painting';
import type { SystemDef } from '../src/sim/system';
import { createUniverse, likelyNext } from '../src/sim/travel';
import { distance } from '../src/sim/math';

/** A painter whose work finishes only when told to. */
const bench = () => {
  const started: string[] = [];
  const stopped: string[] = [];
  const finish = new Map<string, () => void>();
  const painter = new Painter((def): Job => {
    started.push(def.id);
    const done = new Promise<SystemPainting>((resolve) => finish.set(def.id, () => resolve({} as SystemPainting)));
    return { done, stop: () => void stopped.push(def.id) };
  });
  return { painter, started, stopped, finish: async (id: string) => { finish.get(id)!(); await Promise.resolve(); await Promise.resolve(); } };
};
const systems = (...ids: string[]): SystemDef[] => ids.map((id) => ({ id }) as SystemDef);

describe('painting the systems nearby', () => {
  it('works on one at a time, likeliest first', async () => {
    const { painter, started, finish } = bench();
    painter.expect(systems('a', 'b', 'c'));
    expect(started).toEqual(['a']);
    await finish('a');
    expect(started).toEqual(['a', 'b']);
    await finish('b');
    await finish('c');
    painter.expect(systems('c', 'a'));
    expect(started).toEqual(['a', 'b', 'c']);
  });

  it('gives up on somewhere the pilot is no longer likely to go', () => {
    const { painter, started, stopped } = bench();
    painter.expect(systems('a', 'b'));
    painter.expect(systems('b', 'a'));
    expect(stopped).toEqual([]);
    painter.expect(systems('c', 'b'));
    expect(stopped).toEqual(['a']);
    expect(started).toEqual(['a', 'c']);
  });

  it('drops everything for the system the pilot is on the way to', async () => {
    const { painter, started, stopped, finish } = bench();
    painter.expect(systems('a', 'b'));
    const [b] = systems('b');
    const waiting = painter.prepare(b!);
    expect(stopped).toEqual(['a']);
    expect(started).toEqual(['a', 'b']);
    expect(painter.prepare(b!)).toBe(waiting);
    await finish('b');
    expect(await waiting).toBeDefined();
    expect(started).toEqual(['a', 'b', 'a']);
  });

  it('holds only a few, and forgets the ones used longest ago', async () => {
    const { painter, started, finish } = bench();
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) {
      painter.expect(systems(id));
      await finish(id);
    }
    painter.expect(systems('f', 'b'));
    expect(started).toHaveLength(6);
    painter.expect(systems('a'));
    expect(started).toHaveLength(7);
  });
});

describe('where the pilot is likeliest to go next', () => {
  const universe = createUniverse([...loadSystems().values()], 'vrindavan');
  const doors = universe.current.places.filter((p) => p.kind === 'wormhole' && p.leadsTo);

  it('is through the nearest few wormholes, however many there are', () => {
    expect(doors.length).toBeGreaterThan(20);
    const near = [...doors].sort((a, b) => distance(a.position, universe.current.ship.position) - distance(b.position, universe.current.ship.position));
    expect(likelyNext(universe, null, 3).map((s) => s.id)).toEqual(near.slice(0, 3).map((p) => p.leadsTo!.system));
  });

  it('is through the wormhole they picked first of all', () => {
    const far = doors.find((p) => p.leadsTo!.system === HOME_SYSTEM)!;
    const last = [...doors].sort((a, b) => distance(b.position, universe.current.ship.position) - distance(a.position, universe.current.ship.position))[0]!;
    for (const door of [far, last]) expect(likelyNext(universe, door.id, 3)[0]!.id).toBe(door.leadsTo!.system);
  });
});
