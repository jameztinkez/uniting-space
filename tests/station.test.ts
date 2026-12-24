import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { damageTarget } from '../src/sim/combat';
import { undock } from '../src/sim/docking';
import { GOOD_IDS } from '../src/sim/goods';
import {
  BOUNTY, buyGoods, buyMine, buyPrice, fitPart, gearProblem, partProblem, sellGoods, sellPrice, sellsHere, toggleGear, wantsHere,
} from '../src/sim/market';
import { add, vec } from '../src/sim/math';
import {
  GEAR, GEAR_IDS, PARTS, PART_IDS, SLOTS, partsFor, powerSupply, powerUse, starterLoadout, statsFor,
} from '../src/sim/parts';
import { parseProgress, progressOf } from '../src/sim/pilot';
import { type Controls, NO_CONTROLS, STARTER_SHIP } from '../src/sim/ship';
import { createUniverse } from '../src/sim/travel';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] =>
  stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);

const docked = (station = 'concord-station'): World => {
  const world = createWorld(loadSystems()[0]!, statsFor(starterLoadout()));
  const place = world.places.find((p) => p.id === station)!;
  world.ship.position = add(place.position, vec(place.radius + 400, 0, 0));
  const events = step(world, { dock: true });
  expect(events).toContainEqual({ type: 'docked', place });
  return world;
};

describe('docking', () => {
  it('repairs and rearms the ship, and holds everything still until it leaves', () => {
    const world = createWorld(loadSystems()[0]!, statsFor(starterLoadout()));
    const place = world.places.find((p) => p.id === 'concord-station')!;
    world.ship.position = add(place.position, vec(place.radius + 400, 0, 0));
    world.defences.hull = 5;
    world.arms.torpedoes = 0;
    step(world, { dock: true });
    expect(world.docked).toBe(place);
    expect(world.defences.hull).toBe(STARTER_SHIP.hull);
    expect(world.arms.torpedoes).toBe(STARTER_SHIP.torpedo.capacity);
    const { time } = world;
    expect(step(world, { throttleChange: 1 })).toEqual([]);
    expect(world.time).toBe(time);
    undock(world);
    step(world);
    expect(world.time).toBeGreaterThan(time);
  });

  it('is refused away from a station or at speed', () => {
    const world = createWorld(loadSystems()[0]!, statsFor(starterLoadout()));
    world.ship.position = vec(0, 40_000, 0);
    expect(step(world, { dock: true })).toContainEqual({ type: 'dock-refused', reason: 'range' });
    const place = world.places.find((p) => p.kind === 'station')!;
    world.ship.position = add(place.position, vec(0, place.radius + 500, 0));
    world.ship.engineCut = true;
    world.ship.velocity = vec(900, 0, 0);
    expect(step(world, { dock: true })).toContainEqual({ type: 'dock-refused', reason: 'speed' });
    expect(world.docked).toBeNull();
  });
});

describe('trading', () => {
  it('earns money between stations, but never by buying and selling at one', () => {
    for (const def of loadSystems()) {
      const world = createWorld(def, STARTER_SHIP);
      for (const { id } of def.stations) {
        for (const good of GOOD_IDS) expect(sellPrice(world, id, good), `${id} ${good}`).toBeLessThan(buyPrice(world, id, good));
      }
      const routes = def.stations.flatMap((a) => def.stations.flatMap((b) =>
        sellsHere(world, a.id).map((good) => sellPrice(world, b.id, good) - buyPrice(world, a.id, good))));
      expect(Math.max(...routes), def.id).toBeGreaterThan(5);
    }
  });

  it('moves prices as you trade, and they recover', () => {
    const world = docked();
    world.pilot.credits = 10_000;
    const before = buyPrice(world, 'concord-station', 'food');
    expect(buyGoods(world, 'concord-station', 'food', 25)).toBe(25);
    expect(world.hold.food).toBe(25);
    expect(buyPrice(world, 'concord-station', 'food')).toBeGreaterThan(before);
    world.time += 6000;
    expect(buyPrice(world, 'concord-station', 'food')).toBe(before);
    const paid = 10_000 - world.pilot.credits;
    sellGoods(world, 'concord-station', 'food', 25);
    expect(world.pilot.credits).toBeLessThan(10_000);
    expect(paid).toBeGreaterThan(0);
    expect(world.hold.food).toBeUndefined();
  });

  it('still rewards a full large hold, more than a small one', () => {
    const profit = (units: number): number => {
      const world = docked('tarn-refinery');
      world.stats = { ...world.stats, holdSize: units };
      world.pilot.credits = 1e6;
      buyGoods(world, 'tarn-refinery', 'helium', units);
      sellGoods(world, 'concord-station', 'helium', units);
      return world.pilot.credits - 1e6;
    };
    expect(profit(30)).toBeGreaterThan(200);
    expect(profit(110)).toBeGreaterThan(profit(60));
    expect(profit(60)).toBeGreaterThan(profit(30));
  });

  it('stops at an empty purse, a full hold and goods not on sale', () => {
    const world = docked();
    world.pilot.credits = 50;
    expect(buyGoods(world, 'concord-station', 'medicine', 5)).toBeLessThanOrEqual(1);
    expect(world.pilot.credits).toBeGreaterThanOrEqual(0);
    world.pilot.credits = 1e6;
    buyGoods(world, 'concord-station', 'food', 999);
    expect(Object.values(world.hold).reduce((a, b) => a + b, 0)).toBe(30);
    expect(buyGoods(world, 'concord-station', 'relics', 1)).toBe(0);
    expect(sellGoods(world, 'concord-station', 'relics', 1)).toBe(0);
  });

  it('only lists goods a station cannot both make and want', () => {
    for (const def of loadSystems()) {
      const world = createWorld(def, STARTER_SHIP);
      for (const { id } of def.stations) expect(sellsHere(world, id).filter((g) => wantsHere(world, id).includes(g))).toEqual([]);
    }
  });
});

describe('ship parts', () => {
  it('start as the starter ship', () => {
    expect(statsFor(starterLoadout())).toEqual(STARTER_SHIP);
    for (const slot of SLOTS) expect(PARTS[partsFor(slot)[0]!].price).toBe(0);
  });

  it('are worth choosing: bigger holds are slower, engines faster, and nothing breaks the ship', () => {
    const top = (id: (typeof PART_IDS)[number]): number =>
      statsFor({ ...starterLoadout(), parts: { ...starterLoadout().parts, [PARTS[id].slot]: id } }).maxSpeed;
    expect(top('hold-110')).toBeLessThan(top('hold-60'));
    expect(top('hold-60')).toBeLessThan(top('hold-30'));
    expect(top('engine-colossus')).toBeGreaterThan(top('engine-kestrel'));
    expect(top('wings-swept')).toBeGreaterThan(top('wings-broad'));
    expect(statsFor({ ...starterLoadout(), gear: ['turret'] }).maxSpeed).toBeLessThan(STARTER_SHIP.maxSpeed);
    expect(STARTER_SHIP.maxSpeed).toBe(500);
  });

  it('are paid for once, and can be swapped back for nothing', () => {
    const world = docked();
    expect(partProblem(world, 'engine-kestrel')).toBe('Not enough credits');
    expect(fitPart(world, 'engine-kestrel')).toBe(false);
    world.pilot.credits = 4000;
    expect(fitPart(world, 'engine-kestrel')).toBe(true);
    expect(world.pilot.credits).toBe(400);
    expect(world.stats.maxSpeed).toBeGreaterThan(500);
    expect(fitPart(world, 'engine-wren')).toBe(true);
    expect(fitPart(world, 'engine-kestrel')).toBe(true);
    expect(world.pilot.credits).toBe(400);
  });

  it('need enough power from the engine, and room for the cargo aboard', () => {
    const world = docked();
    world.pilot.credits = 1e6;
    expect(gearProblem(world, 'cloak')).toContain('power');
    fitPart(world, 'engine-colossus');
    expect(toggleGear(world, 'cloak')).toBe(true);
    expect(partProblem(world, 'engine-wren')).toContain('power');
    toggleGear(world, 'cloak');
    expect(partProblem(world, 'engine-wren')).toBeNull();
    fitPart(world, 'hold-60');
    world.hold = { iron: 50 };
    expect(partProblem(world, 'hold-30')).toBe('Your cargo would not fit');
  });

  it('cannot all be powered at once, so there is a choice to make', () => {
    const best = { ...starterLoadout(), gear: [...GEAR_IDS] };
    best.parts.engine = 'engine-colossus';
    expect(powerUse(best)).toBeGreaterThan(powerSupply(best));
    for (const id of GEAR_IDS) expect(GEAR[id].power).toBeLessThanOrEqual(PARTS['engine-colossus'].power);
  });

  it('keep mines to what fits', () => {
    const world = docked();
    world.pilot.credits = 1000;
    let bought = 0;
    while (buyMine(world)) bought++;
    expect(bought).toBe(4);
    expect(world.pilot.credits).toBe(1000 - 240);
  });
});

describe('saved progress', () => {
  const universe = () => createUniverse(loadSystems(), 'first-light');

  it('comes back as it was', () => {
    const before = universe();
    const world = before.current;
    world.pilot.credits = 50_000;
    fitPart(world, 'engine-colossus');
    toggleGear(world, 'cloak');
    world.pilot.loadout.colours.wings = '#ff0000';
    world.hold = { relics: 2 };
    world.arms.mines = 5;
    world.places[1]!.charted = true;
    const saved = parseProgress(JSON.parse(JSON.stringify(progressOf(before.worlds.values(), world, null))));
    const after = createUniverse(loadSystems(), 'first-light', saved).current;
    // Who is passing through differs every time, and so does who the pilot has met.
    expect(after.pilot).toEqual({ ...world.pilot, met: expect.arrayContaining(['concord-league']) });
    expect(after.stats).toEqual(world.stats);
    expect(after.hold).toEqual({ relics: 2 });
    expect(after.arms.mines).toBe(5);
    expect(after.places.filter((p) => p.charted).map((p) => p.id)).toEqual([world.places[1]!.id]);
  });

  it('keeps the charts of systems not visited since', () => {
    const { current, worlds } = universe();
    const old = progressOf(worlds.values(), current, null);
    old.found['lantern-reach'] = { charted: ['dun'], detected: [], named: [] };
    expect(progressOf(worlds.values(), current, old).found['lantern-reach']!.charted).toEqual(['dun']);
  });

  const saved = () => {
    const { current, worlds } = universe();
    return JSON.parse(JSON.stringify(progressOf(worlds.values(), current, null)));
  };

  it('is ignored when damaged', () => {
    expect(parseProgress(saved())).not.toBeNull();
    expect(parseProgress({})).toBeNull();
    expect(parseProgress({ ...saved(), hold: { unobtainium: 3 } })).toBeNull();
    expect(parseProgress({ ...saved(), torpedoes: -1 })).toBeNull();
  });

  it('keeps what you own but takes off what no longer fits', () => {
    const old = saved();
    old.pilot.credits = 777;
    old.pilot.gear = [...GEAR_IDS];
    old.pilot.loadout.gear = [...GEAR_IDS];
    const { pilot } = parseProgress(old)!;
    expect(pilot.credits).toBe(777);
    expect(pilot.gear).toEqual([...GEAR_IDS]);
    expect(pilot.loadout.gear).toEqual(['emp']);
    expect(powerUse(pilot.loadout)).toBeLessThanOrEqual(powerSupply(pilot.loadout));
  });

  it('never fits a part you do not own, or in the wrong place', () => {
    const old = saved();
    old.pilot.loadout.parts.engine = 'engine-colossus';
    old.pilot.loadout.parts.wings = 'hold-110';
    old.pilot.loadout.gear = ['cloak'];
    expect(parseProgress(old)!.pilot.loadout).toEqual(starterLoadout());
  });
});

it('pays a bounty for each raider destroyed', () => {
  const world = createWorld(loadSystems()[0]!, STARTER_SHIP);
  const { credits } = world.pilot;
  damageTarget(world, world.raiders[0]!, 1, []);
  expect(world.pilot.credits).toBe(credits);
  damageTarget(world, world.raiders[0]!, 1000, []);
  expect(world.pilot.credits).toBe(credits + BOUNTY);
});
