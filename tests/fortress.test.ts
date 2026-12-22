import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { damageTarget, targets } from '../src/sim/combat';
import { BLAST_REACH, FUSE, GREAT_EYE, GREAT_GUN, exposed, greatEye, mastsOf } from '../src/sim/fortress';
import { CORE_CAGE, FORTRESS, boreGap, fromHull, inSight, overlap } from '../src/sim/hulls';
import { type Vec3, add, distance, length, lookRotation, normalize, scale, sub, vec } from '../src/sim/math';
import { createPilot, parseProgress, progressOf } from '../src/sim/pilot';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { SystemFileError, parseSystem } from '../src/sim/system';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const DEF = loadSystems().find((s) => s.fortresses.length > 0)!;
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();
const phases = (events: WorldEvent[]): string[] => events.flatMap((e) => (e.type === 'fortress' ? [e.phase] : []));

const visit = (at: Vec3, pilot = createPilot()) => {
  const world = createWorld(DEF, S, pilot);
  world.raiders = [];
  world.storm = null;
  const fortress = world.fortresses[0]!;
  const go = (to: Vec3): void => {
    world.ship.position = world.ship.previousPosition = fromHull(fortress.place, to);
    world.ship.velocity = vec();
  };
  go(at);
  world.ship.engineCut = true;
  return { world, fortress, go };
};
const quiet = (world: World): void => {
  for (const { guns, great } of world.fortresses) {
    for (const g of guns) if (g.part === 'turret') g.alive = false;
    great.left = Infinity;
  }
};
const FAR = vec(0, 0, 20_000);
const { radius: R, trench, shaft, chamber } = FORTRESS;
/** Along the trench, down the shaft, and up to the core. */
const RUN = [vec(R + 900, 0, 0), vec(R - 80, 0, 900), vec(2600, 0, 2700), vec(1400, 0, 3500), vec(0, 0, R - 70), vec(0, 0, chamber - 40), vec(0, 0, CORE_CAGE + 60)];

describe('fortresses', () => {
  it('have a trench and a shaft wide enough to fly, once the field is down', () => {
    const { fortress } = visit(FAR);
    const solid = (): Parameters<typeof overlap>[0] => ({ ...fortress.place, hull: fortress.place.hull! });
    const blocked = (): boolean => RUN.slice(1).some((to, i) => {
      const from = RUN[i]!;
      const steps = Math.ceil(distance(from, to) / 10);
      return Array.from({ length: steps + 1 }, (_, n) => n / steps).some((t) => overlap(solid(), fromHull(fortress.place, add(from, scale(sub(to, from), t))), 30));
    });
    expect(blocked()).toBe(true);
    const events: WorldEvent[] = [];
    const { world, fortress: other } = visit(FAR);
    for (const mast of mastsOf(other)) damageTarget(world, mast, 1000, events);
    expect(phases(events)).toEqual(['mast', 'mast', 'mast', 'open']);
    fortress.place.hull = other.place.hull;
    expect(blocked()).toBe(false);
  });

  it('measure their own metal properly', () => {
    expect(boreGap(FORTRESS, vec(0, R + 100, 0))).toBeCloseTo(100);
    expect(boreGap(FORTRESS, vec(0, 3000, 0))).toBeLessThan(0);
    expect(boreGap(FORTRESS, vec(R - trench.depth + 40, 0, 0))).toBeCloseTo(40);
    expect(boreGap(FORTRESS, vec(0, 0, 2000))).toBeCloseTo(shaft);
    expect(boreGap(FORTRESS, vec(100, 0, 0))).toBeCloseTo(chamber - 100);
    // The shaft goes in on one side only.
    expect(boreGap(FORTRESS, vec(0, 0, -2000))).toBeLessThan(0);
  });

  it('cannot be flown into at speed anywhere else', () => {
    for (const from of [vec(0, 9000, 500), vec(0, 300, 9000), vec(9000, 60, 0), vec(200, 20, 9000)]) {
      const { world, fortress } = visit(from);
      quiet(world);
      world.ship.velocity = scale(normalize(sub(fortress.place.position, world.ship.position)), 4000);
      for (let i = 0; i < 600; i++) {
        step(world);
        expect(overlap({ ...fortress.place, hull: fortress.place.hull! }, world.ship.position, 8)).toBeNull();
      }
    }
  });

  it('let a ship keep its speed along the trench and down the shaft', () => {
    const { world, fortress } = visit(FAR);
    for (const mast of mastsOf(fortress)) damageTarget(world, mast, 1000, []);
    quiet(world);
    world.ship.position = world.ship.previousPosition = fromHull(fortress.place, vec(0, 0, R - 100));
    world.ship.velocity = scale(normalize(sub(fortress.place.position, world.ship.position)), 900);
    run(world, 2);
    expect(length(world.ship.velocity)).toBeGreaterThan(850);
  });

  it('shoot at whoever their turrets can see, but not through the metal', () => {
    const { world, fortress } = visit(vec(0, 0, R + 500));
    fortress.great.left = Infinity;
    expect(phases(run(world, 5))).toEqual(['firing']);
    expect(world.defences.shield).toBeLessThan(S.shield);
    const turret = fortress.guns[0]!;
    const solid = { ...fortress.place, hull: fortress.place.hull! };
    expect(inSight(solid, turret.position, fromHull(fortress.place, scale(turret.mount, 1.2)))).toBe(true);
    expect(inSight(solid, turret.position, fromHull(fortress.place, scale(turret.mount, -1.2)))).toBe(false);
  });

  it('fire a great gun that only hits what keeps still', () => {
    const at = scale(GREAT_EYE, R + 4500);
    const still = visit(at);
    still.fortress.great.left = 0;
    expect(phases(run(still.world, GREAT_GUN.charge + 1))).toEqual(['charging', 'fired']);
    expect(still.world.defences.shield).toBe(S.shield - GREAT_GUN.damage);

    const moving = visit(at);
    moving.fortress.great.left = 0;
    moving.world.ship.velocity = scale(normalize(vec(1, 0, 0.1)), 150);
    expect(phases(run(moving.world, GREAT_GUN.charge + 1))).toEqual(['charging', 'fired']);
    expect(moving.world.defences.shield).toBe(S.shield);

    for (const safe of [scale(GREAT_EYE, R + 900), scale(GREAT_EYE, -(R + 4000))]) {
      const hidden = visit(safe);
      for (const g of hidden.fortress.guns) if (g.part === 'turret') g.alive = false;
      hidden.fortress.great.left = 0;
      expect(phases(run(hidden.world, 6))).toEqual([]);
    }
    expect(distance(greatEye(still.fortress), still.fortress.place.position)).toBeGreaterThan(R);
  });

  it('keep the core safe until every mast is down, and mend if left alone', () => {
    const { world, fortress, go } = visit(vec(0, 0, R + 3000));
    const core = fortress.guns.find((g) => g.part === 'core')!;
    expect(targets(world)).not.toContain(core);
    for (const mast of mastsOf(fortress)) damageTarget(world, mast, 1000, []);
    expect(targets(world)).toContain(core);
    go(vec(0, 0, 40_000));
    world.ship.engineCut = false;
    run(world, 250);
    expect(fortress.stage).toBe('shut');
    expect(mastsOf(fortress)).toHaveLength(4);
    expect(exposed(world, fortress)).not.toContain(core);
  });

  const breakCore = (at: Vec3, pilot = createPilot()) => {
    const all = visit(at, pilot);
    for (const mast of mastsOf(all.fortress)) damageTarget(all.world, mast, 1000, []);
    quiet(all.world);
    const events: WorldEvent[] = [];
    damageTarget(all.world, all.fortress.guns.find((g) => g.part === 'core')!, 5000, events);
    expect(phases(events)).toEqual(['breaking']);
    return all;
  };

  it('go up a while after the core breaks, pay the bounty once, and stay gone', () => {
    const { world, fortress } = breakCore(vec(0, 0, BLAST_REACH + 500));
    const before = world.pilot.credits;
    const crates = world.crates.length;
    expect(phases(run(world, FUSE - 1))).toEqual([]);
    expect(phases(run(world, 1.5))).toEqual(['gone']);
    expect(world.pilot.credits).toBe(before + DEF.fortresses[0]!.bounty);
    expect(world.crates).toHaveLength(crates + 12);
    expect(world.relaunchIn).toBe(0);
    expect(exposed(world, fortress)).toEqual([]);
    run(world, 3);
    expect(fortress.stage).toBe('gone');

    const saved = parseProgress(JSON.parse(JSON.stringify(progressOf([world], world, null))))!;
    const again = createWorld(DEF, S, saved.pilot);
    expect(again.fortresses[0]!.stage).toBe('gone');
    expect(targets(again).filter((t) => t.kind === 'gun' && t.part === 'core')).toEqual([]);
  });

  it('take anyone too close with them', () => {
    const { world } = breakCore(vec(0, 0, BLAST_REACH - 500));
    const events = run(world, FUSE + 0.5);
    expect(events.some((e) => e.type === 'player-destroyed')).toBe(true);
  });

  it('leave time to get out from the core under thrusters', () => {
    const { world, fortress } = breakCore(vec(0, 0, CORE_CAGE + 150));
    world.ship.engineCut = false;
    world.ship.orientation = lookRotation(sub(world.ship.position, fortress.place.position));
    const events = run(world, FUSE + 0.5, { throttleChange: 1, thruster: true });
    expect(events.some((e) => e.type === 'player-destroyed')).toBe(false);
    expect(phases(events)).toEqual(['gone']);
  });

  it('leave wreckage with gaps to fly through', () => {
    const { balls } = FORTRESS.wreck;
    balls.forEach((a, i) => balls.slice(i + 1).forEach((b) => expect(distance(a.at, b.at)).toBeGreaterThan(a.radius + b.radius + 60)));
  });

  it('must stand well away from anywhere peaceful', () => {
    const raw = structuredClone(DEF) as any;
    raw.fortresses[0].position = add(vec(...DEF.stations[0]!.position), vec(0, 9000, 0));
    raw.fortresses[0].position = Object.values(raw.fortresses[0].position);
    try {
      parseSystem(raw);
      expect.unreachable();
    } catch (e) {
      expect((e as SystemFileError).problems.join()).toContain('within reach of the guns of the-toll-house');
    }
  });
});
