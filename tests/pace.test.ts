import { expect, it } from 'vitest';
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
  expect(feed(pace, 1 / 15, 60)).toBe(2);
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
