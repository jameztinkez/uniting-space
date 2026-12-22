import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { damageTarget, targets } from '../src/sim/combat';
import { DERELICT_ROOMS, fromHull, inSight, isInHull, overlap, roomOf } from '../src/sim/hulls';
import { type Vec3, add, distance, length, lookRotation, scale, sub, vec } from '../src/sim/math';
import { createPilot, parseProgress, progressOf } from '../src/sim/pilot';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();

const board = (at: Vec3, pilot = createPilot()) => {
  const world = createWorld(loadSystems()[0]!, S, pilot);
  world.raiders = [];
  const derelict = world.derelicts[0]!;
  const go = (to: Vec3): void => {
    world.ship.position = world.ship.previousPosition = fromHull(derelict.place, to);
    world.ship.velocity = vec();
  };
  go(at);
  world.ship.engineCut = true;
  return { world, derelict, go };
};
const phases = (events: WorldEvent[]): string[] => events.flatMap((e) => (e.type === 'derelict' ? [e.phase] : []));

/** From open space in at the front, through both doorways, round the reactor and out of the roof. */
const TOUR = [
  vec(0, 0, 900), vec(-40, 0, 420), vec(-70, 0, 130), vec(-70, 0, -10), vec(60, 40, -220), vec(80, 40, -370), vec(60, 0, -560), vec(0, 60, -550), vec(0, 260, -550),
];
/** And into the bow from the gap between the two halves. */
const BOW = [vec(280, -190, 60), vec(470, -190, 100), vec(470, -190, 300), vec(470, -200, 600)];

describe('derelicts', () => {
  it('can be flown through from end to end', () => {
    const { derelict: { place } } = board(vec());
    for (const path of [TOUR, BOW]) {
      path.slice(1).forEach((to, i) => {
        const from = path[i]!;
        const steps = Math.ceil(distance(from, to) / 3);
        for (let n = 0; n <= steps; n++) {
          const point = fromHull(place, add(from, scale(sub(to, from), n / steps)));
          expect(overlap({ ...place, hull: place.hull! }, point, 20), `between ${JSON.stringify(from)} and ${JSON.stringify(to)}`).toBeNull();
        }
      });
    }
  });

  it('let a ship under power fly in and stop at the walls', () => {
    const { world, derelict } = board(vec(-40, 0, 700));
    world.ship.engineCut = false;
    world.ship.throttle = 1;
    world.ship.orientation = lookRotation(sub(fromHull(derelict.place, vec(-40, 0, 0)), world.ship.position));
    // On the far side of the doorway wall, or stopped by it, but never in it.
    for (let t = 0; t < 600; t++) {
      step(world, { throttleChange: 1 });
      expect(isInHull({ ...derelict.place, hull: derelict.place.hull! }, world.ship.position)).toBe(false);
    }
    expect(roomOf(derelict.place, world.ship.position)).toBeGreaterThanOrEqual(0);
  });

  it('lay their cargo out inside their rooms, clear of the walls', () => {
    const { world, derelict: { place } } = board(vec());
    expect(world.crates.length).toBeGreaterThan(10);
    for (const { position } of world.crates) {
      expect(roomOf(place, position)).toBeGreaterThanOrEqual(0);
      expect(isInHull({ ...place, hull: place.hull! }, position)).toBe(false);
    }
  });

  it('say so when you fly in, once, however many rooms you visit', () => {
    const { world, go } = board(vec(0, 0, 900));
    expect(phases(run(world, 0.1))).toEqual([]);
    go(vec(0, 0, 400));
    expect(phases(run(world, 0.1))).toEqual(['entered']);
    go(vec(-70, 0, 60));
    run(world, 0.1);
    go(vec(-70, 0, -50));
    expect(phases(run(world, 0.1))).toEqual([]);
  });

  it('give up only what is in the same room', () => {
    const { world, derelict } = board(vec(0, 0, 900));
    step(world);
    expect(world.tractor.target).toBeNull();
    const { go } = { go: (at: Vec3) => { world.ship.position = fromHull(derelict.place, at); } };
    go(vec(0, 0, 250));
    step(world);
    expect(roomOf(derelict.place, world.tractor.target!.position)).toBe(0);
  });

  it('sleep until robbed, then wake and shoot', () => {
    const { world } = board(vec(0, 0, -120));
    run(world, 5);
    expect(world.bolts).toHaveLength(0);
    expect(targets(world).filter((t) => t.kind === 'gun' && t.id.startsWith('the-long'))).toHaveLength(0);
    const events = run(world, 14, { useBeam: true });
    expect(phases(events)).toContain('awake');
    expect(events.some((e) => e.type === 'shot' && e.from === 'raider')).toBe(true);
    expect(events.some((e) => e.type === 'hit' && e.onPlayer)).toBe(true);
    expect(targets(world).filter((t) => t.kind === 'gun' && t.id.startsWith('the-long'))).toHaveLength(5);
  });

  it('have guns that cannot see through walls', () => {
    const { world, derelict, go } = board(vec(-100, 0, 350));
    derelict.awake = true;
    derelict.awakeFor = 10;
    // The hold has no guns of its own, and this corner of it is out of line with the doorway.
    go(vec(130, 40, 200));
    expect(run(world, 6).some((e) => e.type === 'shot')).toBe(false);
    const solid = { ...derelict.place, hull: derelict.place.hull! };
    expect(inSight(solid, fromHull(solid, vec(-70, 0, 200)), fromHull(solid, vec(-70, 0, -100)))).toBe(true);
    expect(inSight(solid, fromHull(solid, vec(100, 0, 200)), fromHull(solid, vec(100, 0, -100)))).toBe(false);
  });

  it('fall silent once every gun is gone, and nod off when you leave', () => {
    const { world, derelict, go } = board(vec(0, 0, -120));
    run(world, 6, { useBeam: true });
    expect(derelict.awake).toBe(true);
    go(vec(0, 0, 6000));
    run(world, 0.1);
    expect(derelict.awake).toBe(false);
    const events: WorldEvent[] = [];
    for (const gun of derelict.guns) damageTarget(world, gun, 1000, events);
    expect(phases(events)).toEqual(['quiet']);
    go(vec(0, 0, -120));
    expect(phases(run(world, 6, { useBeam: true }))).not.toContain('awake');
  });

  it('keep credits and a last message in the safe, for one visit only', () => {
    const { world, derelict } = board(vec(470, -190, 600));
    const before = world.pilot.credits;
    const events = run(world, 3, { useBeam: true });
    expect(events.find((e) => e.type === 'derelict' && e.phase === 'log')).toMatchObject({ log: derelict.def.log });
    expect(world.pilot.credits).toBe(before + derelict.def.credits);

    // Still empty after leaving the game and coming back.
    const saved = parseProgress(JSON.parse(JSON.stringify(progressOf([world], world, null))))!;
    const again = createWorld(loadSystems()[0]!, S, saved.pilot);
    expect(again.crates).toHaveLength(world.derelicts.length && world.crates.length);
    expect(again.crates.some((c) => c.contents.kind === 'credits')).toBe(false);
  });

  it('can still be loaded from saves made before there were any', () => {
    const { world } = board(vec());
    const file = JSON.parse(JSON.stringify(progressOf([world], world, null)));
    delete file.pilot.taken;
    expect(parseProgress(file)!.pilot.taken).toEqual([]);
  });

  it('hold ships still, so nothing drifts through the floor', () => {
    const { world } = board(vec(0, 0, 250));
    const before = world.crates.map((c) => c.position);
    run(world, 3);
    world.crates.forEach((c, i) => expect(length(sub(c.position, before[i]!))).toBeLessThan(1e-6));
    expect(Object.keys(DERELICT_ROOMS)).toHaveLength(4);
  });
});
