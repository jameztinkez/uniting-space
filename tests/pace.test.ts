import { describe, expect, it } from 'vitest';
import { densityFor } from '../src/render/engine';
import { Pace, SHARPNESS } from '../src/render/pace';

const feed = (pace: Pace, frame: number, seconds: number): number => {
  let changes = 0;
  for (let t = 0; t < seconds; t += frame) if (pace.add(frame)) changes += 1;
  return changes;
};

it('draws less sharply on a slow computer, a step at a time, and stops at the lowest', () => {
  const pace = new Pace();
  expect(feed(pace, 1 / 30, 2.6)).toBe(1);
  expect(pace.sharpness).toBe(SHARPNESS[1]);
  feed(pace, 1 / 34, 2.6);
  feed(pace, 1 / 38, 2.6);
  expect(pace.sharpness).toBe(SHARPNESS.at(-1));
  expect(feed(pace, 1 / 41.9, 60)).toBe(0);
});

it('puts the sharpness back if losing it did not help', () => {
  const pace = new Pace();
  // Down through every step, then back up at once.
  expect(feed(pace, 1 / 15, 60)).toBe(SHARPNESS.length);
  expect(pace.sharpness).toBe(1);
});

it('leaves a fast one alone, and ignores hitches and pauses', () => {
  const pace = new Pace();
  expect(feed(pace, 1 / 60, 60)).toBe(0);
  pace.add(0.2);
  pace.add(8);
  expect(feed(pace, 1 / 60, 20)).toBe(0);
  expect(pace.sharpness).toBe(1);
});

it('does not see-saw, but tries again somewhere new', () => {
  const pace = new Pace();
  feed(pace, 1 / 30, 3);
  expect(feed(pace, 1 / 60, 120)).toBe(0);
  pace.forgive();
  expect(feed(pace, 1 / 60, 40)).toBe(1);
  expect(pace.sharpness).toBe(1);
});

it('keeps going when the first step is not enough for the screen to show frames any sooner', () => {
  const pace = new Pace();
  // At full sharpness, and one step down, each frame just misses its moment on a 60 Hz screen.
  for (let t = 0; t < 40;) {
    const frame = pace.sharpness > 0.7 ? 1 / 30 : 1 / 60;
    pace.add(frame);
    t += frame;
  }
  expect(pace.sharpness).toBe(SHARPNESS[2]);
});

/** A graphics chip that takes this long over a frame at full sharpness, on a screen that shows 30 frames a second. */
const chip = (pace: Pace, full: number, seconds: number, fixed = 0): number => {
  let changes = 0;
  for (let t = 0; t < seconds; t += 1 / 30) if (pace.add(1 / 30, fixed + full * pace.sharpness ** 2)) changes += 1;
  return changes;
};

it('goes by the graphics chip where it can be timed, and gets there in one go', () => {
  const pace = new Pace();
  expect(chip(pace, 0.03, 1)).toBe(1);
  expect(pace.sharpness).toBe(SHARPNESS[2]);
  expect(chip(pace, 0.03, 60)).toBe(0);
});

it('does not mistake a slow screen for a slow computer', () => {
  const pace = new Pace();
  expect(chip(pace, 0.008, 60)).toBe(0);
  expect(pace.sharpness).toBe(1);
});

it('puts the sharpness back if the chip is busy with something else', () => {
  const pace = new Pace();
  chip(pace, 0.001, 60, 0.03);
  expect(pace.sharpness).toBe(1);
});

it('sharpens again somewhere easier to draw', () => {
  const pace = new Pace();
  chip(pace, 0.06, 5);
  expect(pace.sharpness).toBe(SHARPNESS.at(-1));
  pace.forgive();
  chip(pace, 0.008, 120);
  expect(pace.sharpness).toBe(1);
});

/** A chip that takes this long at full sharpness, on a screen or limit of so many frames a second. */
const steady = (pace: Pace, full: number, rate: number, seconds: number): number => {
  let changes = 0;
  for (let t = 0; t < seconds; t += 1 / rate) if (pace.add(1 / rate, full * pace.sharpness ** 2)) changes += 1;
  return changes;
};

it('gives up detail nobody would see to keep a computer cool', () => {
  const pace = new Pace();
  pace.unnoticed = SHARPNESS.length - 1;
  // Quick enough, but the chip would be busy three quarters of the time.
  expect(steady(pace, 0.0125, 60, 1)).toBe(1);
  expect(0.0125 * pace.sharpness ** 2).toBeLessThan(1 / 120);
  expect(steady(pace, 0.0125, 60, 120)).toBe(0);
});

it('never softens a plain screen only to keep cool', () => {
  const pace = new Pace();
  expect(steady(pace, 0.0125, 60, 60)).toBe(0);
  expect(pace.sharpness).toBe(1);
});

it('leaves a cool computer alone, and does not take saved power for slowness', () => {
  const cool = new Pace();
  cool.unnoticed = 3;
  expect(steady(cool, 0.005, 60, 60)).toBe(0);
  const saving = new Pace();
  saving.limit = 30;
  expect(feed(saving, 1 / 30, 60)).toBe(0);
  expect(saving.sharpness).toBe(1);
});

it('draws no more pixels than anyone can see', () => {
  // A plain screen, a sharp laptop, and a very large sharp screen.
  expect(densityFor(1, 1920, 1080)).toBe(1);
  expect(densityFor(2, 1200, 700)).toBe(2);
  expect(densityFor(2, 1512, 982) ** 2 * 1512 * 982).toBeCloseTo(4_000_000);
  expect(densityFor(1, 5120, 2880)).toBe(1);
  expect(densityFor(0.8, 1920, 1080)).toBe(0.8);
});

describe('on a phone', () => {
  const phone = (): Pace => Object.assign(new Pace(), { phone: true });

  it('acts sooner, and goes two steps at once when it is far too slow', () => {
    const pace = phone();
    expect(feed(pace, 1 / 25, 1.4)).toBe(1);
    expect(pace.sharpness).toBe(SHARPNESS[2]);
    const slower = phone();
    feed(slower, 1 / 48, 1.4);
    expect(slower.sharpness).toBe(SHARPNESS[1]);
  });

  it('believes late frames over a graphics chip that says it is fine', () => {
    const pace = phone();
    // Full sharpness takes 30 ms, whatever the chip says.
    for (let t = 0; t < 12;) {
      const frame = Math.max(1 / 60, 0.03 * pace.sharpness ** 2);
      pace.add(frame, 0.004);
      t += frame;
    }
    expect(pace.sharpness).toBeLessThan(0.8);
    expect(0.03 * pace.sharpness ** 2).toBeLessThan(1 / 52);
  });

  it('puts the sharpness back if it was something else that was slow', () => {
    const pace = phone();
    for (let t = 0; t < 30; t += 1 / 30) pace.add(1 / 30, 0.004);
    expect(pace.sharpness).toBe(1);
  });
});

it('starts somewhere new at the sharpness it is given, and may get sharper', () => {
  const pace = new Pace();
  pace.startAt(1);
  expect(pace.sharpness).toBe(SHARPNESS[1]);
  feed(pace, 1 / 60, 40);
  expect(pace.sharpness).toBe(1);
  pace.startAt(99);
  expect(pace.sharpness).toBe(SHARPNESS.at(-1));
});

it('tries a softer picture again on a phone, once whatever else was slowing it down may be over', () => {
  for (const cost of [null, 0.02]) {
    const pace = new Pace();
    pace.phone = true;
    const run = (frame: () => number, seconds: number): void => {
      for (let t = 0; t < seconds; ) {
        const f = frame();
        pace.add(f, cost);
        t += f;
      }
    };
    // Something else has the phone busy, so fewer pixels make no difference.
    run(() => 1 / 5, 15);
    expect(pace.sharpness).toBe(1);
    // Now only the pixels are slow.
    run(() => pace.sharpness ** 2 / 25, 40);
    expect(pace.sharpness).toBeLessThan(0.7);
  }
});
