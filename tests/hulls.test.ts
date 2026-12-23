import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { undock } from '../src/sim/docking';
import { LANDMARKS, STATION_DESIGNS, STATION_HULLS, STATION_REACH, SHIP_ROOM, fromHull, isInHull, overlap, toHull } from '../src/sim/hulls';
import { distance, dot, length, lookRotation, normalize, rotate, scale, sub, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S, forwardOf } from '../src/sim/ship';
import { type Place, type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] =>
  stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();

/** In front of a station, on the line through its middle, moving in at `speed`. */
const approach = (id: string, system: number, speed: number, aside = 0): { world: World; station: Place } => {
  const world = createWorld(loadSystems()[system]!, S);
  world.raiders = [];
  const station = world.places.find((p) => p.id === id)!;
  const { ship } = world;
  ship.position = ship.previousPosition = fromHull(station, vec(aside, 0, station.radius + 200));
  const inwards = rotate(station.orientation, vec(0, 0, -1));
  ship.orientation = lookRotation(inwards);
  ship.velocity = scale(inwards, speed);
  ship.engineCut = true;
  return { world, station };
};
const placeIn = (world: World, station: Place) => toHull(station, world.ship.position);

describe('stations you can fly into', () => {
  it.each(STATION_DESIGNS.filter((d) => STATION_HULLS[d]))('the %s fits inside the distance ships are braked from', (design) => {
    const hull = STATION_HULLS[design]!;
    for (const { at, half } of hull.blocks) {
      const corner = vec(Math.abs(at.x) + half.x, Math.abs(at.y) + half.y, Math.abs(at.z) + half.z);
      expect(length(corner)).toBeLessThanOrEqual(STATION_REACH[design]);
    }
    for (const { at, radius } of hull.balls) expect(length(at) + radius).toBeLessThanOrEqual(STATION_REACH[design]);
    if (hull.berth) expect(overlap({ position: vec(), orientation: lookRotation(vec(0, 0, 1)), hull }, hull.berth, SHIP_ROOM * 2)).toBeNull();
  });

  it.each(STATION_DESIGNS.filter((d) => STATION_HULLS[d]?.berth))('the way out of the %s is straight ahead', (design) => {
    const solid = { position: vec(), orientation: lookRotation(vec(0, 0, 1)), hull: STATION_HULLS[design]! };
    const berth = solid.hull.berth!;
    for (let z = berth.z; z < STATION_REACH[design]; z += 5) expect(overlap(solid, vec(berth.x, berth.y, z), SHIP_ROOM * 1.5)).toBeNull();
  });

  it('a hangar lets a ship in at the front and stops it at the back wall', () => {
    const { world, station } = approach('haven-freight', 0, 200);
    let deepest = Infinity;
    for (let i = 0; i < 20 * 60; i++) {
      step(world);
      deepest = Math.min(deepest, placeIn(world, station).z);
      expect(isInHull({ ...station, hull: station.hull! }, world.ship.position)).toBe(false);
    }
    expect(deepest).toBeLessThan(-150);
    expect(deepest).toBeGreaterThan(-215);
  });

  it('a hangar has solid walls from outside, even at full coasting speed', () => {
    const { world, station } = approach('haven-freight', 0, 0);
    const side = rotate(station.orientation, vec(1, 0, 0));
    world.ship.position = fromHull(station, vec(3000, 0, 0));
    world.ship.velocity = scale(side, -4500);
    for (let i = 0; i < 20 * 60; i++) {
      step(world);
      expect(Math.abs(placeIn(world, station).x)).toBeGreaterThan(158);
    }
  });

  it.each(LANDMARKS)('the %s is solid from every side, even at full coasting speed', (design) => {
    const def = loadSystems()[0]!;
    const world = createWorld({ ...def, stations: def.stations.map((s) => (s.id === 'concord-station' ? { ...s, design } : s)) }, S);
    world.raiders = [];
    const station = world.places.find((p) => p.id === 'concord-station')!;
    for (const [x, y, z] of [[1, 0, 0], [-1, 0.2, 0.1], [0.1, 0, 1], [0.3, 0.4, -1], [0, 1, 0], [0.2, -1, 0.2]] as const) {
      const way = normalize(vec(x, y, z));
      world.ship.position = world.ship.previousPosition = fromHull(station, scale(way, 2500));
      world.ship.velocity = scale(rotate(station.orientation, way), -4500);
      world.ship.engineCut = true;
      for (let i = 0; i < 6 * 60; i++) {
        step(world);
        expect(overlap({ position: station.position, orientation: station.orientation, hull: station.hull! }, world.ship.position, 0)).toBeNull();
      }
    }
  });

  it('a gantry can be flown straight through', () => {
    const { world, station } = approach('pilgrims-rest', loadSystems().findIndex((s) => s.id === 'lotus-rise'), 250);
    run(world, 6);
    expect(placeIn(world, station).z).toBeLessThan(-400);
  });

  it('docking brings the ship into the bay, and leaving points it out', () => {
    const { world, station } = approach('haven-freight', 0, 0);
    expect(step(world, { dock: true })).toContainEqual({ type: 'docked', place: station });
    expect(distance(placeIn(world, station), station.hull!.berth!)).toBeLessThan(0.01);
    undock(world);
    expect(dot(forwardOf(world.ship), rotate(station.orientation, vec(0, 0, 1)))).toBeCloseTo(1);
    world.ship.engineCut = false;
    run(world, 12, { throttleChange: 1 });
    expect(length(sub(world.ship.position, station.position))).toBeGreaterThan(station.radius);
  });

  it('the autopilot stops in front of the way in', () => {
    const { world, station } = approach('haven-freight', 0, 0);
    world.ship.position = fromHull(station, vec(500, 200, -4000));
    world.ship.engineCut = false;
    step(world, { autopilot: station.id });
    const events = run(world, 60);
    expect(events.some((e) => e.type === 'autopilot' && e.status === 'arrived')).toBe(true);
    const at = placeIn(world, station);
    expect(at.z).toBeGreaterThan(station.radius);
    expect(world.haven).toBe(station);
  });
});
