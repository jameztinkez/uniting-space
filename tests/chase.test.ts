import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { parseProgress, progressOf } from '../src/sim/pilot';
import { type Equipment, type Slots, type Stockpile, chooseSlot, emptySlots, useSlot, type EquipmentEvent, stepEquipment } from '../src/sim/race/equipment';
import { TOUGH, facing, isFoe, pack, packedFrom, unpack } from '../src/sim/race/chase';
import { RACES, type RaceDef } from '../src/sim/race/events';
import { type Race, type RaceEvent, createRace, drive, settle, stepRace } from '../src/sim/race/race';
import { buildTrack } from '../src/sim/race/track';
import { createUniverse } from '../src/sim/travel';

const STEP = 1 / 60;
const chases = RACES.filter((r) => r.chase);
const getaway = chases.find((r) => r.chase!.kind === 'getaway')!;
const pursuit = chases.find((r) => r.chase!.kind === 'pursuit')!;
const tracks = new Map(chases.map((r) => [r.id, buildTrack(r.track)]));
const start = (def: RaceDef, seed = 1, brought?: Slots): Race => {
  const race = createRace(def, seed, tracks.get(def.id)!, brought);
  race.clock = -0.001;
  return race;
};
const kit = (...kinds: Equipment[]): Slots => emptySlots().map((_, i) => (kinds[i] ? { kind: kinds[i]!, count: 3 } : null));

/** Flies well, and uses what it has. */
const fly = (race: Race): RaceEvent[] => {
  const events: RaceEvent[] = [];
  for (let t = 0; t < 200 && !race.chase!.over; t += STEP) events.push(...stepRace(race, { ...drive(race, race.player), use: chooseSlot(race, race.player) }, STEP));
  return events;
};
const idle = (race: Race, seconds: number): RaceEvent[] => {
  const events: RaceEvent[] = [];
  for (let t = 0; t < seconds && !race.chase!.over; t += STEP) events.push(...stepRace(race, { turn: 0, boost: false, brake: true }, STEP));
  return events;
};

describe('a chase', () => {
  it('starts with the pilot in front in a getaway, and behind in a pursuit', () => {
    const [a, b] = [start(getaway), start(pursuit)];
    expect(a.chase!.quarry).toBe(a.player);
    for (const e of a.entrants) if (e !== a.player) expect(e.racer.travelled).toBeLessThan(a.player.racer.travelled - 100);
    expect(b.chase!.quarry.name).toBe('Slippery Pete');
    for (const e of b.entrants) if (e !== b.player) expect(e.racer.travelled).toBeGreaterThan(b.player.racer.travelled);
  });

  it('is won by getting away', () => {
    const race = start(getaway, 14, kit('shield', 'missile', 'emp', 'mine'));
    const events = fly(race);
    expect(race.chase!.over).toBe('won');
    expect(race.player.laps).toHaveLength(getaway.laps);
    expect(events.filter((e) => e.type === 'finished' && e.entrant.isPlayer)).toHaveLength(1);
  });

  it('is lost by letting them get hold of you', () => {
    const race = start(getaway);
    const events = idle(race, 90);
    expect(events.some((e) => e.type === 'gripped')).toBe(true);
    expect(race.chase!.over).toBe('lost');
    expect(race.chase!.grip).toBe(1);
    expect(race.player.time).toBeGreaterThan(5);
    expect(events.filter((e) => e.type === 'finished' && e.entrant.isPlayer)).toHaveLength(1);
  });

  it('is won by staying close behind, and lost if they get to the end', () => {
    const near = start(pursuit);
    for (let t = 0; t < 20 && !near.chase!.over; t += STEP) {
      stepRace(near, drive(near, near.player), STEP);
      Object.assign(near.player.racer, { travelled: near.chase!.quarry.racer.travelled - 30, spun: 0, dead: 0 });
    }
    expect(near.chase!.over).toBe('won');
    const far = start(pursuit);
    idle(far, 200);
    expect(far.chase!.over).toBe('lost');
    expect(far.chase!.quarry.time).not.toBeNull();
  });

  it('lets go when they are left behind, and cannot hold a shield', () => {
    const race = start(getaway);
    race.clock = 5;
    race.chase!.grip = 0.5;
    const hunter = race.entrants[0]!;
    Object.assign(hunter.racer, { travelled: 170, along: 200 });
    Object.assign(race.player.racer, { travelled: 200, along: 200 });
    const steps = (n: number): void => void Array.from({ length: n }, () => stepRace(race, drive(race, race.player), STEP));
    steps(20);
    expect(race.chase!.grip).toBeGreaterThan(0.5);
    race.player.shield = 8;
    const held = race.chase!.grip;
    steps(20);
    expect(race.chase!.holding).toEqual([]);
    expect(race.chase!.grip).toBeLessThan(held);
  });

  it('has nobody on the same side hurt each other', () => {
    const race = start(getaway);
    const [a, b] = race.entrants as [Race['player'], Race['player']];
    expect(isFoe(race, a, b)).toBe(false);
    expect(isFoe(race, a, race.player)).toBe(true);
    a.slots = kit('emp');
    Object.assign(b.racer, { travelled: a.racer.travelled + 10 });
    Object.assign(race.player.racer, { travelled: a.racer.travelled + 40 });
    const events: EquipmentEvent[] = [];
    useSlot(race, a, 0, events);
    expect(events.filter((e) => e.type === 'hit').map((e) => e.type === 'hit' && e.entrant)).toEqual([race.player]);
  });

  it('fires backwards at whoever is behind, who gives up after enough hits', () => {
    const race = start(getaway);
    race.clock = 5;
    const { player } = race;
    const hunter = race.entrants[0]!;
    race.entrants.slice(1, -1).forEach((e, i) => (e.racer.travelled = -900 - i * 40));
    Object.assign(player.racer, { travelled: 400, along: 220, x: 0 });
    player.slots = kit('missile');
    expect(facing(race, player)).toBe(-1);
    let out = 0;
    for (let i = 0; i < TOUGH; i++) {
      Object.assign(hunter.racer, { travelled: player.racer.travelled - 100, along: 220, across: 0, x: 0, spun: 0 });
      hunter.mercy = 0;
      hunter.shield = 0;
      useSlot(race, player, 0, []);
      expect(race.shots.at(-1)).toMatchObject({ way: -1, target: hunter });
      for (let t = 0; t < 2; t += STEP) for (const e of stepRace(race, { turn: 0, boost: false, brake: false }, STEP)) if (e.type === 'out') out += 1;
      expect(hunter.hits).toBe(i + 1);
    }
    expect(out).toBe(1);
    expect(hunter.out).toBe(true);
    // And is no longer there to be hit, or to hold anybody.
    const { travelled } = hunter.racer;
    stepRace(race, drive(race, player), STEP);
    expect(hunter.racer.travelled).toBe(travelled);
    expect(race.chase!.holding).not.toContain(hunter);
    stepEquipment(race, null, STEP);
  });
});

describe('what to take to a chase', () => {
  it('takes up to four kinds, the useful ones if nobody has picked', () => {
    const stock = { shield: 2, mine: 3, rockets: 1, missile: 3, nuke: 1, emp: 1 };
    expect(packedFrom(stock, null)).toEqual(['shield', 'missile', 'emp', 'rockets']);
    expect(packedFrom(stock, ['nuke', 'cloak', 'mine'])).toEqual(['nuke', 'mine']);
    expect(pack(stock, ['nuke', 'mine'])).toEqual([{ kind: 'nuke', count: 1 }, { kind: 'mine', count: 3 }, null, null]);
    expect(pack({}, null)).toEqual(emptySlots());
  });

  it('gives back what was not used, and what was found, up to the limit', () => {
    const stock: Stockpile = { shield: 3, mine: 1 };
    const brought = pack(stock, null);
    unpack(stock, brought, [{ kind: 'shield', count: 1 }, null, { kind: 'missile', count: 2 }, null]);
    expect(stock).toEqual({ shield: 1, mine: 0, missile: 2 });
    unpack(stock, emptySlots(), [{ kind: 'missile', count: 3 }, null, null, null]);
    expect(stock.missile).toBe(3);
  });

  it('pays once in full, keeps the best time of those that were won, and is kept in a saved game', () => {
    const world = createUniverse(loadSystems(), 'first-light').current;
    const { pilot } = world;
    pilot.stockpile = { shield: 3, missile: 3 };
    pilot.packing = ['shield'];
    const over = (won: boolean, time: number): ReturnType<typeof settle> => {
      const race = start(pursuit, 1, pack(pilot.stockpile, pilot.packing));
      race.chase!.over = won ? 'won' : 'lost';
      race.player.time = time;
      if (race.player.slots[0]) race.player.slots[0].count -= 1;
      return settle(race, world, []);
    };
    const before = pilot.credits;
    expect(over(false, 12)).toMatchObject({ credits: 0, skin: null, firstWin: false });
    expect(pilot.stockpile).toEqual({ shield: 2, missile: 3 });
    expect(over(true, 60)).toMatchObject({ credits: pursuit.prizes[0], skin: 'longarm', firstWin: true });
    expect(pilot.races[pursuit.id]).toMatchObject({ place: 1, time: 60 });
    expect(over(false, 9)).toMatchObject({ credits: 0, bestTime: false });
    expect(pilot.races[pursuit.id]).toMatchObject({ place: 1, time: 60 });
    expect(over(true, 50)).toMatchObject({ skin: null, firstWin: false, bestTime: true });
    expect(pilot.credits).toBeGreaterThan(before + pursuit.prizes[0]!);
    const saved = parseProgress(JSON.parse(JSON.stringify(progressOf([world], world, null, null))));
    expect(saved?.pilot.packing).toEqual(['shield']);
    expect(saved?.pilot.stockpile).toEqual(pilot.stockpile);
  });
});
