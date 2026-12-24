import { describe, expect, it } from 'vitest';
import { RACES } from '../src/sim/race/events';
import { type Help, helped } from '../src/sim/race/help';
import { type Race, createRace, drive, stepRace } from '../src/sim/race/race';
import { HANDS_OFF, type Steering, createRacer } from '../src/sim/race/racer';

const STEP = 1 / 60;

/** Races for a while and counts how often the player hits a wall. */
const wallsHit = (id: string, help: Help, thumb: (race: Race, n: number) => Steering, seconds = 50): { walls: number; travelled: number } => {
  const race = createRace(RACES.find((r) => r.id === id)!, 3);
  race.clock = -0.01;
  let walls = 0;
  for (let n = 0; n < seconds * 60; n++) {
    for (const e of stepRace(race, helped(thumb(race, n), race.player.racer, race.track, help), STEP)) if (e.type === 'wall' && e.entrant === race.player) walls += 1;
  }
  return { walls, travelled: race.player.racer.travelled };
};

/** Knows the way, but wobbles and is slow about it. */
const clumsy = (): ((race: Race, n: number) => Steering) => {
  const seen: Steering[] = [];
  return (race, n) => {
    seen.push(drive(race, race.player));
    const late = seen[Math.max(0, n - 14)]!;
    return { ...late, turn: Math.max(-1, Math.min(1, late.turn + Math.sin(n / 17) * 0.5 + Math.sin(n / 41) * 0.4)) };
  };
};

describe('help with steering', () => {
  it('makes a clumsy thumb hit the walls far less, on every kind of track', () => {
    for (const id of ['grandstand-cup', 'the-coil', 'the-garland']) {
      const [off, some, lots] = (['off', 'some', 'lots'] as const).map((help) => wallsHit(id, help, clumsy()));
      expect(some!.walls).toBeLessThan(off!.walls * 0.7);
      expect(lots!.walls).toBeLessThanOrEqual(some!.walls);
      expect(some!.travelled).toBeGreaterThan(off!.travelled);
    }
  });

  it('leaves everything alone when it is off, and never touches the boost, brake or equipment', () => {
    const { track } = createRace(RACES[0]!, 1);
    const racer = { ...createRacer(400, 8), along: 200 };
    const steering = { turn: 0.3, boost: true, brake: false, use: 2 };
    expect(helped(steering, racer, track, 'off')).toBe(steering);
    expect(helped(steering, racer, track, 'lots')).toMatchObject({ boost: true, brake: false, use: 2 });
  });

  it('still lets the pilot turn either way', () => {
    const { track } = createRace(RACES[0]!, 1);
    const racer = { ...createRacer(60, 0), along: 200 };
    for (const turn of [-1, 1]) expect(helped({ ...HANDS_OFF, turn }, racer, track, 'lots').turn * turn).toBeGreaterThan(0.2);
  });

  it('turns away from a wall, and does most with the air brake on', () => {
    const { track } = createRace(RACES[0]!, 1);
    const straight = 60;
    const { half, bend } = track.at(straight);
    expect(Math.abs(bend)).toBeLessThan(0.0005);
    const racer = { ...createRacer(straight, half - 4), along: 200 };
    const eased = helped(HANDS_OFF, racer, track, 'some').turn;
    expect(eased).toBeLessThan(-0.05);
    expect(helped({ ...HANDS_OFF, brake: true }, racer, track, 'some').turn).toBeLessThan(eased);
  });
});
