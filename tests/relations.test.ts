import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { damageTarget } from '../src/sim/combat';
import { PEACE_PAID, RUMOUR_PRICE, canDeliverTo, deliverErrand, dropErrand, errandNow, offersAt, takeErrand } from '../src/sim/errands';
import { isAgainst, isOutlaw, standingWith, wrong } from '../src/sim/factions';
import { distance } from '../src/sim/math';
import { createPilot, parseProgress, progressOf } from '../src/sim/pilot';
import { PEACE, areFriends, areRivals, changeRelation, relationBetween } from '../src/sim/relations';
import { STARTER_SHIP } from '../src/sim/ship';
import { type SystemDef, networkProblems } from '../src/sim/system';
import { bringVisitors, homesIn } from '../src/sim/visitors';
import { type World, type WorldEvent, createWorld } from '../src/sim/world';

const systems = loadSystems();
const everybody = new Map(systems.flatMap((s) => s.factions).map((f) => [f.id, f]));
const who = (id: string) => everybody.get(id)!;

/** The same numbers every time, spread evenly enough. */
const dice = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const worldOf = (id: string, pilot = createPilot()): World => {
  const world = createWorld(systems.find((s) => s.id === id)!, STARTER_SHIP, pilot);
  world.network = systems;
  return world;
};

describe('themes and homes', () => {
  it('has a system for every theme', () => {
    expect(new Set(systems.map((s) => s.theme).filter(Boolean))).toEqual(new Set(['ice', 'fire', 'cloud', 'forest', 'buddhist', 'maya', 'roman']));
  });

  it('gives every faction one home', () => {
    expect(networkProblems(systems)).toEqual([]);
    const homes = homesIn(systems);
    for (const id of everybody.keys()) expect(homes.has(id), id).toBe(true);
  });

  it('only mentions factions that exist', () => {
    for (const { id, abroad } of everybody.values()) for (const { faction } of abroad) expect(everybody.has(faction), `${id} mentions ${faction}`).toBe(true);
  });
});

describe('how factions get on', () => {
  it('starts as the system files say', () => {
    const world = worldOf('fairweather');
    expect(areRivals(world, who('aeronauts'), who('squall'))).toBe(true);
    expect(areFriends(world, who('sky-watchers'), who('ballplayers'))).toBe(true);
    expect(relationBetween(world, who('growers'), who('aeronauts'))).toBe(40);
  });

  it('sets honest people against outlaws they have never met', () => {
    const world = worldOf('fairweather');
    expect(areRivals(world, who('aeronauts'), who('looters'))).toBe(true);
    expect(areRivals(world, who('aeronauts'), who('stewards'))).toBe(false);
  });

  it('has the friends of somebody the pilot hurts take it badly, and their enemies enjoy it', () => {
    const world = worldOf('long-count');
    const [watchers, players, looters] = ['sky-watchers', 'ballplayers', 'looters'].map(who) as [ReturnType<typeof who>, ReturnType<typeof who>, ReturnType<typeof who>];
    const before = [players, looters].map((f) => standingWith(world, f));
    wrong(world, watchers, -20, []);
    expect(standingWith(world, players)).toBeLessThan(before[0]!);
    expect(standingWith(world, looters)).toBeGreaterThan(before[1]!);
  });

  it('is saved, and lasts from one system to the next', () => {
    const world = worldOf('the-quarrel');
    changeRelation(world, who('house-amaranth'), who('house-verdigris'), 80, []);
    const now = relationBetween(world, who('house-amaranth'), who('house-verdigris'));
    const saved = parseProgress(JSON.parse(JSON.stringify(progressOf([world], world, null))))!;
    expect(relationBetween(worldOf('first-light', saved.pilot), who('house-verdigris'), who('house-amaranth'))).toBe(now);
  });

  it('tells the pilot when two factions change their minds', () => {
    const events: WorldEvent[] = [];
    changeRelation(worldOf('the-quarrel'), who('house-amaranth'), who('house-verdigris'), 60, events);
    expect(events).toMatchObject([{ type: 'relation', better: true }]);
  });
});

describe('carrying word between factions', () => {
  const ready = (standing: number): World => {
    const pilot = createPilot();
    pilot.credits = 2000;
    pilot.met = ['aeronauts', 'foundry-union'];
    pilot.standing.aeronauts = standing;
    return worldOf('fairweather', pilot);
  };

  it('offers peace only through somebody they trust', () => {
    expect(takeErrand(ready(0), 'the-mooring', 'peace', 'foundry-union')).toBe(false);
    expect(takeErrand(ready(50), 'the-mooring', 'peace', 'foundry-union')).toBe(true);
  });

  it('only offers factions the pilot has met, and never at a station nobody owns', () => {
    expect(offersAt(ready(50), 'the-mooring').map((o) => o.door.faction.id)).toEqual(['foundry-union']);
    expect(offersAt(ready(50), 'cloud-nine')).toEqual([]);
  });

  it('brings them closer once it is handed over, and pays', () => {
    const start = ready(50);
    takeErrand(start, 'the-mooring', 'peace', 'foundry-union');
    expect(canDeliverTo(start, 'the-mooring')).toBe(false);
    const there = worldOf('the-foundry', start.pilot);
    const [before, purse] = [relationBetween(there, who('aeronauts'), who('foundry-union')), there.pilot.credits];
    expect(errandNow(there)?.to.system.id).toBe('the-foundry');
    expect(canDeliverTo(there, 'the-tally-office')).toBe(true);
    expect(deliverErrand(there, 'the-tally-office', [])).toBe('peace');
    expect(relationBetween(there, who('aeronauts'), who('foundry-union'))).toBe(before + PEACE);
    expect(there.pilot.credits).toBe(purse + PEACE_PAID);
    expect(there.pilot.errand).toBeNull();
  });

  it.each([[0.9, 'believed'], [0.1, 'found-out']] as const)('has a rumour cost money, and with a roll of %s be %s', (roll, outcome) => {
    const start = ready(0);
    expect(takeErrand(start, 'the-mooring', 'rumour', 'foundry-union')).toBe(true);
    expect(start.pilot.credits).toBe(2000 - RUMOUR_PRICE);
    const there = worldOf('the-foundry', start.pilot);
    there.random = () => roll;
    const [relation, standing] = [relationBetween(there, who('aeronauts'), who('foundry-union')), standingWith(there, who('foundry-union'))];
    expect(deliverErrand(there, 'the-tally-office', [])).toBe(outcome);
    expect(relationBetween(there, who('aeronauts'), who('foundry-union')) < relation).toBe(outcome === 'believed');
    expect(standingWith(there, who('foundry-union')) < standing).toBe(outcome === 'found-out');
  });

  it('allows one errand at a time, which can be dropped', () => {
    const world = ready(50);
    takeErrand(world, 'the-mooring', 'peace', 'foundry-union');
    expect(takeErrand(world, 'the-mooring', 'rumour', 'foundry-union')).toBe(false);
    dropErrand(world);
    expect(takeErrand(world, 'the-mooring', 'rumour', 'foundry-union')).toBe(true);
  });
});

describe('visitors from other systems', () => {
  it.each(systems.map((s): [string, SystemDef] => [s.name, s]))('find a way about %s', (_, def) => {
    let ships = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const world = worldOf(def.id);
      bringVisitors(world, dice(seed * 7919));
      ships += world.raiders.filter((r) => r.groupId.startsWith('visitors-')).length;
      expect(world.guests.filter(isOutlaw).length).toBeLessThan(2);
      for (const guest of world.guests) {
        expect(def.factions.some((f) => f.id === guest.id)).toBe(false);
        expect(world.pilot.met).toContain(guest.id);
      }
    }
    expect(ships).toBeGreaterThan(12);
  });

  it('leave again when the next ones come', () => {
    const world = worldOf('first-light');
    const own = world.raiders.length;
    for (let seed = 1; seed < 6; seed++) bringVisitors(world, dice(seed * 104729));
    const groups = new Set(world.raiders.slice(own).map((r) => r.faction));
    expect(groups.size).toBe(world.guests.length);
  });

  it('do not start near the pilot if they mean harm, and a first visit has none who do', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const world = worldOf('first-light');
      bringVisitors(world, dice(seed * 31337));
      for (const r of world.raiders.filter((x) => x.groupId.startsWith('visitors-') && isAgainst(world, x))) {
        expect(distance(r.position, world.ship.position)).toBeGreaterThan(13_000);
      }
      const gentle = worldOf('first-light');
      bringVisitors(gentle, dice(seed * 31337), true);
      expect(gentle.guests.some(isOutlaw)).toBe(false);
    }
  });

  it('remember what the pilot does to them', () => {
    const world = worldOf('first-light');
    for (let seed = 1; world.guests.every(isOutlaw); seed++) bringVisitors(world, dice(seed * 6101));
    const guest = world.guests.find((g) => !isOutlaw(g))!;
    const ship = world.raiders.find((r) => r.faction === guest.id)!;
    const before = standingWith(world, guest);
    damageTarget(world, ship, 10_000, []);
    expect(standingWith(world, guest)).toBeLessThan(before);
  });
});
