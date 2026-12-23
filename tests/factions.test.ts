import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { damageTarget, enemies } from '../src/sim/combat';
import { changeStanding, factionOf, fineFor, levelWith, payFine, standingWith } from '../src/sim/factions';
import { buyGoods, buyPrice, gearPrice, sellPrice } from '../src/sim/market';
import { type Vec3, add, distance, vec } from '../src/sim/math';
import { createPilot, parseProgress, progressOf } from '../src/sim/pilot';
import type { Raider } from '../src/sim/raiders';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { SystemFileError, parseSystem } from '../src/sim/system';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const [HOME] = loadSystems();
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();
const league = (world: World) => factionOf(world, 'concord-league')!;
const crew = (world: World) => factionOf(world, 'shoal-crew')!;
const drillers = (world: World) => factionOf(world, 'deep-drillers')!;
const group = (world: World, id: string): Raider[] => world.raiders.filter((r) => r.groupId === id);

/** Out in the open, with only the groups named. */
const meeting = (...ids: string[]): World => {
  const world = createWorld(HOME!, S, createPilot());
  world.raiders = world.raiders.filter((r) => ids.includes(r.groupId));
  world.freighters = [];
  return world;
};
/** Puts ships round a point and keeps their patrol there. */
const gather = (raiders: Raider[], at: Vec3): void => raiders.forEach((r, i) => {
  r.route = null;
  r.home = at;
  r.position = r.previousPosition = add(at, vec(i * 60, 0, 0));
});
const OPEN = vec(0, 60_000, 0);
const flyTo = (world: World, at: Vec3): void => {
  world.ship.position = world.ship.previousPosition = at;
  world.ship.velocity = vec();
};
const at = (world: World, station: string): World => {
  const place = world.places.find((p) => p.id === station)!;
  flyTo(world, add(place.position, vec(0, 0, place.radius + 400)));
  return world;
};

describe('patrols', () => {
  it('leave a pilot in peace, and cannot be locked on to', () => {
    const world = meeting('league-patrol');
    gather(world.raiders, OPEN);
    flyTo(world, add(OPEN, vec(0, 0, 900)));
    const events = run(world, 10);
    expect(events.some((e) => e.type === 'under-attack' || e.type === 'shot')).toBe(false);
    expect(enemies(world)).not.toContain(world.raiders[0]);
    expect(step(world, { nextLock: true }) && world.lock).toBeNull();
  });

  it('go round their route', () => {
    const world = meeting('league-patrol');
    const start = world.raiders[0]!.position;
    run(world, 60);
    expect(distance(world.raiders[0]!.position, start)).toBeGreaterThan(5000);
    expect(distance(world.raiders[0]!.position, world.raiders[0]!.home)).toBeLessThan(1500);
  });

  it('forgive a stray shot, but not a second helping', () => {
    const world = meeting('league-patrol');
    const events: WorldEvent[] = [];
    const [one, two] = world.raiders;
    damageTarget(world, one!, 10, events);
    expect(one!.mode).toBe('patrol');
    expect(standingWith(world, league(world))).toBe(5);
    damageTarget(world, one!, 20, events);
    expect([one!.angry, two!.angry]).toEqual([true, true]);
    expect(events.some((e) => e.type === 'provoked')).toBe(true);
    expect(standingWith(world, league(world))).toBeLessThan(0);
    expect(enemies(world)).toContain(two);
  });

  it('fight the crews they are at odds with', () => {
    const world = meeting('league-patrol', 'shoal-runners');
    gather(group(world, 'league-patrol'), OPEN);
    gather(group(world, 'shoal-runners'), add(OPEN, vec(0, 0, 2500)));
    // Close enough to watch, too far to be noticed.
    flyTo(world, add(OPEN, vec(0, 7500, 0)));
    const before = world.pilot.credits;
    const events = run(world, 90);
    expect(events.some((e) => e.type === 'raider-destroyed' && e.bounty === null)).toBe(true);
    expect(world.pilot.credits).toBe(before);
    expect(events.some((e) => e.type === 'hit' && e.onPlayer)).toBe(false);
  });

  it('come to the aid of a friend', () => {
    const helped = (standing: number): boolean => {
      const world = meeting('league-patrol', 'lone-raider');
      world.pilot.standing['concord-league'] = standing;
      gather(group(world, 'league-patrol'), OPEN);
      gather(group(world, 'lone-raider'), add(OPEN, vec(0, 0, 2500)));
      flyTo(world, add(OPEN, vec(0, 0, 1500)));
      let helping = false;
      for (let t = 0; t < 600; t++) {
        step(world);
        helping ||= group(world, 'league-patrol').some((r) => r.foe !== null);
      }
      return helping;
    };
    expect(helped(40)).toBe(true);
    expect(helped(5)).toBe(false);
  });
});

describe('standing', () => {
  it('falls with whoever you shoot down, and rises with their rivals', () => {
    const world = meeting('shoal-runners');
    const events: WorldEvent[] = [];
    damageTarget(world, world.raiders[0]!, 500, events);
    expect(standingWith(world, crew(world))).toBeLessThan(-60);
    expect(standingWith(world, league(world))).toBeGreaterThan(5);
    expect(standingWith(world, drillers(world))).toBeGreaterThan(0);
    expect(events.some((e) => e.type === 'raider-destroyed' && e.bounty! > 0)).toBe(true);
  });

  it('pays nothing for shooting down honest folk', () => {
    const world = meeting('league-patrol');
    const before = world.pilot.credits;
    damageTarget(world, world.raiders[0]!, 500, []);
    expect(world.pilot.credits).toBe(before);
  });

  it('grows with trade, up to a point', () => {
    const world = createWorld(HOME!, S, createPilot());
    world.pilot.credits = 1e6;
    for (let i = 0; i < 60; i++) {
      world.hold = {};
      buyGoods(world, 'concord-station', world.def.stations.find((s) => s.id === 'concord-station')!.sells![0]!, 30);
    }
    expect(levelWith(world, league(world))).toBe('friendly');
    expect(standingWith(world, league(world))).toBeLessThanOrEqual(45);
  });

  it('makes for better prices, but never a way to print money', () => {
    const world = createWorld(HOME!, S, createPilot());
    const good = world.def.stations.find((s) => s.id === 'concord-station')!.sells![0]!;
    const [buy, sell, cloak] = [buyPrice(world, 'concord-station', good), sellPrice(world, 'concord-station', good), gearPrice(world, 'cloak')];
    world.pilot.standing['concord-league'] = 80;
    world.docked = world.places.find((p) => p.id === 'concord-station')!;
    expect(buyPrice(world, 'concord-station', good)).toBeLessThanOrEqual(buy);
    expect(sellPrice(world, 'concord-station', good)).toBeGreaterThanOrEqual(sell);
    expect(gearPrice(world, 'cloak')).toBeLessThan(cloak);
    expect(sellPrice(world, 'concord-station', good)).toBeLessThan(buyPrice(world, 'concord-station', good));
  });

  it('is kept with everything else, and older saves still open', () => {
    const world = createWorld(HOME!, S, createPilot());
    changeStanding(world, league(world), 30, []);
    const saved = JSON.parse(JSON.stringify(progressOf([world], world, null)));
    expect(parseProgress(saved)!.pilot.standing).toEqual({ 'concord-league': 35 });
    delete saved.pilot.standing;
    expect(parseProgress(saved)!.pilot.standing).toEqual({});
  });
});

describe('a hostile station', () => {
  const unwelcome = (credits: number): World => {
    const world = at(createWorld(HOME!, S, createPilot()), 'concord-station');
    world.raiders = [];
    world.pilot.standing['concord-league'] = -70;
    world.pilot.credits = credits;
    step(world);
    return world;
  };

  it('asks for a fine, and lets you in when you accept it', () => {
    const world = unwelcome(5000);
    const fine = fineFor(world, league(world));
    expect(step(world, { dock: true }).find((e) => e.type === 'unwelcome')).toMatchObject({ fine });
    expect(world.docked).toBeNull();
    step(world, { dock: true });
    expect(world.docked?.id).toBe('concord-station');
    expect(world.pilot.credits).toBe(5000 - fine);
    expect(levelWith(world, league(world))).toBe('wary');
  });

  it('stays shut to someone who cannot pay, and does not patch them up', () => {
    const world = unwelcome(10);
    world.defences.hull = 20;
    step(world, { dock: true });
    step(world, { dock: true });
    expect(world.docked).toBeNull();
    run(world, 3);
    expect(world.defences.hull).toBe(20);
  });

  it('still keeps raiders away, so nobody is trapped', () => {
    const world = unwelcome(10);
    expect(world.haven?.id).toBe('concord-station');
  });
});

describe('outlaws', () => {
  it('can be bought off, for more', () => {
    const world = meeting('shoal-runners');
    world.pilot.credits = 10_000;
    gather(world.raiders, OPEN);
    flyTo(world, add(OPEN, vec(0, 0, 1500)));
    run(world, 1);
    expect(world.raiders[0]!.mode).toBe('attack');
    expect(fineFor(world, crew(world))).toBeGreaterThan(2000);
    expect(payFine(world, crew(world))).toBe(true);
    run(world, 1);
    expect(world.raiders.every((r) => r.mode === 'patrol')).toBe(true);
  });
});

describe('faction files', () => {
  const broken = (change: (def: typeof HOME & object) => void): string => {
    const def = structuredClone(HOME!);
    change(def);
    try {
      parseSystem(def);
      return '';
    } catch (error) {
      return (error as SystemFileError).problems.join('\n');
    }
  };

  it('are checked', () => {
    expect(broken((d) => { d.stations[0]!.faction = 'nobody'; })).toMatch(/no faction called nobody/);
    expect(broken((d) => { d.factions[0]!.rivals = ['nobody']; })).toMatch(/cannot be a rival of nobody/);
    expect(broken((d) => { d.raiders.find((r) => r.route)!.faction = 'shoal-crew'; })).toMatch(/can have a route/);
    expect(broken((d) => { d.raiders.find((r) => r.route)!.route![1] = d.star.position; })).toMatch(/route passes too close/);
  });
});
