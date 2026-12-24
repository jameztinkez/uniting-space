import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { CEILING, CUSHION, altitude, createGround } from '../src/sim/ground';
import { type Vec3, add, distance, dot, length, lookRotation, normalize, rotate, scale, sub, vec } from '../src/sim/math';
import { progressOf } from '../src/sim/pilot';
import { type Controls, NO_CONTROLS } from '../src/sim/ship';
import { canLand, surfaceOf } from '../src/sim/surface';
import { SystemFileError, parseSystem } from '../src/sim/system';
import { type Universe, ascend, createUniverse, descend, surfaceBelow, systemNow } from '../src/sim/travel';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';
import { STARTER_SHIP as S } from '../src/sim/ship';
import { PLOT, type Prop, brush } from '../src/sim/scenery';

const SYSTEMS = loadSystems();
const HOME = SYSTEMS[0]!;
const LANDS = SYSTEMS.flatMap((system) => system.planets.filter(canLand).map((planet) => ({ name: planet.name, system, planet })));
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, each: (world: World) => Partial<Controls> = () => ({})): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, each(world))).flat();
const types = (events: WorldEvent[]): string[] => events.map((e) => e.type);

/** Over Haven, just out of the clouds, with nobody about. */
const overHaven = (): { universe: Universe; world: World } => {
  const universe = createUniverse(SYSTEMS, HOME.id);
  const haven = universe.current.places.find((p) => p.id === 'haven')!;
  universe.current.ship.position = add(haven.position, vec(0, 0, haven.radius + 300));
  const world = descend(universe, surfaceBelow(universe, haven)!);
  world.raiders = [];
  return { universe, world };
};
const point = (world: World, way: Vec3): void => { world.ship.orientation = lookRotation(normalize(way)); };

describe('the ground', () => {
  it('is the same every time, and different for each seed', () => {
    const def = surfaceOf(HOME, HOME.planets[0]!).ground!;
    const [a, b, c] = [createGround(def), createGround(def), createGround({ ...def, seed: def.seed + 1 })];
    expect(a.height(3210, -5432)).toBe(b.height(3210, -5432));
    expect(a.height(3210, -5432)).not.toBe(c.height(3210, -5432));
  });

  it.each(LANDS)('of $name has both hills and somewhere to fly', ({ system, planet }) => {
    const ground = createGround(surfaceOf(system, planet).ground!);
    const heights: number[] = [];
    for (let x = -12_000; x <= 12_000; x += 500) for (let z = -12_000; z <= 12_000; z += 500) heights.push(ground.height(x, z));
    expect(Math.max(...heights)).toBeGreaterThan(200);
    expect(Math.max(...heights)).toBeLessThan(CEILING / 2);
    expect(heights.filter((h) => h > 0).length / heights.length).toBeGreaterThan(0.15);
  });

  it.each(LANDS)('of $name is level under everything that stands on it', ({ system, planet }) => {
    const world = createWorld(surfaceOf(system, planet), S);
    for (const p of world.places) {
      const floor = world.ground!.surface(p.position.x, p.position.z);
      for (const [x, z] of [[300, 0], [-300, 0], [0, 300], [0, -300]]) expect(world.ground!.surface(p.position.x + x!, p.position.z + z!)).toBeCloseTo(floor, 3);
    }
  });
});

describe('going down to a planet', () => {
  it('begins by flying into its air, once', () => {
    const universe = createUniverse(SYSTEMS, HOME.id);
    const world = universe.current;
    const haven = world.places.find((p) => p.id === 'haven')!;
    world.ship.position = add(haven.position, vec(0, haven.radius + 1500, 0));
    point(world, vec(0, -1, 0.01));
    const entries = types(run(world, 12, () => ({ throttleChange: 1 }))).filter((t) => t === 'atmosphere');
    expect(entries).toHaveLength(1);
  });

  it('is not possible where there is no ground', () => {
    const universe = createUniverse(SYSTEMS, HOME.id);
    const goliath = universe.current.places.find((p) => p.id === 'goliath')!;
    expect(goliath.hasLand).toBe(false);
    expect(surfaceBelow(universe, goliath)).toBeNull();
  });

  it('brings the ship out under power, with everything it carries', () => {
    const { universe, world } = overHaven();
    expect(world.ground).not.toBeNull();
    expect(world.ship.engineCut).toBe(false);
    expect(altitude(world.ground!, world.ship.position)).toBeGreaterThan(1000);
    expect(world.pilot).toBe(universe.worlds.get(HOME.id)!.pilot);
    expect(systemNow(universe)).toBe(HOME);
  });
});

describe('trees and rocks', () => {
  const plots = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];
  const standing = (ground: ReturnType<typeof createGround>): Prop[] => plots.flatMap((x) => plots.flatMap((z) => ground.scenery(x, z)));
  const lands = LANDS.map((l) => ({ ...l, ground: createGround(surfaceOf(l.system, l.planet).ground!) }));

  it.each(lands)('stand on $name, out of the sea, and the same every time', ({ ground }) => {
    const props = standing(ground);
    expect(props.length).toBeGreaterThan(50);
    // Whatever people built has parts that stand on each other.
    for (const p of props.filter((x) => !x.tint)) expect(p.foot.y).toBeCloseTo(ground.height(p.foot.x, p.foot.z) - 3, 6);
    // Only the poles of the lamps may stand in the water.
    const isPole = (p: Prop): boolean => p.wide === 1.5 && p.tall === 30;
    expect(Math.min(...props.filter((p) => !isPole(p)).map((p) => p.foot.y))).toBeGreaterThan(0);
    expect(Math.min(...props.map((p) => p.foot.y))).toBeGreaterThanOrEqual(-4);
    expect(Math.max(...props.map((p) => p.tall))).toBeLessThan(125);
    expect(createGround(ground.def).scenery(1, 2)).toEqual(ground.scenery(1, 2));
  });

  it.each(lands)('leave room for whatever was built on $name', ({ ground }) => {
    for (const pad of ground.def.pads) {
      const [px, pz] = [Math.floor(pad.x / PLOT), Math.floor(pad.z / PLOT)];
      const near = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => ground.scenery(px + i, pz + j)));
      for (const p of near) expect(Math.hypot(p.foot.x - pad.x, p.foot.z - pad.z)).toBeGreaterThan(pad.radius);
    }
  });

  /** The biggest thing on the first planet that has some of the kind, and a ship flying level at the middle of it. */
  // One that grew there. Whatever people built has more on top of it.
  const meet = (tree: boolean) => {
    const { ground } = lands.find((l) => standing(l.ground).some((p) => p.tree === tree && !p.tint))!;
    const prop = standing(ground).filter((p) => p.tree === tree && !p.tint).sort((a, b) => b.tall - a.tall)[0]!;
    const height = Math.min(prop.tall * 0.4, 30);
    const mover = { position: add(prop.foot, vec(-prop.wide - 60, height, 0)), velocity: vec(340, 0, 0) };
    return { ground, prop, mover };
  };
  const fly = (ground: ReturnType<typeof createGround>, mover: { position: Vec3; velocity: Vec3 }): number => {
    let worst = 0;
    for (let i = 0; i < 40; i++) {
      mover.position = add(mover.position, scale(mover.velocity, 1 / 60));
      worst = Math.max(worst, brush(ground, mover));
    }
    return worst;
  };

  it('throw a ship aside: a tree lets it over, a rock takes most of its speed', () => {
    const [tree, rock] = [meet(true), meet(false)];
    expect(fly(tree.ground, tree.mover)).toBeGreaterThan(50);
    expect(tree.mover.velocity.y).toBeGreaterThan(20);
    expect(length(tree.mover.velocity)).toBeGreaterThan(200);
    expect(fly(rock.ground, rock.mover)).toBeGreaterThan(200);
    expect(length(rock.mover.velocity)).toBeLessThan(220);
  });

  it('never let a ship through the middle, from any side or height', () => {
    const { ground, prop } = meet(false);
    for (let turn = 0; turn < 12; turn++) {
      const way = vec(Math.cos(turn * 0.52), 0, Math.sin(turn * 0.52));
      for (const up of [0.1, 0.4, 0.7]) {
        const mover = { position: add(add(prop.foot, scale(way, -120)), vec(0, prop.tall * up, 0)), velocity: scale(way, 700) };
        for (let i = 0; i < 40; i++) {
          mover.position = add(mover.position, scale(mover.velocity, 1 / 60));
          brush(ground, mover);
          const at = Math.max(0, (mover.position.y - prop.foot.y) / prop.tall);
          const range = Math.hypot(mover.position.x - prop.foot.x - prop.lean * at, mover.position.z - prop.foot.z - prop.lean * 0.4 * at);
          if (at < 1) expect(range).toBeGreaterThan(prop.wide * (1 + (prop.top - 1) * at) * 0.6);
        }
      }
    }
  });

  it('take no notice of ships well above them', () => {
    const { ground, prop } = meet(false);
    const mover = { position: add(prop.foot, vec(0, prop.tall + 20, 0)), velocity: vec(340, 0, 0) };
    expect(brush(ground, mover)).toBe(0);
    expect(mover.velocity).toEqual(vec(340, 0, 0));
  });

  it.each([[true, 'crashed'], [false, null]])('with the engine cut: %s', (cut, outcome) => {
    const { world } = overHaven();
    const prop = standing(world.ground!).sort((a, b) => b.tall - a.tall)[0]!;
    world.ship.position = add(prop.foot, vec(-prop.wide - 70, 22, 0));
    world.ship.velocity = vec(340, 0, 0);
    point(world, vec(1, 0, 0));
    if (cut) step(world, { toggleEngineCut: true });
    const seen = types(run(world, 0.6));
    if (outcome) expect(seen).toContain(outcome);
    else expect(seen).not.toContain('player-destroyed');
  });
});

describe('flying over the ground', () => {
  it('is safe under power, even straight into it', () => {
    const { world } = overHaven();
    const events = run(world, 25, (w) => {
      point(w, vec(0.3, -1, 0.3));
      expect(altitude(w.ground!, w.ship.position)).toBeGreaterThanOrEqual(CUSHION - 0.01);
      return { throttleChange: 1, thruster: true };
    });
    expect(types(events)).not.toContain('player-destroyed');
  });

  it('ends in a crash with the engine cut', () => {
    const { world } = overHaven();
    step(world, { toggleEngineCut: true });
    const events = run(world, 20);
    expect(types(events)).toContain('crashed');
    expect(types(events)).toContain('player-destroyed');
    // And a new ship comes in over the same planet.
    run(world, 5);
    expect(world.relaunchIn).toBeLessThanOrEqual(0);
    expect(altitude(world.ground!, world.ship.position)).toBeGreaterThan(1000);
  });

  it('can be saved by starting the engine again', () => {
    const { world } = overHaven();
    point(world, vec(0, 0, 1));
    step(world, { toggleEngineCut: true });
    run(world, 5);
    expect(world.ship.velocity.y).toBeLessThan(-150);
    step(world, { toggleEngineCut: true });
    expect(types(run(world, 5))).not.toContain('crashed');
    expect(world.ship.velocity.y).toBeGreaterThan(-20);
  });

  it('keeps enemies out of the ground while they fight', () => {
    const { universe } = overHaven();
    const world = createWorld(universe.current.def, S);
    const lair = world.raiders[0]!.position;
    world.ship.position = add(lair, vec(0, 200, -900));
    let shots = 0;
    run(world, 40, (w) => {
      const prey = w.raiders.find((r) => r.alive);
      if (prey) point(w, sub(prey.position, w.ship.position));
      shots += w.bolts.length;
      for (const r of w.raiders) if (r.alive) expect(altitude(w.ground!, r.position)).toBeGreaterThan(0);
      return { fireLaser: true };
    });
    expect(shots).toBeGreaterThan(0);
  });

  it('is slower than in space', () => {
    const { world } = overHaven();
    point(world, vec(0, 0.05, 1));
    run(world, 6, () => ({ throttleChange: 1 }));
    expect(length(world.ship.velocity)).toBeLessThan(S.maxSpeed * 0.8);
  });

  it('lets the autopilot fly to town without touching the hills', () => {
    const { world } = overHaven();
    let first = true;
    const events = run(world, 90, () => {
      const autopilot = first ? 'landfall' : null;
      first = false;
      return { autopilot };
    });
    expect(events.some((e) => e.type === 'autopilot' && e.status === 'arrived')).toBe(true);
    run(world, 1, () => ({ dock: true }));
    expect(world.docked?.id).toBe('landfall');
  });
});

describe('going back up', () => {
  it('takes a warp drive or a long climb', () => {
    const warping = overHaven().world;
    let first = true;
    expect(types(run(warping, 5, () => { const toggleWarp = first; first = false; return { toggleWarp }; }))).toContain('skyward');
    const climbing = overHaven().world;
    expect(types(run(climbing, 30, (w) => { point(w, vec(0.01, 1, 0)); return { throttleChange: 1, thruster: true }; }))).toContain('skyward');
  });

  it.each(LANDS)('from $name comes out clear of everything, facing away', ({ system, planet }) => {
    const universe = createUniverse(SYSTEMS, system.id);
    const place = universe.current.places.find((p) => p.id === planet.id)!;
    for (const way of [vec(0, 0, 1), vec(1, 0, 0), vec(0, 1, 0), vec(-0.6, -0.8, 0)]) {
      universe.current.ship.position = add(place.position, scale(way, place.radius + 300));
      descend(universe, surfaceBelow(universe, place)!);
      const world = ascend(universe);
      expect(world.def.id).toBe(system.id);
      expect(distance(world.ship.position, place.position)).toBeGreaterThan(place.gravityRadius);
      expect(dot(rotate(world.ship.orientation, vec(0, 0, 1)), sub(world.ship.position, place.position))).toBeGreaterThan(0);
      expect(world.places.filter((p) => p.kind !== 'sphere' && distance(p.position, world.ship.position) < p.radius + 200)).toEqual([]);
    }
  });

  it('is where the next visit starts, with the surface still on the charts', () => {
    const { universe, world } = overHaven();
    world.places.find((p) => p.id === 'landfall')!.charted = true;
    const saved = progressOf(universe.worlds.values(), world, null);
    expect(saved.system).toBe(HOME.id);
    const again = createUniverse(SYSTEMS, HOME.id, saved);
    const haven = again.current.places.find((p) => p.id === 'haven')!;
    expect(descend(again, surfaceBelow(again, haven)!).places.find((p) => p.id === 'landfall')!.charted).toBe(true);
  });
});

describe('planet files', () => {
  const broken = (change: (land: NonNullable<(typeof HOME.planets)[number]['land']>, planet: (typeof HOME.planets)[number]) => void): string => {
    const def = structuredClone(HOME);
    const haven = def.planets.find((p) => p.id === 'haven')!;
    change(haven.land!, haven);
    try {
      parseSystem(def);
      return '';
    } catch (error) {
      return (error as SystemFileError).problems.join('\n');
    }
  };

  it('are checked like everything else', () => {
    expect(broken((land) => { land.raiders[0]!.position = [0, 500, -7000]; })).toMatch(/on haven: cloud-rustlers/);
    expect(broken((land) => { land.derelicts[0]!.position = [100, 200, 0]; })).toMatch(/on haven: .*overlap/);
    expect(broken((_, planet) => { planet.kind = 'gas'; })).toMatch(/nobody can land on a gas planet/);
  });
});
