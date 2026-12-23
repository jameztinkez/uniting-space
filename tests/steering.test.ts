import { describe, expect, it } from 'vitest';
import { savedNumber } from '../src/storage';
import { AHEAD, MOUSE_DEFAULTS, type MouseSettings, lookFrom, nudge, steerFrom } from '../src/ui/steering';

const [WIDTH, HEIGHT] = [1600, 1000];
/** Steering with the mouse this many pixels right of and above the centre. */
const steer = (right: number, up: number, settings: Partial<MouseSettings> = {}) =>
  steerFrom(WIDTH / 2 + right, HEIGHT / 2 - up, WIDTH, HEIGHT, { ...MOUSE_DEFAULTS, ...settings });

describe('mouse steering', () => {
  it('turns harder for the same movement at higher sensitivity', () => {
    const [low, normal, high] = [0.5, 1, 2].map((sensitivity) => steer(150, 0, { sensitivity }).x);
    expect(low).toBeLessThan(normal! * 0.5);
    expect(high).toBeGreaterThan(normal! * 2);
  });

  it('never turns faster than the ship can', () => {
    const { x, y } = steer(700, 400, { sensitivity: 3 });
    expect(Math.hypot(x, y)).toBeCloseTo(1);
  });

  it('holds still inside the dead zone, whatever the sensitivity', () => {
    expect(steer(60, 0, { deadZone: 0.2, sensitivity: 3 })).toEqual({ x: 0, y: 0 });
    expect(steer(60, 0, { deadZone: 0 }).x).toBeGreaterThan(0);
    expect(steer(0, 0, { deadZone: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('flips only up and down when inverted', () => {
    const normal = steer(100, 100);
    const inverted = steer(100, 100, { invertY: true });
    expect(normal.y).toBeGreaterThan(0);
    expect(inverted.y).toBeCloseTo(-normal.y);
    expect(inverted.x).toBeCloseTo(normal.x);
  });
});

it('ignores saved numbers that are out of range or not numbers', () => {
  expect(savedNumber(2, 0.3, 3, 1)).toBe(2);
  for (const bad of [0, 50, NaN, '2', null, undefined]) expect(savedNumber(bad, 0.3, 3, 1)).toBe(1);
});

it('keeps a held mouse on the view, however far it is pushed', () => {
  let at = nudge({ x: 800, y: 500 }, 40, -25, WIDTH, HEIGHT);
  expect(at).toEqual({ x: 840, y: 475 });
  for (let i = 0; i < 100; i++) at = nudge(at, 300, 300, WIDTH, HEIGHT);
  expect(at).toEqual({ x: WIDTH, y: HEIGHT });
  // It comes straight back, rather than having to undo all that first.
  expect(nudge(at, -100, 0, WIDTH, HEIGHT).x).toBe(WIDTH - 100);
});

describe('looking around on autopilot', () => {
  const look = (dx: number, dy: number, settings: Partial<MouseSettings> = {}, from = AHEAD) => lookFrom(from, dx, dy, HEIGHT, { ...MOUSE_DEFAULTS, ...settings });

  it('turns the way the mouse moves', () => {
    expect(look(100, 0).yaw).toBeGreaterThan(0);
    expect(look(-100, 0).yaw).toBeLessThan(0);
    expect(look(0, -100).pitch).toBeGreaterThan(0);
    expect(look(0, 100).pitch).toBeLessThan(0);
  });

  it('goes all the way round, but never over the top', () => {
    let at = AHEAD;
    for (let i = 0; i < 60; i++) at = look(100, -100, {}, at);
    expect(at.yaw).toBeGreaterThan(Math.PI * 2);
    expect(at.pitch).toBeGreaterThan(1.3);
    expect(at.pitch).toBeLessThan(Math.PI / 2);
  });

  it('follows the mouse settings', () => {
    expect(look(100, 0, { sensitivity: 2 }).yaw).toBeCloseTo(look(100, 0).yaw * 2);
    expect(look(0, 100, { invertY: true }).pitch).toBeCloseTo(-look(0, 100).pitch);
  });
});
