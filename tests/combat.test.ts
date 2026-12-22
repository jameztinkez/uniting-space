import { describe, expect, it } from 'vitest';
import firstLight from '../src/data/first-light.json';
import { leadPoint } from '../src/sim/combat';
import { add, distance, dot, length, lookRotation, normalize, scale, sub, vec } from '../src/sim/math';
import { RAIDER } from '../src/sim/raiders';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S, forwardOf } from '../src/sim/ship';
import { parseSystem } from '../src/sim/system';
import { type World, type WorldEvent, createWorld, knownPlaces, stepWorld } from '../src/sim/world';

const DT = 1 / 60;
const load = (): World => createWorld(parseSystem(firstLight), S);
type Pilot = (world: World) => Partial<Controls>;

const run = (world: World, seconds: number, pilot: Partial<Controls> | Pilot = {}): WorldEvent[] => {
  const events: WorldEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    events.push(...stepWorld(world, { ...NO_CONTROLS, ...(typeof pilot === 'function' ? pilot(world) : pilot) }, DT));
  }
  return events;
};
const tap = (world: World, controls: Partial<Controls>) => stepWorld(world, { ...NO_CONTROLS, ...controls }, DT);
const count = (events: WorldEvent[], type: WorldEvent['type']): number => events.filter((e) => e.type === type).length;
const place = (world: World, id: string) => world.places.find((p) => p.id === id)!;

/** Open space with a single raider a set distance ahead. */
const duel = (range: number): World => {
  const world = load();
  world.raiders = world.raiders.slice(0, 1);
  const raider = world.raiders[0]!;
  world.ship.position = add(raider.position, vec(0, 0, -range));
  world.ship.orientation = lookRotation(vec(0, 0, 1));
  return world;
};

/** Turns towards the lead point using only the real controls, like a competent player. */
const marksman: Pilot = (world) => {
  const { ship, lock } = world;
  if (!lock) return {};
  const lead = leadPoint(sub(lock.position, ship.position), sub(lock.velocity, ship.velocity), S.laser.speed);
  const local = { x: 0, y: 0 };
  const q = ship.orientation;
  const inverse = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
  const d = normalize(rotateBy(inverse, lead));
  local.x = Math.atan2(d.x, d.z);
  local.y = Math.asin(d.y);
  const clampUnit = (v: number) => Math.max(-1, Math.min(1, v * 2.5));
  return {
    yaw: clampUnit(local.x),
    pitch: clampUnit(local.y),
    aim: lead,
    fireLaser: Math.hypot(local.x, local.y) < 0.4,
  };
};
const rotateBy = (q: { x: number; y: number; z: number; w: number }, v: { x: number; y: number; z: number }) => {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return vec(v.x + q.w * tx + q.y * tz - q.z * ty, v.y + q.w * ty + q.z * tx - q.x * tz, v.z + q.w * tz + q.x * ty - q.y * tx);
};

describe('scanner', () => {
  it('hints at the hidden wormhole from the start of the game', () => {
    const world = load();
    const [scan] = tap(world, { scan: true }).filter((e) => e.type === 'scan');
    expect(scan).toMatchObject({ faintNear: { id: 'the-shoals' }, revealed: [] });
  });

  it('reveals the wormhole when used at the Shoals', () => {
    const world = load();
    world.raiders = [];
    world.ship.position = add(place(world, 'the-shoals').position, vec(0, 5200, 0));
    const [scan] = tap(world, { scan: true }).filter((e) => e.type === 'scan');
    expect(scan).toMatchObject({ revealed: [{ id: 'quiet-door' }], faintNear: null });
    expect(knownPlaces(world).some((p) => p.id === 'quiet-door')).toBe(true);
    expect(place(world, 'quiet-door').charted).toBe(false);
  });

  it('needs a moment between scans', () => {
    const world = load();
    expect(count(run(world, 5, { scan: true }), 'scan')).toBe(1);
    expect(count(run(world, 2, { scan: true }), 'scan')).toBe(1);
  });
});

describe('lasers', () => {
  it('fire straight and wear a raider down', () => {
    const world = duel(700);
    const events = run(world, 25, marksman);
    expect(count(events, 'raider-destroyed')).toBe(1);
  });

  it('run out of power, then recover', () => {
    const world = load();
    world.raiders = [];
    run(world, 12, { fireLaser: true });
    expect(world.arms.power).toBeLessThan(S.laser.power * 2);
    run(world, 6);
    expect(world.arms.power).toBe(S.weaponPower);
  });

  it('do not pass through the station', () => {
    const world = load();
    world.raiders = [];
    run(world, 3, { fireLaser: true });
    const station = place(world, 'concord-station');
    for (const bolt of world.bolts) {
      expect(dot(sub(bolt.position, station.position), forwardOf(world.ship))).toBeLessThan(0);
    }
  });
});

describe('torpedoes', () => {
  it('home in on a raider off to one side', () => {
    const world = duel(1500);
    world.ship.orientation = lookRotation(vec(0.6, 0, 1));
    run(world, 0.1);
    const events = [...tap(world, { fireTorpedo: true }), ...run(world, 8)];
    expect(count(events, 'raider-destroyed')).toBe(1);
  });

  it('run out and are restocked at a station', () => {
    const world = load();
    world.raiders = [];
    world.ship.position = add(place(world, 'solace').position, vec(0, 30_000, 0));
    const events = run(world, 14, { fireTorpedo: true });
    expect(world.arms.torpedoes).toBe(0);
    expect(count(events, 'no-torpedoes')).toBe(1);
    world.ship.position = add(place(world, 'concord-station').position, vec(0, 600, 0));
    world.defences.hull = 20;
    run(world, 12);
    expect(world.arms.torpedoes).toBe(S.torpedo.capacity);
    expect(world.defences.hull).toBe(S.hull);
  });
});

describe('fighting at warp speed', () => {
  /** Warps away from a raider for a few seconds with it giving chase. */
  const chased = (): World => {
    const world = duel(900);
    world.ship.orientation = lookRotation(vec(-0.35, 0.6, -1));
    tap(world, { toggleWarp: true });
    world.ship.thrusterEnergy = 100;
    run(world, 14);
    return world;
  };

  it('locks weapons on both sides during warp', () => {
    const world = chased();
    expect(world.ship.drive).toBe('warp');
    world.bolts = [];
    const events = run(world, 2, { fireLaser: true, fireTorpedo: true });
    expect(world.bolts).toHaveLength(0);
    expect(world.torpedoes).toHaveLength(0);
    expect(count(events, 'weapons-locked')).toBe(1);
  });

  it('has the raider follow through warp', () => {
    const world = chased();
    expect(length(world.ship.velocity)).toBeGreaterThan(4500);
    const raider = world.raiders[0]!;
    expect(raider.mode).toBe('attack');
    expect(distance(raider.position, world.ship.position)).toBeLessThan(1500);
    expect(dot(sub(raider.position, world.ship.position), world.ship.velocity)).toBeLessThan(0);
  });

  it('lets you cut the engine, spin round and destroy the raider while still coasting fast', () => {
    const world = chased();
    tap(world, { toggleEngineCut: true });
    let speedAtKill = 0;
    const events: WorldEvent[] = [];
    for (let i = 0; i < 20 * 60 && speedAtKill === 0; i++) {
      const now = stepWorld(world, { ...NO_CONTROLS, ...marksman(world) }, DT);
      events.push(...now);
      if (count(now, 'raider-destroyed') > 0) speedAtKill = length(world.ship.velocity);
    }
    expect(speedAtKill).toBeGreaterThan(1000);
    expect(world.defences.hull).toBeGreaterThan(50);
  });

  it('works with torpedoes too', () => {
    const world = chased();
    tap(world, { toggleEngineCut: true });
    run(world, 2.6, (w) => ({ ...marksman(w), fireLaser: false }));
    const events = [...tap(world, { ...marksman(world), fireLaser: false, fireTorpedo: true }), ...run(world, 6)];
    expect(count(events, 'raider-destroyed')).toBe(1);
  });
});

describe('raiders', () => {
  it('in a pack destroy a pilot who never reacts, then you relaunch with a fresh ship', () => {
    const world = load();
    world.raiders = world.raiders.filter((r) => r.groupId === 'ring-wolves');
    world.ship.position = add(world.raiders[0]!.position, vec(0, 0, -900));
    let events: WorldEvent[] = [];
    let seconds = 0;
    while (count(events, 'player-destroyed') === 0 && seconds < 300) {
      events = events.concat(run(world, 1));
      seconds += 1;
    }
    expect(count(events, 'player-destroyed')).toBe(1);
    // Long enough to notice and respond, short enough to matter.
    expect(seconds).toBeGreaterThan(12);
    expect(seconds).toBeLessThan(90);
    expect(count(run(world, 4), 'relaunched')).toBe(1);
    expect(world.defences.hull).toBe(S.hull);
    expect(distance(world.ship.position, vec(...(firstLight.spawn.position as [number, number, number])))).toBeLessThan(50);
  });

  it('leave you alone at a station', () => {
    const world = duel(900);
    run(world, 2);
    expect(world.raiders[0]!.mode).toBe('attack');
    const station = place(world, 'concord-station').position;
    world.ship.position = add(station, vec(0, 700, 0));
    world.raiders[0]!.position = add(station, vec(0, 1800, 0));
    run(world, 1);
    expect(world.raiders[0]!.mode).toBe('patrol');
  });

  describe('lose their lock when you thrust in a new direction', () => {
    /** A raider on the tail of a ship moving at `speed`. */
    const tailed = (speed: number, engineCut: boolean): World => {
      const world = duel(500);
      const raider = world.raiders[0]!;
      const { ship } = world;
      // The raider starts behind, facing the ship, already attacking.
      ship.position = add(raider.position, vec(0, 0, 500));
      ship.velocity = vec(0, 0, speed);
      ship.throttle = 1;
      ship.engineCut = engineCut;
      raider.orientation = lookRotation(vec(0, 0, 1));
      raider.matched = engineCut ? ship.velocity : vec();
      run(world, 1);
      expect(raider.mode).toBe('attack');
      return world;
    };
    const shots = (events: WorldEvent[]): number => events.filter((e) => e.type === 'shot' && e.from === 'raider').length;

    it.each([['flying normally', 120, false], ['coasting fast', 2500, true]] as const)('%s', (_, speed, cut) => {
      const world = tailed(speed, cut);
      const raider = world.raiders[0]!;
      const turn = run(world, 1.6, { yaw: 1, thruster: true });
      expect(count(turn, 'lock-broken')).toBe(1);
      expect(raider.lostFor).toBeGreaterThan(0);
      expect(shots(run(world, raider.lostFor - 0.05, { thruster: true }))).toBe(0);
    });

    it('but not when you thrust straight ahead, or turn without thrusting', () => {
      for (const controls of [{ thruster: true }, { yaw: 1 }]) {
        expect(count(run(tailed(120, false), 4, controls), 'lock-broken')).toBe(0);
      }
    });

    it('and then find you again, so it cannot be repeated without a pause', () => {
      const world = tailed(120, false);
      const dodge = { yaw: 1, thruster: true };
      const events = run(world, 5.5, () => { world.ship.thrusterEnergy = 100; return dodge; });
      expect(count(events, 'lock-broken')).toBe(1);
      expect(world.raiders[0]!.lostFor).toBeLessThanOrEqual(0);
      expect(shots(run(world, 15))).toBeGreaterThan(0);
    });
  });

  it('do not come near the start by themselves', () => {
    const world = load();
    expect(count(run(world, 60), 'under-attack')).toBe(0);
  });

  it('recharge shields only after a break', () => {
    const world = load();
    world.raiders = [];
    world.defences = { shield: 10, hull: 100, sinceHit: 0 };
    run(world, S.shieldDelay - 0.5);
    expect(world.defences.shield).toBe(10);
    run(world, 8);
    expect(world.defences.shield).toBe(S.shield);
  });
});

it('aims ahead of a moving target', () => {
  const lead = leadPoint(vec(0, 0, 1000), vec(200, 0, 0), 1000);
  const time = length(lead) / 1000;
  expect(distance(lead, add(vec(0, 0, 1000), scale(vec(200, 0, 0), time)))).toBeLessThan(2);
  expect(RAIDER.hull).toBeGreaterThan(0);
});
