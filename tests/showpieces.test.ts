import { describe, expect, it } from 'vitest';
import { carveOf, isReachable, mouthsOf } from '../src/sim/carved';
import { parseSystem } from '../src/sim/system';
import { add, distance, dot, length, lookRotation, normalize, rotate, scale, sub, vec } from '../src/sim/math';
import { TRAIN_SPEED, carsOf } from '../src/sim/trains';
import { cube, cubeHalf } from '../src/sim/shapes';
import { heatAt } from '../src/sim/heat';
import { LAMP, isBeating, shineOf, tapOf } from '../src/sim/stars';
import { SLIP, slipAt, swellAt } from '../src/sim/slip';
import { damageTarget } from '../src/sim/combat';
import { chartedIn } from '../src/sim/galaxy';
import { SCAN_RANGE } from '../src/sim/scanner';
import { insideSolid } from '../src/sim/solids';
import { WATER_SPEED, WHALE, whaleAt } from '../src/sim/seas';
import { loudness } from '../src/sim/worms';
import { createUniverse, jump, rebuild } from '../src/sim/travel';
import { HULK_STEP, ROCK_VARIANTS, type World, type WorldEvent, createWorld, knownPlaces } from '../src/sim/world';
import { STARTER_SHIP } from '../src/sim/ship';
import { labelOf } from '../src/ui/hud';
import { answer, deliver, nodesOf, stepStories, talesOf, topicsAt } from '../src/sim/stories';
import { SHAPE_COLOURS, starterLoadout, statsFor } from '../src/sim/parts';
import { levelWith } from '../src/sim/factions';
import { createGroup } from '../src/sim/raiders';
import { FIGURE_STARS } from '../src/sim/figures';
import { repaint, reshape } from '../src/sim/market';
import { load, placeOf, step, systems } from './routes';

const named = (id: string) => systems.find((s) => s.id === id)!;

describe('a field of dead warships', () => {
  it('is made of whole ships, bow to stern, that stay in the field and out of each other', () => {
    const def = named('armistice');
    const world = load(def);
    for (const field of def.fields) {
      const pieces = world.rocks.get(field.id)!;
      expect(pieces.length % ROCK_VARIANTS).toBe(0);
      const ships = Array.from({ length: pieces.length / ROCK_VARIANTS }, (_, i) => pieces.slice(i * ROCK_VARIANTS, (i + 1) * ROCK_VARIANTS));
      for (const ship of ships) {
        expect(ship.map((p) => p.variant)).toEqual([0, 1, 2, 3]);
        for (const p of ship) expect(length(p.position)).toBeLessThan(field.radius * 1.15);
        expect(distance(ship[0]!.position, ship[1]!.position)).toBeCloseTo(ship[0]!.radius * HULK_STEP, 3);
        expect(distance(ship[1]!.position, ship[2]!.position)).toBeLessThan(ship[0]!.radius * 4);
      }
    }
  });
});

describe('a broken planet', () => {
  const def = named('the-pieces');
  const carve = carveOf(def.planets.find((p) => p.id === 'hearth')!)!;

  it('has pieces to hit, gaps to fly through and a core in the middle', () => {
    expect(carve.free(vec())).toBeLessThan(0);
    const mouths = mouthsOf(carve);
    expect(mouths.length).toBeGreaterThan(5);
    for (const { path, bore } of carve.tunnels) for (const p of path) expect(carve.free(p)).toBeGreaterThan(bore * 0.7);
    // Most of it is still there.
    const spots = Array.from({ length: 500 }, (_, i) => {
      const y = 1 - (i + 0.5) / 250;
      const ring = Math.sqrt(1 - y * y);
      return scale(vec(Math.cos(i * 2.4) * ring, y, Math.sin(i * 2.4) * ring), carve.reach * 0.7);
    });
    const solid = spots.filter((p) => carve.free(p) < 0).length / spots.length;
    expect(solid).toBeGreaterThan(0.5);
    expect(solid).toBeLessThan(0.9);
  });

  it('burns only close to the core', () => {
    const hearth = placeOf(load(def), 'hearth');
    const way = normalize(carve.tunnels.find((t) => t.path.length === 2)!.path[0]!);
    const heatAt = (far: number) => {
      const w = load(def);
      w.ship.position = add(hearth.position, scale(way, far));
      const before = w.defences.shield + w.defences.hull;
      for (let i = 0; i < 60; i++) { w.ship.position = add(hearth.position, scale(way, far)); w.ship.velocity = vec(); step(w); }
      return before - (w.defences.shield + w.defences.hull);
    };
    expect(heatAt(9000)).toBeLessThanOrEqual(0);
    expect(heatAt(2600 + 25)).toBeGreaterThan(0);
  });
});

describe('a cube planet', () => {
  it('is flat on the sides, and reaches furthest at the corners', () => {
    const carve = cube(6000);
    const half = cubeHalf(6000);
    expect(Math.abs(carve.free(vec(half, 0, 0)))).toBeLessThan(1);
    expect(carve.free(vec(half, half * 0.8, 0))).toBeCloseTo(carve.free(vec(half, 0, 0)), 3);
    expect(carve.free(scale(normalize(vec(1, 1, 1)), 6001))).toBeGreaterThan(0);
    expect(carve.free(scale(normalize(vec(1, 1, 1)), 5700))).toBeLessThan(60);
  });
});

describe('a sun with a switch', () => {
  it('goes off and on again, and takes its heat with it', () => {
    const def = named('welcome-home');
    const world = load(def);
    const close = () => {
      world.ship.position = vec(0, 0, def.star.radius + 300);
      world.ship.velocity = vec();
    };
    const seen: boolean[] = [];
    let burnt = 0;
    for (let i = 0; i < 60 * (LAMP.on + LAMP.off + 5); i++) {
      // Only go near while it is off.
      if (world.shine === 0) close();
      else world.ship.position = vec(0, 40_000, 0);
      const before = world.defences.hull + world.defences.shield;
      for (const event of step(world)) if (event.type === 'lamp') seen.push(event.on);
      if (world.shine === 0) burnt += Math.max(0, before - world.defences.hull - world.defences.shield);
    }
    expect(seen).toEqual([false, true]);
    expect(burnt).toBe(0);
    close();
    expect(heatAt(world, world.ship.position)).toBeGreaterThan(0.5);
  });

  it('leaves every other star alone', () => {
    for (const { star } of systems) if (star.look !== 'lamp' && !isBeating(star)) for (const t of [0, 90, 1000]) expect(shineOf(star, t)).toBe(star.look === 'dead' ? 0 : 1);
  });
});

describe('a station that is always being rebuilt', () => {
  it('is a different shape each time, and stays on the charts', () => {
    const def = named('welcome-home');
    let last = def;
    let n = 0;
    const roll = () => (n = (n * 7 + 3) % 11) / 11;
    for (let i = 0; i < 20; i++) {
      const next = rebuild(def, roll, last);
      next.stations.forEach((s, k) => expect(s.design).not.toBe(last.stations[k]!.design));
      last = next;
    }
    const other = named('the-pieces');
    expect(rebuild(other, roll)).toBe(other);

    const universe = createUniverse(systems, 'the-narrows', null, [], () => 0.99);
    const [inn, out] = [def.wormholes.find((w) => w.id === 'front-door')!, named('the-narrows').wormholes.find((w) => w.id === 'slack-water')!];
    const first = jump(universe, { system: def, wormhole: inn });
    placeOf(first, 'reception').charted = true;
    jump(universe, { system: named('the-narrows'), wormhole: out });
    const second = jump(universe, { system: def, wormhole: inn });
    expect(placeOf(second, 'reception').charted).toBe(true);
    expect(second.def.stations[0]!.design).not.toBe(first.def.stations[0]!.design);
  });
});

describe('a toy train', () => {
  const def = named('the-toy-box');

  it('stays on its track, with every truck the right way up', () => {
    const world = load(def);
    const train = world.trains[0]!;
    for (let i = 0; i < 60 * 30; i++) step(world);
    expect(train.angle).toBeCloseTo((TRAIN_SPEED * 30) / train.def.radius, 3);
    for (const { position, orientation, way } of carsOf(train)) {
      expect(distance(position, train.centre)).toBeCloseTo(train.def.radius, 2);
      expect(dot(sub(position, train.centre), train.up)).toBeCloseTo(0, 3);
      expect(distance(rotate(orientation, vec(0, 0, 1)), way)).toBeLessThan(1e-6);
      expect(distance(rotate(orientation, vec(0, 1, 0)), train.up)).toBeLessThan(1e-6);
    }
  });

  it('throws a parcel to whoever keeps up with it, and no more for a while', () => {
    const world = load(def);
    const train = world.trains[0]!;
    const phases: string[] = [];
    for (let i = 0; i < 60 * 20; i++) {
      const { position, way } = carsOf(train)[2]!;
      world.ship.position = add(position, scale(train.up, 500));
      world.ship.velocity = scale(way, TRAIN_SPEED);
      world.ship.engineCut = true;
      for (const e of step(world)) if (e.type === 'train') phases.push(e.phase);
    }
    expect(phases).toEqual(['noticed', 'parcel']);
    expect(world.crates.filter((c) => c.stowedIn === null).length).toBe(1);
  });

  it('is solid, and so is the track', () => {
    const world = load(def);
    const train = world.trains[0]!;
    const { position } = carsOf(train)[3]!;
    expect(insideSolid(world, position)).toBe(true);
    world.ship.position = add(position, scale(train.up, 400));
    world.ship.velocity = scale(train.up, -300);
    world.ship.engineCut = true;
    for (let i = 0; i < 60 * 4; i++) {
      step(world);
      expect(insideSolid(world, world.ship.position)).toBe(false);
    }
  });
});

describe('the Sleeper', () => {
  const def = named('the-sleeper');

  it('has a heart that beats twice and rests, and never goes out', () => {
    const shine = Array.from({ length: 260 }, (_, i) => shineOf(def.star, i / 100));
    expect(Math.min(...shine)).toBeGreaterThan(0.7);
    expect(Math.max(...shine)).toBeLessThanOrEqual(1);
    const peaks = shine.filter((s, i) => i > 0 && i < 259 && s > shine[i - 1]! && s >= shine[i + 1]!);
    expect(peaks.length).toBe(2);
    const world = load(def);
    let beats = 0;
    for (let i = 0; i < 60 * 13; i++) beats += step(world).filter((e) => e.type === 'heartbeat').length;
    expect(beats).toBe(5);
  });

  it('leaves room between its teeth, which are whole', () => {
    const world = load(def);
    const field = def.fields.find((f) => f.kind === 'teeth')!;
    const teeth = world.rocks.get(field.id)!;
    expect(teeth.length).toBe(field.count);
    for (let i = 0; i < teeth.length; i += 4) {
      for (const n of [1, 2, 3]) expect(distance(teeth[i + n]!.position, teeth[i + n - 1]!.position)).toBeLessThan(teeth[i + n]!.radius + teeth[i + n - 1]!.radius);
    }
    // Straight down the middle, a ship has plenty of space.
    for (const { position, radius } of teeth) expect(Math.hypot(position.y, position.z) - radius).toBeGreaterThan(600);
  });
});

describe('a star that is being drained', () => {
  const def = named('half-light');
  const story = 'half-light/daylight-robbery';
  const at = (step: string, done = false): World => {
    const world = load(def);
    world.pilot.stories[story] = { step, count: 0, done };
    return world;
  };
  const star = (world: World) => world.places.find((p) => p.id === def.star.id)!;

  it('shrinks as the story goes on, before the eyes of the pilot', () => {
    const world = at('moths');
    expect(star(world).radius).toBe(def.star.radius);
    const events = step(world);
    expect(events).toContainEqual({ type: 'tap', growing: false });
    const { heatRadius } = star(world);
    for (let i = 0; i < 60 * 20; i++) step(world);
    expect(star(world).radius).toBeCloseTo(def.star.radius * 0.72, 0);
    expect(star(world).heatRadius).toBeLessThan(heatRadius);
    expect(world.shine).toBeLessThan(0.85);
  });

  it('ends up the way the pilot chose, for good', () => {
    for (const [ending, left, runs] of [['shut', 1, false], ['share', 0.8, true], ['finish', 0.3, false]] as const) {
      for (const done of [false, true]) expect(tapOf(def, { [story]: { step: ending, count: 0, done } })).toEqual({ left, runs });
    }
    expect(tapOf(def, {})).toEqual({ left: 1, runs: true });
  });

  it('has a stream that burns until the machine stops', () => {
    const world = load(def);
    const between = vec(0, 19_000, 0);
    expect(heatAt(world, between)).toBe(1);
    expect(heatAt(world, add(between, vec(2000, 0, 0)))).toBe(0);
    world.tap!.runs = false;
    expect(heatAt(world, between)).toBe(0);
  });
});

describe('a star that was stopped while it blew up', () => {
  const def = named('the-long-second');
  const star = (world: World) => world.places.find((p) => p.id === def.star.id)!;

  it('has gaps all through it, wide enough to fly', () => {
    const carve = carveOf(def.star)!;
    const mouths = mouthsOf(carve);
    expect(mouths.length).toBeGreaterThan(12);
    expect(Math.min(...carve.tunnels.map((t) => t.bore))).toBeGreaterThan(250);
    expect(isReachable(carve, vec(...def.stations.find((s) => s.id === 'the-pause')!.position))).toBe(true);
  });

  it('gives a warning, moves for a few seconds, and moves back the next time', () => {
    const world = load(def);
    const still = star(world).carve!.reach;
    const seen: { at: number; phase: string }[] = [];
    let last = still;
    let fastest = 0;
    for (let i = 0; i < 60 * SLIP.every * 2; i++) {
      for (const e of step(world)) if (e.type === 'slip') seen.push({ at: Math.round(world.time), phase: e.phase });
      const { reach } = star(world).carve!;
      if (slipAt(world.time) === null) expect([1, 1 + SLIP.swell]).toContain(world.swell);
      fastest = Math.max(fastest, Math.abs(reach - last) * 60);
      last = reach;
    }
    const start = SLIP.every - SLIP.lasts;
    expect(seen).toEqual([0, SLIP.every].flatMap((t) => [{ at: t + start - SLIP.warning, phase: 'soon' }, { at: t + start, phase: 'now' }]));
    expect(swellAt(SLIP.every + 1)).toBeCloseTo(1 + SLIP.swell);
    expect(star(world).carve!.reach).toBeCloseTo(still, 3);
    // Slow enough for a ship to get out of the way.
    expect(fastest).toBeLessThan(400);
  });

  it('never moves its walls on to anybody who lives or flies there', () => {
    const carve = carveOf(def.star)!;
    for (const by of [1, 1 + SLIP.swell]) {
      for (const at of [...def.stations, ...def.raiders].map((x) => vec(...x.position))) expect(carve.free(scale(at, 1 / by)) * by).toBeGreaterThan(420);
    }
  });

  it('pushes a ship along, and burns it, but never swallows it', () => {
    const world = load(def);
    const carve = carveOf(def.star)!;
    // Just outside the top of a cloud, when time is about to slip.
    const way = normalize(vec(0.1, 1, 0.1));
    let far = 21_000;
    while (carve.free(scale(way, far)) > 60) far -= 10;
    world.ship.position = scale(way, far);
    world.time = SLIP.every - SLIP.lasts - 0.1;
    let burnt = false;
    for (let i = 0; i < 60 * 5; i++) {
      burnt = step(world).some((e) => e.type === 'scorched') || burnt;
      if (world.relaunchIn > 0) break;
      expect(star(world).carve!.free(world.ship.position)).toBeGreaterThan(0);
    }
    expect(burnt).toBe(true);
  });
});

describe('a hall of mirrors', () => {
  const def = named('second-glance');
  const images = (world: World) => world.places.filter((p) => p.image);

  it('has reflections that look like the real thing until they are scanned', () => {
    const world = load(def);
    for (const p of images(world)) {
      const real = placeOf(world, p.image!.of);
      expect([p.radius, labelOf(p), p.image!.pull]).toEqual([real.radius, labelOf(real), real.gravityRadius]);
      expect(knownPlaces(world)).toContain(p);
    }
    const near = images(world).filter((p) => distance(p.position, world.ship.position) - p.radius < SCAN_RANGE);
    expect(near.length).toBeGreaterThan(0);
    const seen = step(world, { scan: true }).find((e) => e.type === 'image');
    expect(seen?.type === 'image' && [...seen.places].sort((a, b) => a.id.localeCompare(b.id))).toEqual([...near].sort((a, b) => a.id.localeCompare(b.id)));
    for (const p of images(world)) expect(knownPlaces(world).includes(p)).toBe(!near.includes(p));
  });

  it('lets ships fly straight through a reflection, which gives it away', () => {
    const world = load(def);
    const p = images(world).find((x) => x.image!.kind === 'planet')!;
    expect(insideSolid(world, p.position)).toBe(false);
    world.ship.position = add(p.position, vec(p.radius + 200, 0, 0));
    world.ship.velocity = vec(-300, 0, 0);
    world.ship.engineCut = true;
    const events = Array.from({ length: 240 }, () => step(world)).flat();
    expect(events.filter((e) => e.type === 'image')).toHaveLength(1);
    expect(events.some((e) => e.type === 'charted' && e.place === p)).toBe(false);
    expect(distance(world.ship.position, p.position)).toBeLessThan(p.radius);
    expect(world.ship.velocity.x).toBeLessThan(-50);
  });

  it('gives no heat from a sun that is not there', () => {
    const world = load(def);
    const p = images(world).find((x) => x.image!.kind === 'star')!;
    expect(heatAt(world, p.position)).toBe(0);
    expect(heatAt(world, placeOf(world, def.star.id).position)).toBe(1);
  });

  it('counts only real places as charted', () => {
    const universe = createUniverse(systems, def.id);
    const before = chartedIn(universe, def);
    for (const p of images(universe.current)) p.charted = true;
    expect(chartedIn(universe, def)).toEqual(before);
    expect(before.total).toBe(1 + def.planets.length + def.stations.length + def.fields.length + def.wormholes.length);
  });

  it('has bandits that are only light: they do no harm, and break when shot or scanned', () => {
    const world = createWorld(def, STARTER_SHIP);
    const groups = def.raiders.filter((r) => r.images > 0);
    expect(world.raiders.filter((r) => r.image)).toHaveLength(groups.reduce((sum, r) => sum + r.images, 0));
    expect(world.raiders.filter((r) => !r.image)).toHaveLength(def.raiders.reduce((sum, r) => sum + r.count, 0));
    const fake = world.raiders.find((r) => r.image)!;
    const { credits } = world.pilot;
    const events: WorldEvent[] = [];
    damageTarget(world, fake, 1, events);
    expect([fake.alive, events.map((e) => e.type), world.pilot.credits, world.crates.length]).toEqual([false, ['shatter'], credits, 0]);

    // Surrounded by nothing but reflections, nobody gets hurt.
    world.raiders = world.raiders.filter((r) => r.image && r.groupId === 'doubles-one' && r.alive);
    expect(world.raiders.length).toBeGreaterThan(2);
    world.ship.position = add(world.raiders[0]!.position, vec(0, 0, 900));
    let shots = 0;
    for (let i = 0; i < 60 * 25; i++) shots += step(world).filter((e) => e.type === 'shot' && e.from === 'raider').length;
    expect(shots).toBeGreaterThan(5);
    expect([world.defences.shield, world.defences.hull]).toEqual([STARTER_SHIP.shield, STARTER_SHIP.hull]);
    const seen = step(world, { scan: true }).find((e) => e.type === 'image');
    expect(seen?.type === 'image' && seen.ships).toBeGreaterThan(2);
    expect(world.raiders.some((r) => r.alive)).toBe(false);
  });
});

describe('a sea with no planet', () => {
  const def = named('the-deep-end');
  const pool = def.clouds.find((c) => c.made === 'water')!;
  const dive = (down: number): World => {
    const world = load(def);
    world.ship.position = add(placeOf(world, pool.id).position, vec(0, pool.radius - down, 0));
    return world;
  };
  const speed = (world: World): number => length(world.ship.velocity);

  it('slows ships down, and stops the warp drive', () => {
    const world = dive(3000);
    world.ship.orientation = lookRotation(vec(1, 0, 0.01));
    world.ship.throttle = 1;
    const events = Array.from({ length: 60 * 12 }, () => step(world)).flat();
    expect(events.some((e) => e.type === 'cloud' && e.inside && e.place.water)).toBe(true);
    expect(speed(world)).toBeGreaterThan(STARTER_SHIP.maxSpeed * WATER_SPEED * 0.9);
    expect(speed(world)).toBeLessThan(STARTER_SHIP.maxSpeed * WATER_SPEED * 1.02);
    expect(step(world, { toggleWarp: true }).some((e) => e.type === 'ship' && e.event === 'warp-blocked')).toBe(true);
  });

  it('takes the speed off a ship that dives in, and brings one that drifts to a stop', () => {
    const world = dive(-200);
    world.ship.velocity = vec(0, -4500, 0);
    world.ship.engineCut = true;
    for (let i = 0; i < 60 * 4; i++) step(world);
    expect(world.cloud?.id).toBe(pool.id);
    expect(speed(world)).toBeLessThan(400);
    for (let i = 0; i < 60 * 14; i++) step(world);
    expect(speed(world)).toBeLessThan(15);
    expect(loudness(world, [])).toBe(0);
  });

  it('has whales that swim well clear of everything, sing, and cannot be flown through', () => {
    const world = dive(500);
    for (let i = 0; i < pool.whales; i++) {
      for (let t = 0; t < 2000; t += 25) {
        const at = whaleAt(pool, i, t);
        expect(distance(at, placeOf(world, pool.id).position)).toBeLessThan(pool.radius - WHALE.long);
        for (const p of world.places) if (p.cloud === pool.id) expect(distance(at, p.position)).toBeGreaterThan(p.radius + WHALE.long / 2);
      }
    }
    world.ship.position = add(whaleAt(pool, 0, world.time), vec(0, 40, 0));
    const events = Array.from({ length: 60 * 20 }, () => step(world)).flat();
    const songs = events.filter((e) => e.type === 'whale-song');
    expect(songs.length).toBeGreaterThan(0);
    expect(songs.filter((e) => e.type === 'whale-song' && e.first)).toHaveLength(1);
    expect(distance(world.ship.position, whaleAt(pool, 0, world.time))).toBeGreaterThan(WHALE.thick * 0.8);
    expect(world.defences.hull).toBe(STARTER_SHIP.hull);
  });

  it('hides an eel that loses a ship as soon as it goes quiet', () => {
    const world = createWorld(def, STARTER_SHIP);
    const eel = world.worms[0]!;
    expect(eel.def.look).toBe('eel');
    expect(eel.field.cloud).toBe(pool.id);
    world.ship.position = add(eel.position, vec(0, 1700, 0));
    world.ship.throttle = 1;
    for (let i = 0; i < 30; i++) step(world);
    expect(eel.hunting).toBe(true);
    world.ship.engineCut = true;
    world.ship.position = add(eel.position, vec(0, 2600, 0));
    for (let i = 0; i < 60 * 14 && eel.hunting; i++) step(world);
    expect(eel.hunting).toBe(false);
    expect(world.swallowedBy).toBe(null);
  });

  it('is only for water: plasma stays small, and has no whales', () => {
    const plasma = (change: object): unknown => ({ ...def, clouds: [{ ...pool, made: 'plasma', ...change }] });
    expect(() => parseSystem(plasma({ whales: 0 }))).toThrow('only water');
    expect(() => parseSystem(plasma({ radius: 8000 }))).toThrow('whales need water');
    const { x, y, z } = whaleAt(pool, 0, 0);
    expect(() => parseSystem({ ...def, stations: def.stations.map((s, i) => (i ? { ...s, position: [x, y, z] } : s)) })).toThrow('in the way of the whales');
  });
});

describe('a hidden stadium', () => {
  const def = named('stadium');

  it('has two teams at war, who leave a new pilot alone', () => {
    const [red, blue] = def.factions;
    expect(def.factions).toHaveLength(2);
    expect([red!.rivals, blue!.rivals]).toEqual([[blue!.id], [red!.id]]);
    const world = createWorld(def, STARTER_SHIP);
    world.ship.position = vec(0, 9000, 0);
    const events = Array.from({ length: 60 * 40 }, () => step(world)).flat();
    expect(events.some((e) => e.type === 'under-attack')).toBe(false);
    expect(world.raiders.some((r) => r.foe && r.foe.faction !== r.faction)).toBe(true);
  });

  it('can only be found through a door that is on nobody\'s charts', () => {
    const doors = systems.flatMap((s) => s.wormholes.filter((w) => w.leadsTo?.system === def.id));
    // One from the toys, and one from the middle of everything.
    expect(doors.map((w) => w.hidden)).toEqual([true, true]);
  });
});

describe('a system with a heart for a sun', () => {
  const def = named('youw-velkome');

  it('is behind a door that is on nobody\'s charts, and beats', () => {
    const doors = systems.flatMap((s) => s.wormholes.filter((w) => w.leadsTo?.system === def.id));
    expect(doors.map((w) => w.hidden)).toEqual([true, true]);
    const world = load(def);
    expect(Array.from({ length: 60 * 6 }, () => step(world)).flat().filter((e) => e.type === 'heartbeat').length).toBeGreaterThan(1);
  });

  it('is won by pinging the knee, and then zipping the face', () => {
    const world = load(def);
    world.tales = talesOf(systems);
    const key = `${def.id}/${def.stories[0]!.id}`;
    const now = () => world.pilot.stories[key]?.step;
    /** Says the first thing that moves the talk on, until it is over. */
    const talk = (station: string): void => {
      const topic = topicsAt(world, station).find((t) => t.kind === 'story' && t.tale.key === key)!;
      let at: ReturnType<typeof answer> = nodesOf(topic)[0]!;
      for (let n = 0; at && n < 20; n++) at = answer(world, topic, at.choices[0]!, []);
    };
    const beside = (id: string, gap: number, speed: number): void => {
      const place = placeOf(world, id);
      world.ship.position = add(place.position, vec(0, 0, -(place.radius + gap)));
      world.ship.velocity = vec(speed, 0, 0);
      world.ship.engineCut = true;
    };
    talk('the-good-chair');
    talk('the-kitchen');
    expect(now()).toBe('ping');
    beside('the-knee', 9000, 0);
    step(world, { scan: true });
    expect(now()).toBe('ping');
    beside('the-knee', 3000, 0);
    step(world);
    expect(now()).toBe('ping');
    world.scanCooldown = 0;
    step(world, { scan: true });
    expect(now()).toBe('zip');
    beside('the-face', 900, 200);
    step(world);
    expect(now()).toBe('zip');
    beside('the-face', 900, 900);
    step(world);
    expect(now()).toBe('won');
    talk('the-kitchen');
    talk('the-good-chair');
    expect(world.pilot.stories[key]!.done).toBe(true);
    expect(world.pilot.parts).toEqual(expect.arrayContaining(['lasers-feisty', 'engine-feisty']));
    expect(reshape(world, 'sweetheart')).toBe(true);
    expect(world.pilot.loadout.shape).toBe('sweetheart');
    // It comes in its own paint, and each shape remembers how it was painted.
    expect(world.pilot.loadout.colours).toEqual(SHAPE_COLOURS.sweetheart);
    repaint(world, 'hull', '#123456');
    reshape(world, 'standard');
    expect(world.pilot.loadout.colours).toEqual(SHAPE_COLOURS.standard);
    reshape(world, 'sweetheart');
    expect(world.pilot.loadout.colours).toEqual({ ...SHAPE_COLOURS.sweetheart, hull: '#123456' });
  });

  it('gives parts that are quick and cross, and cost half of the shield and hull, once', () => {
    const fitted = (parts: object) => statsFor({ ...starterLoadout(), parts: { ...starterLoadout().parts, ...parts } });
    const [plain, best] = [fitted({}), fitted({ engine: 'engine-colossus' })];
    const [lasers, engine, both] = [fitted({ lasers: 'lasers-feisty' }), fitted({ engine: 'engine-feisty' }), fitted({ lasers: 'lasers-feisty', engine: 'engine-feisty' })];
    for (const s of [lasers, engine, both]) expect([s.shield, s.hull]).toEqual([plain.shield / 2, plain.hull / 2]);
    expect(engine.maxSpeed).toBeCloseTo(best.maxSpeed * 1.25);
    expect(engine.warpSpeed).toBeCloseTo(best.warpSpeed * 1.25);
    expect(lasers.laser.interval).toBeLessThan(plain.laser.interval * 0.6);
    // Less power for every second of firing, and far more damage.
    expect(lasers.laser.power / lasers.laser.interval).toBeLessThan(plain.laser.power / plain.laser.interval);
    expect(lasers.laser.damage / lasers.laser.interval).toBeGreaterThan(fitted({ lasers: 'lasers-lance' }).laser.damage / plain.laser.interval);
  });

  it('gives a shape to nobody who has not won it', () => {
    expect(reshape(load(def), 'sweetheart')).toBe(false);
  });
});

describe('the little king', () => {
  const def = named('leo');

  it('is one jump from where everybody starts, and on the charts', () => {
    const doors = systems.flatMap((s) => s.wormholes.filter((w) => w.leadsTo?.system === def.id).map((w) => [s.id, w.hidden]));
    expect(doors).toEqual([['first-light', false], ['vrindavan', false]]);
  });

  it('has the whole constellation in its sky', () => {
    const { stars, lines } = FIGURE_STARS[def.sky.figure!];
    expect(stars).toHaveLength(9);
    expect(new Set(lines.flat()).size).toBe(stars.length);
  });

  it('is friendly to somebody who has only just started', () => {
    const pride = def.factions.find((f) => f.id === 'the-pride')!;
    expect(levelWith(load(def), pride)).toBe('friendly');
    expect(def.raiders.some((r) => r.faction === pride.id)).toBe(true);
  });

  it('comes along with a pilot who has looked after him all day', () => {
    const world = load(def);
    world.tales = talesOf(systems);
    const key = `${def.id}/${def.stories[0]!.id}`;
    const now = () => world.pilot.stories[key]?.step;
    const talk = (station: string): void => {
      const topic = topicsAt(world, station).find((t) => t.kind === 'story' && t.tale.key === key)!;
      let at: ReturnType<typeof answer> = nodesOf(topic)[0]!;
      for (let n = 0; at && n < 20; n++) at = answer(world, topic, at.choices[0]!, []);
    };
    const beside = (id: string, gap: number, speed: number): void => {
      const place = placeOf(world, id);
      world.ship.position = add(place.position, vec(0, 0, -(place.radius + gap)));
      world.ship.velocity = vec(speed, 0, 0);
      world.ship.engineCut = true;
    };
    talk('the-big-nap');
    expect(now()).toBe('roar');
    beside('the-scratchings', 3000, 0);
    step(world, { scan: true });
    expect(now()).toBe('hyenas');
    const [hyena] = createGroup({ id: 'lunch-thieves', name: 'Hyena', faction: 'the-cackle', count: 1, position: vec(0, 0, 0) });
    const down = { type: 'raider-destroyed', raider: hyena!, bounty: 50 } as const;
    stepStories(world, [down, down]);
    expect(now()).toBe('safe');
    talk('the-big-nap');
    expect(now()).toBe('race');
    beside('algieba', 900, 900);
    step(world);
    expect(now()).toBe('snack');
    world.hold.food = 2;
    const hungry = topicsAt(world, 'the-big-nap').find((t) => t.kind === 'story' && t.tale.key === key)!;
    expect(deliver(world, hungry, [])).toBe(true);
    expect(world.hold.food ?? 0).toBe(0);
    expect(now()).toBe('nap');
    talk('the-big-nap');
    talk('the-big-nap');
    expect(world.pilot.stories[key]!.done).toBe(true);
    expect(world.pilot.finery).toContain('lion-cub');
  });
});
