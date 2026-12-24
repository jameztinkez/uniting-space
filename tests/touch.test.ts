import { describe, expect, it } from 'vitest';
import firstLight from '../src/data/first-light.json';
import { lockOn } from '../src/sim/combat';
import { add, cross, length, normalize, scale, sub, vec } from '../src/sim/math';
import { NO_CONTROLS, STARTER_SHIP, forwardOf } from '../src/sim/ship';
import { parseSystem } from '../src/sim/system';
import { type World, createWorld, stepWorld } from '../src/sim/world';
import { pickAt } from '../src/ui/pick';
import { CURVE, MOUSE_DEFAULTS, steerFrom, thumbSteer } from '../src/ui/steering';
import { Tilt, slideFrom, upFelt, upFrom } from '../src/ui/tilt';
import { heightOf, speedAt, tapSpeed } from '../src/ui/touch';

const load = (): World => createWorld(parseSystem(firstLight), STARTER_SHIP);

it('leaves tilting out of races unless the pilot asks for it', () => {
  const tilt = new Tilt();
  expect([tilt.counts(false), tilt.counts(true)]).toEqual([true, false]);
  tilt.races = true;
  tilt.enabled = false;
  expect([tilt.counts(false), tilt.counts(true)]).toEqual([false, true]);
});

it('answers a thumb sooner in a race than in flight, and ignores up and down', () => {
  const turn = (dx: number, dy: number, racing: boolean): number => {
    const { pointer } = thumbSteer({ x: 600, y: 200 }, { x: 600 + dx, y: 200 + dy }, 915, 412, racing);
    return steerFrom(pointer.x, pointer.y, 915, 412, MOUSE_DEFAULTS, racing ? CURVE.racing : CURVE.flying).x;
  };
  for (const slide of [15, 30, 45]) expect(turn(slide, 0, true)).toBeGreaterThan(turn(slide, 0, false) * 1.2);
  // Resting a thumb on the glass still turns nothing.
  expect(turn(4, 0, true)).toBe(0);
  expect(turn(200, 0, true)).toBeCloseTo(1);
  expect(turn(40, 80, true)).toBeCloseTo(turn(40, 0, true));
});

describe('tilting', () => {
  // On its side with the top of the phone to the left, leaning back halfway, as most people hold one.
  const level = upFrom(0, -45, 90);
  const slide = (beta: number, gamma: number) => slideFrom(upFrom(beta, gamma, 90), level);

  it('slides nowhere while held level, or nearly', () => {
    expect(slide(0, -45)).toEqual({ x: 0, y: 0 });
    expect(slide(2, -47)).toEqual({ x: 0, y: 0 });
  });

  it('goes up when the top is tipped away, and down when it is tipped back', () => {
    expect(slide(0, -20).y).toBeCloseTo(1);
    expect(slide(0, -70).y).toBeCloseTo(-1);
    expect(slide(0, -33).y).toBeCloseTo(0.5);
    expect(slide(0, -20).x).toBeCloseTo(0);
  });

  it('goes to whichever side is lower', () => {
    expect(slide(30, -45).x).toBeGreaterThan(0.9);
    expect(slide(-30, -45).x).toBeLessThan(-0.9);
  });

  it('works the same with the phone the other way round', () => {
    const other = slideFrom(upFrom(0, 20, 270), upFrom(0, 45, 270));
    expect(other.y).toBeCloseTo(1);
    expect(slideFrom(upFrom(-30, 45, 270), upFrom(0, 45, 270)).x).toBeGreaterThan(0.9);
  });

  it('has no trouble with a phone held straight up', () => {
    const upright = upFrom(0, -89, 90);
    expect(slideFrom(upFrom(0, -65, 90), upright).y).toBeCloseTo(1);
    // Past straight up, the browser turns its numbers over: 24 degrees further back.
    expect(slideFrom(upFrom(180, 67, 90), upright).y).toBeCloseTo(-1);
  });

  it('keeps following a phone that has stopped sending readings, and can be levelled or switched off', () => {
    const tilt = new Tilt();
    expect(tilt.follow()).toEqual({ x: 0, y: 0 });
    tilt.read(level);
    expect(tilt.follow()).toEqual({ x: 0, y: 0 });
    tilt.read(upFrom(0, -20, 90));
    const first = tilt.follow().y;
    for (let i = 0; i < 60; i++) tilt.follow();
    expect(first).toBeLessThan(0.5);
    expect(tilt.follow().y).toBeCloseTo(1);
    tilt.level();
    expect(tilt.follow()).toEqual({ x: 0, y: 0 });
    tilt.read(level);
    for (let i = 0; i < 60; i++) tilt.follow();
    expect(tilt.follow().y).toBeCloseTo(-1);
    tilt.enabled = false;
    expect(tilt.follow()).toEqual({ x: 0, y: 0 });
  });

  it('needs less tilt when it is more sensitive', () => {
    const up = upFrom(0, -37, 90);
    expect(slideFrom(up, level, 0.5).y).toBeCloseTo(0);
    expect(slideFrom(up, level).y).toBeCloseTo(0.25);
    expect(slideFrom(up, level, 2).y).toBeCloseTo(0.75);
  });

  it('works out the same from what a device without a gyroscope feels', () => {
    const [b, g] = [20, -50].map((d) => (d * Math.PI) / 180) as [number, number];
    // Lying flat, a device feels the table pushing up through its screen.
    const felt = [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)].map((n) => n * 9.8) as [number, number, number];
    for (const turned of [0, 90, 270]) expect(length(sub(upFelt(...felt, turned)!, upFrom(20, -50, turned)))).toBeCloseTo(0);
    expect(upFelt(0, 0, 0, 0)).toBeNull();
    expect(upFelt(0, 20, 0, 0)).toBeNull();
  });

  it('starts from level again when a better reading turns up', () => {
    const tilt = new Tilt();
    const found: boolean[] = [];
    tilt.onFound = (works) => void found.push(works);
    tilt.read(upFrom(0, -10, 90), 'felt');
    tilt.follow();
    tilt.read(level);
    tilt.read(level);
    expect(tilt.follow()).toEqual({ x: 0, y: 0 });
    expect(found).toEqual([true, true]);
  });
});

describe('the speed slider', () => {
  it('goes from reverse, through stop, to full speed', () => {
    expect(speedAt(0)).toBe(-1);
    expect(speedAt(0.2)).toBe(0);
    expect(speedAt(1)).toBe(1);
    expect(speedAt(0.6)).toBeCloseTo(0.5);
  });

  it('shows a speed where the thumb would have to be for it', () => {
    for (const speed of [0, 0.25, 0.5, 1]) expect(speedAt(heightOf(speed, false))).toBeCloseTo(speed);
    expect(speedAt(heightOf(0, true))).toBe(-1);
  });

  it('stops with a tap, and carries on with another', () => {
    expect(tapSpeed(0.7, 0.7)).toBe(0);
    expect(tapSpeed(0, 0.7)).toBe(0.7);
    expect(tapSpeed(-1, 0.7)).toBe(0);
  });

  it('sets the throttle at once', () => {
    const world = load();
    stepWorld(world, { ...NO_CONTROLS, throttleTo: 0.6 }, 1 / 60);
    expect(world.ship.throttle).toBeCloseTo(0.6);
    stepWorld(world, NO_CONTROLS, 1 / 60);
    expect(world.ship.throttle).toBeCloseTo(0.6);
  });
});

describe('steering with a thumb', () => {
  const [WIDTH, HEIGHT] = [900, 400];

  it('aims from wherever the thumb landed', () => {
    const { pointer } = thumbSteer({ x: 700, y: 200 }, { x: 700, y: 200 }, WIDTH, HEIGHT);
    expect(pointer).toEqual({ x: 450, y: 200 });
    expect(thumbSteer({ x: 700, y: 200 }, { x: 720, y: 200 }, WIDTH, HEIGHT).pointer.x).toBeGreaterThan(450);
  });

  it('turns no harder past the full reach, and turns back as soon as the thumb does', () => {
    const far = thumbSteer({ x: 500, y: 200 }, { x: 800, y: 200 }, WIDTH, HEIGHT);
    const turn = (at: { x: number; y: number }): number => steerFrom(at.x, at.y, WIDTH, HEIGHT, MOUSE_DEFAULTS).x;
    expect(turn(far.pointer)).toBeCloseTo(1);
    expect(thumbSteer({ x: 500, y: 200 }, { x: 890, y: 200 }, WIDTH, HEIGHT).pointer).toEqual(far.pointer);
    expect(thumbSteer(far.from, { x: 780, y: 200 }, WIDTH, HEIGHT).pointer.x).toBeLessThan(far.pointer.x);
  });
});

describe('tapping things', () => {
  it('picks the place under the finger, and nothing in empty space', () => {
    const world = load();
    world.raiders = [];
    const station = world.places.find((p) => p.kind === 'station')!;
    const way = sub(station.position, world.ship.position);
    expect(pickAt(world, way)).toEqual({ place: station });
    const empty = [vec(0, 1, 0), vec(0, -1, 0)].map((up) => pickAt(world, up));
    expect(empty).toContain(null);
  });

  it('picks an enemy before the place behind it, even if the finger misses by a little', () => {
    const world = load();
    const raider = world.raiders[0]!;
    const way = forwardOf(world.ship);
    raider.position = add(world.ship.position, scale(way, 900));
    const aside = normalize(cross(way, vec(0, 1, 0)));
    expect(pickAt(world, add(way, scale(aside, 0.05)))).toEqual({ enemy: raider });
    const missed = pickAt(world, add(way, scale(aside, 0.4)));
    expect(missed && 'enemy' in missed).toBeFalsy();
    lockOn(world, raider);
    expect(world.lock).toBe(raider);
  });

  it('will not lock on to something far away', () => {
    const world = load();
    const raider = world.raiders[0]!;
    raider.position = add(world.ship.position, vec(0, 0, 90_000));
    expect(length(sub(raider.position, world.ship.position))).toBeGreaterThan(50_000);
    lockOn(world, raider);
    expect(world.lock).toBeNull();
  });
});
