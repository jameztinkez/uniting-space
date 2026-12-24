import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { parseProgress, progressOf } from '../src/sim/pilot';
import { readSaveFile, writeSaveFile } from '../src/sim/save-file';
import { RACES, racesAt } from '../src/sim/race/events';
import { PATTERNS, PRIZE_SKINS, SKINS, SKIN_IDS, skinWorn, skinsFor } from '../src/sim/race/skins';
import { COUNTDOWN, HANDS_OFF, LOOK_ROUND, type Race, type RaceEvent, createRace, drive, placeOf, prizeFor, resultsOf, settle, standings, stepRace } from '../src/sim/race/race';
import { Obstacles, createLand } from '../src/sim/race/land';
import { MISS, RACER, type Steering, createRacer, speedOf, stepRacer } from '../src/sim/race/racer';
import { buildTrack } from '../src/sim/race/track';
import { distance, dot, length } from '../src/sim/math';
import { surfaceOf } from '../src/sim/surface';
import { createUniverse } from '../src/sim/travel';
import { factionsIn, standingWith } from '../src/sim/factions';

const STEP = 1 / 60;
const systems = loadSystems();
const [cup] = RACES as [(typeof RACES)[0]];
const track = buildTrack(cup.track);

const run = (race: Race, fly: (race: Race) => Steering, seconds = 200): RaceEvent[] => {
  const events: RaceEvent[] = [];
  for (let t = 0; t < seconds && race.player.time === null; t += STEP) events.push(...stepRace(race, fly(race), STEP));
  return events;
};
const well = (race: Race): Steering => drive(race, race.player);
/** Follows the middle of the track, late, as somebody might on their first go. */
const badly = (): ((race: Race) => Steering) => {
  const late: Steering[] = [];
  return ({ player: { racer }, clock }) => {
    const ahead = track.at(racer.travelled + speedOf(racer) * 0.2);
    const turn = (ahead.bend * racer.along + (Math.atan2(-racer.x, 130) - racer.nose) * 2.2) / RACER.turn + Math.sin(clock * 1.3) * 0.25;
    late.push({ turn, brake: Math.abs(turn) > 1.5, boost: clock % 14 < 1 });
    return late.length > 15 ? late.shift()! : HANDS_OFF;
  };
};

describe('race tracks', () => {
  it.each(RACES)('$name joins up smoothly, and never runs into itself', ({ track: def }) => {
    const { spots, gap, at, length: round } = buildTrack(def);
    expect(round).toBeGreaterThan(5000);
    spots.forEach((s, i) => {
      const next = spots[(i + 1) % spots.length]!;
      expect(distance(s.position, next.position)).toBeLessThan(gap * 1.2);
      expect(dot(s.forward, next.forward)).toBeGreaterThan(0.995);
      expect(length(s.up)).toBeCloseTo(1, 5);
      expect(dot(s.up, s.forward)).toBeCloseTo(0, 5);
      expect(dot(s.up, next.up)).toBeGreaterThan(0.98);
      if (!def.holds) expect(s.up.y).toBeGreaterThan(0.6);
      expect(Math.abs(s.line)).toBeLessThan(s.half - RACER.half);
      // Too sharp a bend could not be flown.
      expect(Math.abs(s.bend)).toBeLessThan(def.holds ? 1 / 110 : 1 / 130);
    });
    for (let i = 0; i < spots.length; i += 6) for (let j = i + 60; j < spots.length - (i < 60 ? 60 - i : 0); j += 6) {
      const [a, b] = [spots[i]!.position, spots[j]!.position];
      if (def.holds) expect(distance(a, b)).toBeGreaterThan(65);
      else if (Math.abs(a.y - b.y) < 25) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(90);
    }
    expect(distance(at(-10).position, at(round - 10).position)).toBeLessThan(0.01);
  });

  it.each(RACES)('$name is held at an outpost that exists', ({ surface, station, rivals, honour }) => {
    const [system, planet] = surface.split('/') as [string, string];
    const def = systems.find((s) => s.id === system)!;
    const ground = surfaceOf(def, def.planets.find((p) => p.id === planet)!);
    expect(ground.id).toBe(surface);
    expect(ground.stations.map((s) => s.id)).toContain(station);
    expect(racesAt(surface, station).map((r) => r.rivals)).toContain(rivals);
    expect(ground.factions.concat(def.factions).map((f) => f.id)).toContain(honour.faction);
  });
});

describe.each(RACES.filter((r) => r.track.holds))('$name, which goes upside down', (def) => {
  const road = buildTrack(def.track);

  it('turns right over more than once', () => {
    const over = road.spots.map((s) => s.up.y < -0.9);
    expect(over.filter((o, i) => o && !over[i - 1]).length).toBeGreaterThanOrEqual(3);
  });

  it('never drops anybody, and can be finished by everybody', () => {
    const race = createRace(def, 5, road);
    expect(race.obstacles).toBeNull();
    for (let t = 0; t < 200 && race.player.time === null; t += STEP) {
      stepRace(race, well(race), STEP);
      for (const { racer } of race.entrants) if (racer.flying || Math.abs(racer.x) > road.at(racer.travelled).half) throw new Error('somebody fell off');
    }
    // A thief can be caught long before the end.
    expect(race.player.time!).toBeGreaterThan(def.chase ? 25 : 60);
    expect(race.player.time!).toBeLessThan(130);
    if (!def.chase) expect(placeOf(race, race.player)).toBeLessThanOrEqual(5);
  });
});

describe('flying a racer', () => {
  const fly = (steering: Steering, seconds: number, from = 200): ReturnType<typeof createRacer> => {
    const racer = createRacer(from, 0);
    for (let t = 0; t < seconds; t += STEP) stepRacer(racer, track.at(racer.travelled), track, steering, STEP, 1);
    return racer;
  };

  it('keeps itself at full speed, goes faster on the boost, and slows with the air brake', () => {
    const plain = speedOf(fly(HANDS_OFF, 3));
    expect(plain).toBeGreaterThan(RACER.top * 0.85);
    expect(speedOf(fly({ turn: 0, boost: true, brake: false }, 2.2))).toBeGreaterThan(speedOf(fly(HANDS_OFF, 2.2)) + 10);
    expect(speedOf(fly({ turn: 0, boost: false, brake: true }, 3))).toBeLessThan(plain - 40);
  });

  it('turns the way it is steered', () => {
    expect(fly({ turn: 0.4, boost: false, brake: false }, 1).x).toBeGreaterThan(1);
    expect(fly({ turn: -0.4, boost: false, brake: false }, 1).x).toBeLessThan(-1);
  });

  it('slides on the air brake, and shoots off where it points on the boost', () => {
    const racer = createRacer(200, -20);
    // Pads would push it and fill its tank as well.
    const bare = { ...track, pads: [] };
    racer.along = RACER.top;
    const step = (steering: Steering, seconds: number) => {
      const events = [];
      for (let t = 0; t < seconds; t += STEP) events.push(...stepRacer(racer, track.at(racer.travelled), bare, steering, STEP, 1));
      return events;
    };
    step({ turn: 1, boost: false, brake: true }, 0.45);
    // The nose is well round, and the racer is still going much the way it was.
    expect(racer.slide).toBeGreaterThan(0.3);
    expect(racer.nose).toBeGreaterThan(racer.slide);
    const [nose, speed, tank] = [racer.nose, speedOf(racer), racer.tank];
    // Even with the brake still held.
    const events = step({ turn: 0, boost: true, brake: true }, 0.13);
    expect(events.map((e) => e.type)).toEqual(['launch']);
    expect(Math.abs(racer.slide)).toBeLessThan(0.05);
    expect(Math.abs(Math.atan2(racer.across, racer.along) - nose)).toBeLessThan(0.1);
    expect(speedOf(racer)).toBeGreaterThan(speed + 15);
    expect(speedOf(racer)).toBeLessThan(RACER.launchTop + 1);
    expect(racer.tank).toBeLessThan(tank);
  });

  it('fills the boost by sliding, but not by braking in a straight line', () => {
    expect(fly({ turn: 1, boost: false, brake: true }, 0.7).tank).toBeGreaterThan(fly({ turn: 0, boost: false, brake: true }, 0.7).tank + 0.02);
  });

  it('gets no extra push from a boost in a straight line', () => {
    const racer = fly(HANDS_OFF, 2);
    expect(stepRacer(racer, track.at(racer.travelled), track, { turn: 0, boost: true, brake: false }, STEP, 1)).toEqual([]);
  });

  it('stays between the walls whatever the pilot does, unless it is in the air', () => {
    for (const turn of [-1, 1]) {
      const racer = createRacer(0, 0);
      for (let t = 0; t < 90; t += STEP) {
        stepRacer(racer, track.at(racer.travelled), track, { turn, boost: true, brake: false }, STEP, 1);
        if (racer.flying || racer.lost > 0) continue;
        expect(Math.abs(racer.x)).toBeLessThanOrEqual(track.at(racer.travelled).half);
        expect(racer.height).toBeGreaterThan(0);
        expect(Number.isFinite(racer.travelled)).toBe(true);
      }
    }
  });
});

describe('in the air', () => {
  const crest = track.length * 0.67;
  const jump = (x: number, height: number) => {
    const racer = createRacer(crest, x);
    Object.assign(racer, { height, flying: true, along: RACER.top });
    const step = (steering: Steering, seconds: number) => {
      const events = [];
      for (let t = 0; t < seconds; t += STEP) events.push(...stepRacer(racer, track.at(racer.travelled), track, steering, STEP, 1));
      return events.map((e) => e.type);
    };
    return { racer, step };
  };

  it('turns without changing course, until the boost sends it where it points', () => {
    const { racer, step } = jump(0, 40);
    step({ turn: 1, boost: false, brake: false }, 0.4);
    expect(racer.slide).toBeGreaterThan(0.25);
    expect(step({ turn: 0, boost: true, brake: false }, 0.15)).toContain('launch');
    expect(Math.abs(racer.slide)).toBeLessThan(0.05);
    expect(racer.flying).toBe(true);
  });

  it('passes over the wall, and only touches it once it is down', () => {
    const { racer, step } = jump(track.at(crest).half - 4, 30);
    racer.across = 40;
    expect(step(HANDS_OFF, 0.4)).toEqual([]);
    expect(racer.x).toBeGreaterThan(track.at(racer.travelled).half);
    expect(racer.flying).toBe(true);
  });

  it('is put back on the track two seconds after missing it, where it left it', () => {
    const { racer, step } = jump(track.at(crest).half + 20, 8);
    let left = 0;
    while (racer.lost === 0 && left++ < 200) expect(step(HANDS_OFF, STEP / 2)).not.toContain('landed');
    const { back } = racer;
    expect(back).toBeGreaterThan(crest);
    expect(step(HANDS_OFF, MISS.costs - 0.1)).toEqual(['returned']);
    expect(racer.lost).toBeGreaterThan(0);
    expect(racer.travelled).toBe(back);
    step(HANDS_OFF, 0.12);
    expect(racer.lost).toBe(0);
    expect(Math.abs(racer.x)).toBeLessThan(1);
    expect(speedOf(racer)).toBeGreaterThan(RACER.top * 0.8);
  });

  it('cannot fly through rock or buildings, but the way along the track is clear', () => {
    const land = createLand(track, 1066);
    const obstacles = new Obstacles(track, land);
    const [a, b] = [40, 60];
    expect(land.ground(land.x0 + a * 26, land.z0 + b * 26)).toBeCloseTo(land.corner(a, b).y, 6);
    // The seats on both sides of the start, and the bar over it.
    const { half } = track.at(20);
    expect(obstacles.hit(20, half + 20, 5)).toBe('building');
    expect(obstacles.hit(20, -half - 20, 5)).toBe('building');
    expect(obstacles.hit(3, 0, 22)).toBe('building');
    expect(obstacles.hit(crest, 200, 0)).toBe('rock');
    for (let s = 0; s < track.length; s += 20) for (const side of [-1, 0, 1]) for (const height of [RACER.hover, 9]) {
      expect(obstacles.hit(s, side * (track.at(s).half - RACER.half), height)).toBeNull();
    }
    // Nothing hangs over the jump.
    for (let s = 0.655; s < 0.735; s += 0.002) for (const height of [15, 25, 40, 60]) expect(obstacles.hit(s * track.length, 0, height)).toBeNull();
  });
});

describe('a race', () => {
  it('waits for the lights, and starts everybody behind the line', () => {
    const race = createRace(cup, 1, track);
    const before = race.entrants.map((e) => e.racer.travelled);
    expect(Math.max(...before)).toBeLessThan(0);
    expect(placeOf(race, race.player)).toBe(8);
    const events: RaceEvent[] = [];
    for (let t = 0; t < COUNTDOWN + LOOK_ROUND - 0.05; t += STEP) events.push(...stepRace(race, { turn: 1, boost: true, brake: false }, STEP));
    expect(events).toEqual([{ type: 'light', left: 3 }, { type: 'light', left: 2 }, { type: 'light', left: 1 }]);
    expect(race.entrants.map((e) => e.racer.travelled)).toEqual(before);
    for (let t = 0; t < 0.2; t += STEP) events.push(...stepRace(race, HANDS_OFF, STEP));
    expect(events.filter((e) => e.type === 'go')).toHaveLength(1);
  });

  const placeAfter = (seed: number, fly: (race: Race) => Steering): number => {
    const race = createRace(cup, seed, track);
    run(race, fly);
    return placeOf(race, race.player);
  };

  it('can be won by flying well', () => {
    expect(placeAfter(2, well)).toBe(1);
  });

  it.each([1, 3])('is always close for somebody who flies well (%i)', (seed) => {
    expect(placeAfter(seed, well)).toBeLessThanOrEqual(3);
  });

  it.each([1, 2, 3])('is lost by flying badly, though not always last (%i)', (seed) => {
    const place = placeAfter(seed, badly());
    expect(place).toBeGreaterThan(3);
    expect(place).toBeLessThan(8);
  });

  it('counts laps, times them, and puts everybody in order at the end', () => {
    const race = createRace(cup, 4, track);
    const events = run(race, well);
    const { player } = race;
    expect(player.laps).toHaveLength(cup.laps);
    expect(player.laps.reduce((a, b) => a + b, 0)).toBeCloseTo(player.time!, 6);
    expect(player.time!).toBeGreaterThan(60);
    expect(player.time!).toBeLessThan(150);
    expect(events.filter((e) => e.type === 'finished' && e.entrant.isPlayer)).toHaveLength(1);
    const results = resultsOf(race);
    expect(results).toHaveLength(8);
    expect(results.map((r) => r.time)).toEqual(results.map((r) => r.time).sort((a, b) => a - b));
    expect(results.findIndex((r) => r.isPlayer) + 1).toBe(placeOf(race, player));
    // The rest still finish, and the pilot's place stands.
    const place = placeOf(race, player);
    for (let t = 0; t < 60; t += STEP) stepRace(race, HANDS_OFF, STEP);
    expect(standings(race).every((e) => e.time !== null)).toBe(true);
    expect(placeOf(race, player)).toBe(place);
  });

  it('still counts every lap for somebody who misses the track', () => {
    const race = createRace(cup, 2, track);
    const events = run(race, (r) => (r.player.racer.flying ? HANDS_OFF : well(r)));
    expect(race.player.laps).toHaveLength(cup.laps);
    expect(events.filter((e) => e.type === 'lap' && e.entrant.isPlayer)).toHaveLength(cup.laps);
    const lost = events.filter((e) => e.type === 'lost' && e.entrant.isPlayer).length;
    expect(lost).toBeGreaterThan(0);
    expect(events.filter((e) => e.type === 'returned' && e.entrant.isPlayer)).toHaveLength(lost);
  });

  it('takes the big jump on every lap', () => {
    const race = createRace(cup, 2, track);
    expect(run(race, well).filter((e) => e.type === 'landed' && e.entrant.isPlayer).length).toBeGreaterThanOrEqual(cup.laps);
  });
});

describe('winning', () => {
  const finished = (place: number): Race => {
    const race = createRace(cup, 1, track);
    race.clock = 100;
    race.entrants.forEach((e, i) => {
      e.time = 100 + i;
      e.laps = [34, 33, 33 + i];
    });
    race.player.time = 99.5 + place - 1;
    return race;
  };
  const universe = () => {
    const u = createUniverse(systems, 'the-narrows', null, [], () => 0.5);
    return u.current;
  };

  it('pays the full prize once, and less after that', () => {
    expect(prizeFor(cup, 1, undefined)).toBe(1500);
    expect(prizeFor(cup, 1, { place: 2, time: 1, lap: 1 })).toBe(1500);
    expect(prizeFor(cup, 1, { place: 1, time: 1, lap: 1 })).toBe(600);
    expect(prizeFor(cup, 2, { place: 1, time: 1, lap: 1 })).toBe(360);
    expect(prizeFor(cup, 4, undefined)).toBe(0);
  });

  it('pays the pilot, pleases the Stewards once, and remembers the best of each', () => {
    const world = universe();
    const stewards = factionsIn(world).find((f) => f.id === 'stewards')!;
    const [money, standing] = [world.pilot.credits, standingWith(world, stewards)];
    expect(settle(finished(3), world, [])).toMatchObject({ place: 3, credits: 500, firstWin: false });
    expect(standingWith(world, stewards)).toBe(standing);
    expect(settle(finished(1), world, [])).toMatchObject({ place: 1, credits: 1500, firstWin: true, bestTime: true });
    const liked = standingWith(world, stewards);
    expect(liked).toBeGreaterThan(standing);
    expect(settle(finished(1), world, [])).toMatchObject({ credits: 600, firstWin: false, bestTime: false });
    expect(standingWith(world, stewards)).toBe(liked);
    expect(settle(finished(6), world, [])).toMatchObject({ place: 6, credits: 0 });
    expect(world.pilot.credits).toBe(money + 2600);
    expect(world.pilot.races[cup.id]).toMatchObject({ place: 1, time: 99.5 });
  });

  it('is kept in a saved game, and older games without any races still open', () => {
    const world = universe();
    settle(finished(2), world, []);
    const progress = progressOf([world], world, null, null);
    expect(readSaveFile(writeSaveFile(progress, new Date('2026-12-24T12:00:00Z'))).progress.pilot.races).toEqual(world.pilot.races);
    const old = JSON.parse(JSON.stringify(progress)) as { pilot: { races?: unknown } };
    delete old.pilot.races;
    expect(parseProgress(old)?.pilot.races).toEqual({});
  });
});

describe('paint for the racer', () => {
  const universe = () => createUniverse(systems, 'the-narrows', null, [], () => 0.5).current;
  const won = (world: ReturnType<typeof universe>): string[] => skinsFor(world).filter((s) => s.won).map((s) => s.id);

  it('can all be won somewhere, once each, and looks different', () => {
    const inStories = systems.flatMap((s) => s.stories).flatMap((s) => s.steps).flatMap((s) => s.reward?.skin ?? []);
    const inRaces = RACES.flatMap((r) => r.skin ?? []);
    expect([...inStories, ...inRaces].sort()).toEqual([...PRIZE_SKINS].sort());
    expect(new Set(SKIN_IDS.map((id) => SKINS[id].pattern)).size).toBe(SKIN_IDS.length);
    for (const id of SKIN_IDS) expect(PATTERNS).toContain(SKINS[id].pattern);
  });

  it('comes with winning a race, but not with second place', () => {
    const world = universe();
    expect(won(world)).toEqual(['standard']);
    const race = createRace(cup, 1, track);
    race.player.laps = [30, 30, 30];
    race.player.time = 100;
    race.entrants[0]!.time = race.entrants[0] === race.player ? 100 : 90;
    settle(race, world, []);
    expect(won(world)).toEqual(['standard']);
    race.entrants.forEach((e) => (e.time = e === race.player ? 80 : null));
    expect(settle(race, world, []).skin).toBe('champion');
    expect(won(world)).toEqual(['standard', 'champion']);
    expect(settle(race, world, []).skin).toBeNull();
  });

  it('counts stories finished before there were skins, and says where to win the rest', () => {
    const world = universe();
    world.pilot.skin = 'pride';
    expect(skinWorn(world)).toBe('standard');
    expect(skinsFor(world).find((s) => s.id === 'pride')!.how).toBe('Finish \u201cThe Dark Bit\u201d, a story in Leo');
    world.pilot.stories['leo/the-dark-bit'] = { step: 'zosma', count: 0, done: true };
    expect(skinWorn(world)).toBe('pride');
    const progress = JSON.parse(JSON.stringify(progressOf([world], world, null, null)));
    expect(parseProgress(progress)?.pilot.skin).toBe('pride');
    delete progress.pilot.skin;
    delete progress.pilot.skins;
    expect(parseProgress(progress)?.pilot).toMatchObject({ skin: 'standard', skins: [] });
  });
});
