import { describe, expect, it } from 'vitest';
import firstLight from '../src/data/first-light.json';
import { type Vec3, distance, dot, identity, length, lookRotation, normalize, rotate, slerp, sub, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S, type ShipState, coastDown, createShip, forwardOf, stepShip } from '../src/sim/ship';
import { SystemFileError, parseSystem } from '../src/sim/system';
import { type World, type WorldEvent, createWorld, gravityAhead, knownPlaces, stepWorld } from '../src/sim/world';

const newShip = (): ShipState => createShip(vec(), identity(), S);
const fly = (ship: ShipState, seconds: number, controls: Partial<Controls> = {}, locked = false, dt = 1 / 60) => {
  const events = [];
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    events.push(...stepShip(ship, { ...NO_CONTROLS, ...controls }, S, locked, dt));
  }
  return events;
};
const tap = (ship: ShipState, controls: Partial<Controls>, locked = false) => fly(ship, 1 / 60, controls, locked);

describe('steering', () => {
  it('turns the way the controls say', () => {
    const right = newShip();
    fly(right, 0.5, { yaw: 1 });
    expect(forwardOf(right).x).toBeGreaterThan(0.2);
    const up = newShip();
    fly(up, 0.5, { pitch: 1 });
    expect(forwardOf(up).y).toBeGreaterThan(0.2);
    const rolled = newShip();
    fly(rolled, 0.3, { roll: 1 });
    expect(rotate(rolled.orientation, vec(1, 0, 0)).y).toBeLessThan(-0.2);
  });

  it('levels the wings when left alone', () => {
    const ship = newShip();
    fly(ship, 0.6, { roll: 1 });
    fly(ship, 8);
    expect(Math.abs(rotate(ship.orientation, vec(1, 0, 0)).y)).toBeLessThan(0.02);
  });

  it('looks at things', () => {
    for (const d of [vec(1, 2, 3), vec(-4, 0.5, -1), vec(0, 0, -1)]) {
      const f = rotate(lookRotation(d), vec(0, 0, 1));
      expect(dot(f, normalize(d))).toBeCloseTo(1, 6);
    }
  });

  it('slerp ends where it should', () => {
    const a = lookRotation(vec(1, 0, 0));
    const b = lookRotation(vec(0, 0, -1));
    expect(slerp(a, b, 0).y).toBeCloseTo(a.y);
    expect(Math.abs(slerp(a, b, 1).y)).toBeCloseTo(Math.abs(b.y));
  });
});

describe('engines and inertia', () => {
  it('reaches the throttle speed and holds it', () => {
    const ship = newShip();
    fly(ship, 8, { throttleChange: 1 });
    expect(length(ship.velocity)).toBeCloseTo(S.maxSpeed, 0);
  });

  it.each([['engine', { throttleChange: 1 }], ['thruster', { thruster: true }]] as const)('goes where it points at once on the %s, at full speed', (_, power) => {
    const ship = newShip();
    fly(ship, 4, power);
    const before = length(ship.velocity);
    for (let i = 0; i < 90; i++) {
      tap(ship, { ...power, yaw: 1 });
      expect(dot(normalize(ship.velocity), forwardOf(ship))).toBeGreaterThan(0.9999);
    }
    expect(length(ship.velocity)).toBeGreaterThan(before * 0.97);
  });

  it('reaches 500 m/s on the engine, 1,000 on the thruster and 5,000 in warp', () => {
    expect([S.maxSpeed, S.thrusterSpeed, S.warpSpeed]).toEqual([500, 1000, 5000]);
  });

  it('drops its old drift the moment the engine comes back on', () => {
    const ship = newShip();
    fly(ship, 4, { thruster: true, throttleChange: 1 });
    tap(ship, { toggleEngineCut: true });
    fly(ship, 2.6, { yaw: 1 });
    expect(dot(normalize(ship.velocity), forwardOf(ship))).toBeLessThan(-0.9);
    tap(ship, { toggleEngineCut: true });
    expect(dot(normalize(ship.velocity), forwardOf(ship))).toBeGreaterThan(0.99);
  });

  it('coasts with the engine cut, whichever way it points', () => {
    const ship = newShip();
    fly(ship, 8, { throttleChange: 1 });
    tap(ship, { toggleEngineCut: true });
    const before = ship.velocity;
    fly(ship, 3, { yaw: 1 });
    expect(distance(ship.velocity, before)).toBeLessThan(1e-6);
  });

  it('runs the thruster dry and makes it recharge before restarting', () => {
    const ship = newShip();
    fly(ship, 5, { thruster: true });
    expect(length(ship.velocity)).toBeGreaterThan(S.thrusterSpeed * 0.99);
    fly(ship, 3, { thruster: true });
    expect(ship.thrusterLockout || ship.thrusterEnergy < 40).toBe(true);
    ship.thrusterEnergy = 0;
    ship.thrusterLockout = true;
    fly(ship, 0.5, { thruster: true });
    expect(ship.thrusterActive).toBe(false);
  });

  it('brakes and then reverses', () => {
    const ship = newShip();
    fly(ship, 8, { throttleChange: 1 });
    fly(ship, 5, { brake: true });
    expect(ship.velocity.z).toBeCloseTo(-S.reverseSpeed, 0);
  });

  it('flies the same at 30 and 120 steps a second', () => {
    const run = (dt: number): Vec3 => {
      const ship = newShip();
      ship.throttle = 1;
      fly(ship, 4, { yaw: 0.3 }, false, dt);
      return ship.position;
    };
    expect(distance(run(1 / 30), run(1 / 120))).toBeLessThan(20);
  });
});

describe('warp drive', () => {
  it('charges, engages and reaches warp speed', () => {
    const ship = newShip();
    expect(tap(ship, { toggleWarp: true })).toEqual(['warp-charging']);
    expect(fly(ship, S.warpChargeTime - 0.2)).toEqual([]);
    expect(fly(ship, 0.4)).toEqual(['warp-engaged']);
    fly(ship, 10);
    expect(length(ship.velocity)).toBeGreaterThan(S.warpSpeed * 0.99);
  });

  it('will not start near gravity', () => {
    const ship = newShip();
    expect(tap(ship, { toggleWarp: true }, true)).toEqual(['warp-blocked']);
    expect(ship.drive).toBe('normal');
  });

  it('drops out near gravity and slows within a kilometre', () => {
    const ship = newShip();
    tap(ship, { toggleWarp: true });
    fly(ship, 15);
    const from = ship.position;
    expect(fly(ship, 1, {}, true)).toEqual(['warp-interrupted']);
    expect(length(ship.velocity)).toBeLessThan(S.maxSpeed);
    expect(distance(ship.position, from)).toBeLessThan(1000);
  });

  it('keeps coasting fast when the engine is cut, slowing hardest at the start', () => {
    const ship = newShip();
    tap(ship, { toggleWarp: true });
    fly(ship, 15);
    expect(tap(ship, { toggleEngineCut: true })).toEqual(['warp-exit', 'engine-cut']);
    const speeds = [0, 4, 4, 4, 8, 20].map((wait) => {
      fly(ship, wait);
      return length(ship.velocity);
    });
    expect(speeds[0]).toBeGreaterThan(4900);
    expect(speeds[1]).toBeGreaterThan(1500);
    const drops = speeds.slice(1, 4).map((v, i) => speeds[i]! - v);
    expect(drops[0]).toBeGreaterThan(drops[1]!);
    expect(drops[1]).toBeGreaterThan(drops[2]!);
    expect(speeds[4]).toBeLessThan(S.thrusterSpeed * 1.4);
    expect(speeds[5]).toBeLessThan(S.thrusterSpeed * 1.2);
  });

  it('coasts the same at any step size', () => {
    let small = 5000;
    for (let i = 0; i < 240; i++) small = coastDown(small, 260, S.coastDrag, 1 / 60);
    expect(small).toBeCloseTo(coastDown(5000, 260, S.coastDrag, 4), 6);
  });

  it('can turn to face backwards while coasting', () => {
    const ship = newShip();
    tap(ship, { toggleWarp: true });
    fly(ship, 12);
    tap(ship, { toggleEngineCut: true });
    const way = normalize(ship.velocity);
    fly(ship, 2.7, { yaw: 1 });
    expect(dot(forwardOf(ship), way)).toBeLessThan(-0.9);
    expect(dot(normalize(ship.velocity), way)).toBeGreaterThan(0.999);
  });

  it('coasts and thrusts in gravity exactly as in open space', () => {
    const run = (locked: boolean): number[] => {
      const ship = newShip();
      tap(ship, { toggleWarp: true });
      fly(ship, 12);
      tap(ship, { toggleEngineCut: true });
      fly(ship, 3, {}, locked);
      const coasted = length(ship.velocity);
      fly(ship, 3, { thruster: true }, locked);
      return [coasted, length(ship.velocity)];
    };
    expect(run(true)).toEqual(run(false));
    expect(run(true)[0]).toBeGreaterThan(1500);
  });

  it('can thrust well past normal top speed in gravity with the engine cut', () => {
    const ship = newShip();
    tap(ship, { toggleEngineCut: true }, true);
    ship.velocity = vec(0, 0, S.maxSpeed);
    fly(ship, 4, { thruster: true }, true);
    expect(length(ship.velocity)).toBeGreaterThan(S.maxSpeed * 1.5);
  });

  it('goes back to coasting if gravity stops a charge', () => {
    const ship = newShip();
    tap(ship, { toggleWarp: true });
    fly(ship, 12);
    tap(ship, { toggleEngineCut: true });
    fly(ship, 1);
    tap(ship, { toggleWarp: true });
    expect(fly(ship, 1, {}, true)).toEqual(['warp-interrupted']);
    expect(ship.engineCut).toBe(true);
    expect(length(ship.velocity)).toBeGreaterThan(2000);
  });

  it('switches off when asked', () => {
    const ship = newShip();
    tap(ship, { toggleWarp: true });
    fly(ship, 6);
    expect(tap(ship, { toggleWarp: true })).toEqual(['warp-exit']);
  });
});

describe('First Light', () => {
  const load = (): World => createWorld(parseSystem(firstLight), S);
  /** With Concord Station as a wheel, which spins, so ships are kept right away from it. */
  const loadWheel = (): World => {
    const def = parseSystem(firstLight);
    return createWorld({ ...def, stations: def.stations.map((s) => (s.id === 'concord-station' ? { ...s, design: 'wheel' } : s)) }, S);
  };
  const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] => {
    const events: WorldEvent[] = [];
    for (let i = 0; i < seconds * 60; i++) events.push(...stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60));
    return events;
  };
  const aimAt = (world: World, id: string): void => {
    const target = world.places.find((p) => p.id === id)!;
    world.ship.orientation = lookRotation(sub(target.position, world.ship.position));
  };

  it('is a valid system file', () => {
    expect(() => load()).not.toThrow();
  });

  it('always scatters the same rocks', () => {
    expect(load().rocks.get('the-shoals')).toEqual(load().rocks.get('the-shoals'));
  });

  it.each(['haven', 'goliath', 'solace', 'tarn-refinery', 'the-shoals', 'rime', 'cinder', 'ochre'])(
    'warping straight at %s stops safely outside it and charts it',
    (id) => {
      const world = load();
      const target = world.places.find((p) => p.id === id)!;
      const away = normalize(vec(0.3, 1, 0.2));
      world.ship.position = vec(
        target.position.x + away.x * 40_000, target.position.y + away.y * 40_000, target.position.z + away.z * 40_000,
      );
      aimAt(world, id);
      stepWorld(world, { ...NO_CONTROLS, toggleWarp: true }, 1 / 60);
      const events = run(world, 14);
      expect(events.some((e) => e.type === 'ship' && e.event === 'warp-interrupted')).toBe(true);
      expect(distance(world.ship.position, target.position)).toBeGreaterThan(target.radius);
      expect(target.charted).toBe(true);
    },
  );

  /** Coasting at 4,500 m/s with the engine cut, passing `miss` metres from the centre of a place. */
  const coastPast = (world: World, id: string, miss: number, from: number): void => {
    const { position } = world.places.find((p) => p.id === id)!;
    world.raiders = [];
    world.ship.position = vec(position.x + miss, position.y, position.z - from);
    world.ship.velocity = vec(0, 0, 4500);
    world.ship.engineCut = true;
  };
  const speedOf = (world: World): number => length(world.ship.velocity);

  it('lets you coast through the gravity of an asteroid field at speed', () => {
    const world = load();
    world.rocks.set('the-shoals', []);
    coastPast(world, 'the-shoals', 0, 6000);
    run(world, 2);
    expect(world.gravitySource?.id).toBe('the-shoals');
    expect(speedOf(world)).toBeGreaterThan(2500);
  });

  it('lets you coast past a planet, close in, without being slowed', () => {
    const world = load();
    coastPast(world, 'cinder', world.places.find((p) => p.id === 'cinder')!.radius + 600, 3000);
    const free = coastDown(4500, S.thrusterSpeed, S.coastDrag, 1.2);
    run(world, 1.2);
    expect(world.gravitySource?.id).toBe('cinder');
    expect(speedOf(world)).toBeGreaterThan(free * 0.8);
  });

  it.each(['cinder', 'concord-station', 'solace'])('brakes a ship coasting straight at %s', (id) => {
    const world = loadWheel();
    const target = world.places.find((p) => p.id === id)!;
    coastPast(world, id, 0, target.radius + 6000);
    let fastestTouch = 0;
    for (let i = 0; i < 20 * 60; i++) {
      stepWorld(world, NO_CONTROLS, 1 / 60);
      const gap = distance(world.ship.position, target.position) - target.radius;
      expect(gap).toBeGreaterThan(0);
      if (gap < 60) fastestTouch = Math.max(fastestTouch, speedOf(world));
    }
    expect(fastestTouch).toBeLessThan(360);
  });

  it('warns of gravity on course before it ends the warp', () => {
    const world = load();
    coastPast(world, 'the-shoals', 0, 12_000);
    world.ship.engineCut = false;
    world.ship.drive = 'warp';
    expect(gravityAhead(world, 2.5)?.id).toBe('the-shoals');
    world.ship.velocity = vec(0, 0, -4500);
    expect(gravityAhead(world, 2.5)).toBeNull();
  });

  it('keeps the ship outside solid things', () => {
    const world = loadWheel();
    aimAt(world, 'concord-station');
    run(world, 20, { throttleChange: 1 });
    const station = world.places.find((p) => p.id === 'concord-station')!;
    const gap = distance(world.ship.position, station.position) - station.radius;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(100);
  });

  it('keeps the wormhole secret until a ship gets close', () => {
    const world = load();
    expect(knownPlaces(world).some((p) => p.id === 'quiet-door')).toBe(false);
    const door = world.places.find((p) => p.id === 'quiet-door')!;
    world.ship.position = vec(door.position.x - 6000, door.position.y, door.position.z);
    run(world, 0.1);
    expect(knownPlaces(world).some((p) => p.id === 'quiet-door')).toBe(true);
  });

  it('leads outward from the Shoals to the wormhole, as the clue says', () => {
    const world = load();
    const shoals = world.places.find((p) => p.id === 'the-shoals')!;
    const door = world.places.find((p) => p.id === 'quiet-door')!;
    const outward = normalize(shoals.position);
    const along = dot(sub(door.position, shoals.position), outward);
    const closest = distance(door.position, vec(
      shoals.position.x + outward.x * along, shoals.position.y + outward.y * along, shoals.position.z + outward.z * along,
    ));
    expect(along).toBeGreaterThan(0);
    expect(closest).toBeLessThan(door.chartRadius * 0.6);
  });
});

describe('system file checks', () => {
  const broken = (change: (file: any) => void): string[] => {
    const file = structuredClone(firstLight) as any;
    change(file);
    try {
      parseSystem(file);
    } catch (error) {
      if (error instanceof SystemFileError) return error.problems;
      throw error;
    }
    return [];
  };

  it('explains what is wrong', () => {
    expect(broken((f) => { f.planets[0].radius = -5; })[0]).toMatch(/^planets\.0\.radius/);
    expect(broken((f) => { f.planets[1].id = 'haven'; })).toContain('haven: this id is used more than once');
    expect(broken((f) => { f.planets[1].position = f.planets[0].position; })).toContain('haven and cinder overlap');
    expect(broken((f) => { f.spawn.position = [0, 0, 100]; })).toContain('spawn: players would start inside solace');
    expect(broken((f) => { f.spawn.facing = 'nowhere'; })).toHaveLength(1);
    expect(broken((f) => { f.freeMoney = 1; })).toHaveLength(1);
  });
});
