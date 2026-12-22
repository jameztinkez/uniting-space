import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { CITY, CITY_HULL, TOWERS } from '../src/sim/city';
import { STATION_REACH, blockAhead, fromHull, isInHull, overlap, toHull } from '../src/sim/hulls';
import { buyPrice, buyGoods } from '../src/sim/market';
import { length, lookRotation, rotate, scale, sub, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { type Place, type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const DEF = loadSystems()[0]!;
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);

/** At a point of the city as its hull sees it, going `speed` along `way`. */
const visit = (at = vec(0, 0, CITY_HULL.ring!.radius * 2), way = vec(0, 0, -1), speed = 0): { world: World; city: Place } => {
  const world = createWorld(DEF, S);
  world.raiders = [];
  const city = world.places.find((p) => p.id === 'unison')!;
  const { ship } = world;
  ship.position = ship.previousPosition = fromHull(city, at);
  const heading = rotate(city.orientation, way);
  ship.orientation = lookRotation(heading);
  ship.velocity = scale(heading, speed);
  ship.engineCut = true;
  return { world, city };
};

describe('cities', () => {
  it('leave the avenue clear from end to end, and the ways in', () => {
    const end = CITY.length + 200;
    for (const x of [-130, 0, 130]) for (const y of [-130, 0, 130]) expect(blockAhead(CITY_HULL, vec(x, y, end), vec(x, y, -end), 12)).toBeNull();
    expect(TOWERS.length).toBeGreaterThan(150);
    expect(CITY_HULL.ring!.radius + CITY_HULL.ring!.tube).toBeLessThan(STATION_REACH.city);
  });

  it('can be flown through without losing speed', () => {
    const { world, city } = visit(vec(0, 0, 3200), vec(0, 0, -1), 900);
    let slowest = Infinity;
    for (let i = 0; i < 7 * 60; i++) {
      step(world);
      slowest = Math.min(slowest, length(world.ship.velocity));
      expect(isInHull({ ...city, hull: city.hull! }, world.ship.position)).toBe(false);
    }
    expect(slowest).toBeGreaterThan(700);
    expect(toHull(city, world.ship.position).z).toBeLessThan(-1500);
  });

  it('stop a ship that flies at a deck, however fast', () => {
    for (const speed of [300, 1000, 4500]) {
      const { world, city } = visit(vec(6000, 40, 700), vec(-1, 0, 0), speed);
      for (let i = 0; i < 25 * 60; i++) {
        step(world);
        expect(overlap({ ...city, hull: city.hull! }, world.ship.position, 5)).toBeNull();
      }
      expect(toHull(city, world.ship.position).x).toBeGreaterThan(CITY.deck);
    }
  });

  it('only dock ships that have flown in to the harbour', () => {
    const { world, city } = visit(vec(0, 0, 2900));
    expect(step(world, { dock: true })).toContainEqual({ type: 'dock-refused', reason: 'outside' });
    world.ship.position = fromHull(city, vec(0, 0, 500));
    expect(step(world, { dock: true })).toContainEqual({ type: 'docked', place: city });
    expect(length(sub(world.ship.position, city.position))).toBeLessThan(1);
  });

  it('have markets that one ship barely moves', () => {
    const rise = (id: string): number => {
      const { world } = visit();
      world.pilot.credits = 1e6;
      const before = buyPrice(world, id, 'medicine');
      buyGoods(world, id, 'medicine', 30);
      return buyPrice(world, id, 'medicine') / before;
    };
    expect(rise('unison')).toBeLessThan(rise('concord-station'));
  });
});
