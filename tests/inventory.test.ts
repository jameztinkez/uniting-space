import { describe, expect, it } from 'vitest';
import { HOME_SYSTEM, loadSystems } from '../src/data/systems';
import { dock, undock } from '../src/sim/docking';
import { GOOD_IDS } from '../src/sim/goods';
import { sellGoods, sellPrice } from '../src/sim/market';
import { fromHull } from '../src/sim/hulls';
import { distance } from '../src/sim/math';
import { parseProgress, progressOf } from '../src/sim/pilot';
import { buyersOf, notePrices } from '../src/sim/prices';
import { type Controls, NO_CONTROLS } from '../src/sim/ship';
import { canLand } from '../src/sim/surface';
import { type Universe, ascend, createUniverse, descend, exitOf, jump, surfaceBelow } from '../src/sim/travel';
import { type Trip, leadsOn, nextLeg, startTrip, tripProblem } from '../src/sim/trips';
import { type World, stepWorld } from '../src/sim/world';

const systems = loadSystems();
const start = (id = HOME_SYSTEM): Universe => {
  const universe = createUniverse(systems, id, null, [], () => 0.99);
  for (const { id: system } of systems) universe.known = new Set([...universe.known, system]);
  return universe;
};
/** Docks at a station without the flight there. */
const visit = (world: World, id: string): void => {
  world.haven = world.places.find((p) => p.id === id)!;
  world.haven.charted = true;
  world.docked = world.haven;
  notePrices(world);
  world.docked = null;
};

describe('prices seen', () => {
  it('are written down on docking, and again on leaving after a trade', () => {
    const { current: world } = start();
    const station = world.places.find((p) => p.kind === 'station')!;
    world.ship.position = station.hull?.berth ? fromHull(station, station.hull.berth) : { ...station.position, x: station.position.x + station.radius + 200 };
    world.haven = station;
    expect(buyersOf(world, 'iron')).toEqual([]);
    dock(world, []);
    expect(world.docked).toBe(station);
    const before = buyersOf(world, 'iron')[0]!;
    expect(before).toMatchObject({ station: station.id, system: HOME_SYSTEM, planet: null, price: sellPrice(world, station.id, 'iron') });
    world.hold = { iron: 30 };
    sellGoods(world, station.id, 'iron', 30);
    undock(world);
    expect(buyersOf(world, 'iron')[0]!.price).toBeLessThan(before.price);
  });

  it('come best first, with how long ago they were seen, and survive a save', () => {
    const { current: world } = start();
    for (const p of world.places.filter((q) => q.kind === 'station')) {
      visit(world, p.id);
      world.pilot.clock += 100;
    }
    for (const good of GOOD_IDS) {
      const prices = buyersOf(world, good).map((b) => b.price);
      expect(prices.length).toBeGreaterThan(2);
      expect(prices).toEqual([...prices].sort((a, b) => b - a));
    }
    expect(Math.max(...buyersOf(world, 'iron').map((b) => b.age))).toBeGreaterThanOrEqual(300);
    const saved = parseProgress(JSON.parse(JSON.stringify(progressOf([world], world, null))));
    expect(saved?.pilot.prices).toEqual(world.pilot.prices);
  });
});

/** Flies a trip the way the game does, with nobody shooting. Returns the systems and planets passed through, or null if it never got there. */
const flown = (universe: Universe, trip: Trip, minutes = 12): string[] | null => {
  expect(startTrip(universe, trip)).toBe(true);
  const seen: string[] = [];
  let fresh = true;
  for (let step = 0; step < minutes * 3600; step++) {
    const world = universe.current;
    world.raiders = [];
    world.prowl = null;
    world.duel = null;
    world.defences = { shield: 100, hull: 100, sinceHit: 99 };
    const controls: Controls = { ...NO_CONTROLS };
    if (fresh) {
      fresh = false;
      seen.push(world.def.id);
      const leg = nextLeg(universe);
      if (!leg) return null;
      if (leg === 'up') controls.toggleWarp = true;
      else Object.assign(controls, { autopilot: leg.id, flyInto: leadsOn(universe, leg) });
    }
    for (const event of stepWorld(world, controls, 1 / 60)) {
      if (event.type === 'autopilot' && event.status === 'arrived') return event.place.id === trip.station ? seen : null;
      if (event.type === 'autopilot' && event.status !== 'engaged') return null;
      const exit = event.type === 'wormhole' ? exitOf(universe, event.place) : null;
      const below = event.type === 'atmosphere' ? surfaceBelow(universe, event.place) : null;
      if (exit) jump(universe, exit);
      else if (below) descend(universe, below);
      else if (event.type === 'skyward') ascend(universe);
      else continue;
      fresh = true;
      break;
    }
  }
  return null;
};

describe('trips', () => {
  const inSpace = systems.map((s) => ({ system: s, station: s.stations[0]! }));
  it.each(inSpace.filter(({ system }) => system.id !== HOME_SYSTEM).map(({ system, station }) => [system.id, station.id] as const))('lead through a wormhole to %s', (system, station) => {
    const universe = start();
    const name = systems.find((s) => s.id === system)!.stations.find((s) => s.id === station)!.name;
    // The pilot has been there before.
    const there = start(system);
    for (const p of there.current.places) p.charted = true;
    universe.progress = progressOf([there.current], there.current, null);
    expect(flown(universe, { system, planet: null, station, name })).toEqual([HOME_SYSTEM, system]);
  }, 30_000);

  it('lead down to a station on a planet, and from there up and away to another system', () => {
    const grounds = systems.flatMap((s) => s.planets.filter(canLand).map((p) => ({ s, p })));
    const { s, p } = grounds.find((g) => g.s.id === HOME_SYSTEM)!;
    const universe = start();
    const below = surfaceBelow(universe, universe.current.places.find((q) => q.id === p.id)!)!;
    const port = below.stations[0]!;
    for (const q of universe.current.places) q.charted = true;
    descend(universe, below);
    for (const q of universe.current.places) q.charted = true;
    ascend(universe);
    expect(flown(universe, { system: s.id, planet: p.id, station: port.id, name: port.name })).toEqual([s.id, below.id]);
    const far = systems.find((q) => q.id === 'the-orchard')!;
    const there = start(far.id);
    for (const q of there.current.places) q.charted = true;
    universe.progress = progressOf([there.current], there.current, null);
    expect(flown(universe, { system: far.id, planet: null, station: far.stations[0]!.id, name: '' })).toEqual([below.id, s.id, far.id]);
  }, 30_000);

  it('are refused to a system the pilot is banished from', () => {
    const universe = start();
    const trip = { system: 'the-orchard', planet: null, station: 'x', name: 'X' };
    universe.current.pilot.banished['the-orchard'] = 60;
    expect(tripProblem(universe, trip)).toMatch(/banished/);
    expect(startTrip(universe, trip)).toBe(false);
    expect(universe.trip).toBeNull();
  });

  it('leave an ordinary autopilot flight to stop outside a wormhole', () => {
    const { current: world } = start();
    const door = world.places.find((p) => p.kind === 'wormhole' && !p.hidden)!;
    world.raiders = [];
    world.prowl = null;
    stepWorld(world, { ...NO_CONTROLS, autopilot: door.id }, 1 / 60);
    let events = [] as ReturnType<typeof stepWorld>;
    for (let i = 0; i < 3600 * 4 && !events.some((e) => e.type === 'autopilot'); i++) events = stepWorld(world, NO_CONTROLS, 1 / 60);
    expect(events.find((e) => e.type === 'autopilot')).toMatchObject({ status: 'arrived' });
    expect(distance(door.position, world.ship.position)).toBeGreaterThan(door.radius);
  });
});
