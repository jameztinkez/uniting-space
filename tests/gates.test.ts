import { describe, expect, it } from 'vitest';
import { HOME_SYSTEM, loadSystems } from '../src/data/systems';
import { galaxyChart } from '../src/sim/galaxy';
import { isSealed } from '../src/sim/gates';
import { fromHull, overlap } from '../src/sim/hulls';
import { add, distance, scale, sub, vec } from '../src/sim/math';
import { parseProgress, progressOf } from '../src/sim/pilot';
import { NO_CONTROLS } from '../src/sim/ship';
import { networkProblems } from '../src/sim/system';
import { type Universe, createUniverse, exitOf, jump, neighbours, setCourse } from '../src/sim/travel';
import { type World, type WorldEvent, stepWorld } from '../src/sim/world';

const start = (saved: ReturnType<typeof parseProgress> = null): Universe => createUniverse(loadSystems(), HOME_SYSTEM, saved);
const run = (world: World, seconds: number, controls = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60)).flat();
const gateOf = (world: World) => world.places.find((p) => p.kind === 'wormhole' && p.hull)!;
const phases = (events: WorldEvent[]): string[] => events.flatMap((e) => (e.type === 'gate' ? [e.phase] : []));
/** Drifting in front of the gate, this far out. */
const waitAt = (world: World, range: number): void => {
  world.raiders = [];
  world.ship.engineCut = true;
  world.ship.velocity = vec();
  world.ship.position = world.ship.previousPosition = fromHull(gateOf(world), vec(0, 0, range));
};
const KEY = { id: 'masons-key', name: "The Mason's Key" };

describe('ancient gates', () => {
  it('stay shut without the key, and say so once each visit', () => {
    const universe = start();
    const { current } = universe;
    const gate = gateOf(current);
    waitAt(current, 1500);
    expect(phases(run(current, 2))).toEqual(['sealed']);
    waitAt(current, 0);
    expect(run(current, 2).some((e) => e.type === 'wormhole')).toBe(false);
    expect(isSealed(gate)).toBe(true);
    expect(exitOf(universe, gate)).toBeNull();
    waitAt(current, 9000);
    run(current, 0.1);
    waitAt(current, 1500);
    expect(phases(run(current, 1))).toEqual(['sealed']);
  });

  it('do not open for a course set on the galaxy map either', () => {
    const universe = start();
    jump(universe, exitOf(universe, universe.current.places.find((p) => p.id === 'quiet-door')!)!);
    jump(universe, exitOf(universe, universe.current.places.find((p) => p.id === 'lantern-door')!)!);
    setCourse(universe, 'lantern-reach');
    expect(universe.bound).toBe('lantern-reach');
    expect(exitOf(universe, gateOf(universe.current))).toBeNull();
  });

  it('open for the key, and lead there and back', () => {
    const universe = start();
    const { current } = universe;
    current.pilot.keys.push(KEY);
    expect(galaxyChart(universe).systems.map((s) => s.def.id)).not.toContain('the-hush');
    waitAt(current, 1500);
    expect(phases(run(current, 7))).toEqual(['opening', 'open']);
    expect(neighbours(universe).map((s) => s.id)).toContain('the-hush');
    waitAt(current, 0);
    const events = run(current, 0.1);
    const entered = events.find((e) => e.type === 'wormhole');
    const away = jump(universe, exitOf(universe, (entered as { place: ReturnType<typeof gateOf> }).place)!);
    expect(away.def.id).toBe('the-hush');
    // Out along the axis of the far gate, clear of its stone.
    const far = gateOf(away);
    expect(isSealed(far)).toBe(false);
    expect(distance(away.ship.position, fromHull(far, vec(0, 0, 620)))).toBeLessThan(1);
    expect(exitOf(universe, far)?.system.id).toBe('first-light');
  });

  it('stay open for good', () => {
    const universe = start();
    universe.current.pilot.keys.push(KEY);
    waitAt(universe.current, 1500);
    run(universe.current, 7);
    const saved = parseProgress(JSON.parse(JSON.stringify(progressOf([universe.current], universe.current, null))))!;
    const again = start(saved);
    expect(again.current.pilot.keys).toEqual([KEY]);
    expect(isSealed(gateOf(again.current))).toBe(false);
    expect(phases(run(again.current, 1))).toEqual([]);
  });

  it('let ships through the middle but not through the stone', () => {
    const gate = gateOf(start().current);
    const solid = { ...gate, hull: gate.hull! };
    const [from, to] = [vec(60, -80, 1500), vec(0, 0, 0)];
    for (let i = 0; i <= 200; i++) expect(overlap(solid, fromHull(gate, add(from, scale(sub(to, from), i / 200))), 25)).toBeNull();
    expect(overlap(solid, fromHull(gate, vec(335, 0, 0)))).not.toBeNull();
  });

  it('can be reached by a key found aboard a wreck in another system', () => {
    const systems = loadSystems();
    const holder = systems.find((s) => s.derelicts.some((d) => d.key?.id === KEY.id))!;
    expect(holder.id).not.toBe(HOME_SYSTEM);
    const universe = createUniverse(systems, holder.id);
    const { current } = universe;
    const crate = current.crates.find((c) => c.contents.kind === 'key')!;
    current.raiders = [];
    current.ship.engineCut = true;
    current.ship.position = add(crate.position, vec(0, 30, 0));
    const events = run(current, 2, { useBeam: true });
    expect(events.some((e) => e.type === 'salvaged' && e.contents.kind === 'key')).toBe(true);
    expect(current.pilot.keys).toEqual([KEY]);
  });

  it('are refused by the game if nobody has the key', () => {
    const systems = loadSystems().map((s) => structuredClone(s));
    for (const s of systems) for (const d of s.derelicts) delete d.key;
    expect(networkProblems(systems)).toEqual(['first-light, masons-gate: no derelict or ruin anywhere has the key masons-key']);
  });
});
