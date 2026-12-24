import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { parseProgress, progressOf } from '../src/sim/pilot';
import { EFFECTS, EQUIPMENT, type EquipmentEvent, type Slots, emptySlots, gapBetween, keepWhatIsLeft, missileIn, mostOf, stow, useSlot } from '../src/sim/race/equipment';
import { RACES } from '../src/sim/race/events';
import { HANDS_OFF, type Entrant, type Race, type RaceEvent, createRace, drive, settle, stepRace } from '../src/sim/race/race';
import { buildTrack } from '../src/sim/race/track';
import { createUniverse } from '../src/sim/travel';

const STEP = 1 / 60;
const def = RACES.find((r) => r.id === 'grandstand-scramble')!;
const track = buildTrack(def.track);
const universe = () => {
  const u = createUniverse(loadSystems(), 'the-narrows', null, [], () => 0.5);
  return u.current;
};

/** The pilot and one other on a straight, with everybody else far away and nothing to collect. */
const duel = (gap: number): { race: Race; me: Entrant; other: Entrant } => {
  const race = createRace(def, 5, track);
  race.crates = [];
  race.clock = 20;
  const me = race.player;
  const other = race.entrants.find((e) => e !== me)!;
  race.entrants = [me, other];
  other.holdFire = 999;
  for (const [e, at] of [[me, 260], [other, 260 + gap]] as const) Object.assign(e.racer, { travelled: at, x: 0, along: 200, across: 0, nose: 0 });
  return { race, me, other };
};
const run = (race: Race, seconds: number, use: number | null = null): RaceEvent[] => {
  const events: RaceEvent[] = [];
  for (let t = 0; t < seconds; t += STEP) events.push(...stepRace(race, { ...drive(race, race.player), use: t === 0 ? use : null }, STEP));
  return events;
};
const hits = (events: RaceEvent[], who: Entrant) => events.filter((e) => e.type === 'hit' && e.entrant === who);

describe('racing equipment', () => {
  it('goes into four slots of one kind each, up to three or one nuke', () => {
    const slots = emptySlots();
    expect([stow(slots, 'mine'), stow(slots, 'mine'), stow(slots, 'mine'), stow(slots, 'mine')]).toEqual([0, 0, 0, null]);
    expect([stow(slots, 'nuke'), stow(slots, 'nuke')]).toEqual([1, null]);
    expect([stow(slots, 'emp'), stow(slots, 'shield'), stow(slots, 'cloak')]).toEqual([2, 3, null]);
    slots[1] = null;
    expect(stow(slots, 'cloak')).toBe(1);
  });

  it('starts everybody with nothing, and is collected from the track', () => {
    const race = createRace(def, 3, track);
    expect(race.entrants.every((e) => e.slots.every((s) => s === null))).toBe(true);
    const crate = race.crates[0]!;
    race.clock = 20;
    Object.assign(race.player.racer, { travelled: crate.at - 20, x: crate.x, along: 200 });
    const events = run(race, 0.3);
    expect(events).toContainEqual(expect.objectContaining({ type: 'collected', entrant: race.player, kind: crate.kind, slot: 0 }));
    expect(crate.gone).toBeGreaterThan(0);
    run(race, 5.2);
    expect(crate.gone).toBeLessThanOrEqual(0);
  });

  it('is not in the Grandstand Cup', () => {
    expect(createRace(RACES[0]!, 1, track).crates).toEqual([]);
  });

  it('fires rockets straight ahead, which spin whoever they hit', () => {
    const { race, me, other } = duel(60);
    me.slots[0] = { kind: 'rockets', count: 2 };
    const before = other.racer.along;
    expect(hits(run(race, 0.7, 0), other)).toHaveLength(1);
    expect(me.slots[0]).toMatchObject({ count: 1 });
    expect(other.racer.spun).toBeGreaterThan(0);
    run(race, 0.5);
    expect(other.racer.along).toBeLessThan(before * 0.85);
  });

  it('sends a missile after whoever is in front, but not with nobody there', () => {
    const { race, me, other } = duel(150);
    me.slots[2] = { kind: 'missile', count: 1 };
    const events = run(race, 0.1, 2);
    expect(events).toContainEqual(expect.objectContaining({ type: 'used', kind: 'missile' }));
    expect(missileIn(race, other)).toBeGreaterThan(0);
    expect(hits(run(race, 3), other)).toHaveLength(1);

    const alone = duel(-150);
    alone.me.slots[0] = { kind: 'missile', count: 1 };
    expect(run(alone.race, 0.1, 0)).toContainEqual(expect.objectContaining({ type: 'nothing' }));
    expect(alone.me.slots[0]).toMatchObject({ count: 1 });
  });

  it('stops warning about a missile that has gone past', () => {
    const { race, me, other } = duel(-60);
    race.shots.push({ id: 99, kind: 'missile', way: 1, owner: other, target: me, at: me.racer.travelled + 9, x: 9, height: 2, speed: 400, left: 5, age: 1 });
    run(race, 0.05);
    expect(missileIn(race, me)).toBeNull();
  });

  it('stops one hit with a shield, and hides from missiles in a cloak', () => {
    const { race, me, other } = duel(60);
    other.shield = 8;
    me.slots[0] = { kind: 'rockets', count: 1 };
    const events = run(race, 0.7, 0);
    expect(events).toContainEqual(expect.objectContaining({ type: 'blocked', entrant: other }));
    expect(hits(events, other)).toHaveLength(0);
    expect(other.shield).toBe(0);

    const hidden = duel(100);
    hidden.other.cloak = 6;
    hidden.me.slots[0] = { kind: 'missile', count: 1 };
    expect(run(hidden.race, 0.1, 0)).toContainEqual(expect.objectContaining({ type: 'nothing' }));
  });

  it('leaves mines for those behind, and gives a nuke three seconds', () => {
    const { race, me, other } = duel(-60);
    me.slots[0] = { kind: 'mine', count: 1 };
    other.racer.x = me.racer.x;
    run(race, 0.05, 0);
    const [mine] = race.shots;
    expect(gapBetween(track, me.racer.travelled, mine!.at)).toBeLessThan(0);
    // Whoever is not looking where they are going.
    Object.assign(other.racer, { travelled: mine!.at - 140, x: mine!.x, nose: 0, across: 0 });
    const events: EquipmentEvent[] = [];
    for (let t = 0; t < 1; t += STEP) {
      other.racer.x = mine!.x;
      events.push(...(stepRace(race, HANDS_OFF, STEP) as EquipmentEvent[]));
    }
    expect(hits(events, other)).toHaveLength(1);

    const bomb = duel(-60);
    bomb.me.slots[0] = { kind: 'nuke', count: 1 };
    const early = run(bomb.race, EFFECTS.nuke.fuse - 0.2, 0);
    expect(early.some((e) => e.type === 'blast')).toBe(false);
    expect(run(bomb.race, 0.4)).toContainEqual(expect.objectContaining({ type: 'blast', big: true }));
    // Three seconds is enough to get away from your own.
    expect(bomb.me.racer.spun).toBe(0);
  });

  it('cuts the engines of others nearby for one second with an EMP', () => {
    const { race, me, other } = duel(100);
    me.slots[0] = { kind: 'emp', count: 1 };
    const events: EquipmentEvent[] = [];
    useSlot(race, me, 0, events);
    expect(other.racer.dead).toBe(1);
    expect(me.racer.dead).toBe(0);
    const before = other.racer.along;
    run(race, 0.9);
    expect(other.racer.along).toBeLessThan(before * 0.8);
    run(race, 0.2);
    expect(other.racer.dead).toBe(0);
  });

  it('puts what is left into the stockpile, up to the limit, and keeps it in a saved game', () => {
    const slots: Slots = [{ kind: 'mine', count: 2 }, { kind: 'nuke', count: 1 }, null, null];
    const stock = { mine: 2, nuke: 1 };
    expect(keepWhatIsLeft(stock, slots)).toEqual({ mine: 1 });
    expect(stock).toEqual({ mine: 3, nuke: 1 });

    const world = universe();
    const race = createRace(def, 1, track);
    race.player.time = 100;
    race.player.laps = [30, 35, 35];
    race.player.slots = slots;
    expect(settle(race, world, []).kept).toEqual({ mine: 2, nuke: 1 });
    const progress = JSON.parse(JSON.stringify(progressOf([world], world, null))) as { pilot: { stockpile?: unknown } };
    expect(parseProgress(progress)?.pilot.stockpile).toEqual({ mine: 2, nuke: 1 });
    delete progress.pilot.stockpile;
    expect(parseProgress(progress)?.pilot.stockpile).toEqual({});
  });

  it('gets used by rivals, and nobody ever holds too much', { timeout: 20000 }, () => {
    const race = createRace(def, 11, track);
    const used = new Set<string>();
    while (race.player.time === null && race.clock < 200) {
      for (const e of stepRace(race, drive(race, race.player), STEP)) if (e.type === 'used') used.add(e.kind);
      for (const { slots } of race.entrants) for (const s of slots) if (s) expect(s.count).toBeLessThanOrEqual(mostOf(s.kind));
    }
    expect(race.player.time).not.toBeNull();
    expect(used.size).toBeGreaterThanOrEqual(EQUIPMENT.length - 2);
  });
});
