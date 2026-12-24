import type { Corner } from './track';

/**
 * Shapes for tracks that hold on to a racer whichever way up it is. Each gives the corners of one, to be put between the
 * others in a track. Headings are in degrees: 0 is north, 90 is east.
 */

const TURN = Math.PI * 2;
type Place = [x: number, y: number, z: number];

const ways = (heading: number): { ahead: [number, number]; right: [number, number] } => {
  const a = (heading / 360) * TURN;
  return { ahead: [Math.sin(a), Math.cos(a)], right: [Math.cos(a), -Math.sin(a)] };
};

/** Over the top and down again, coming out `shift` metres to the right of where it went in. */
export const loop = ([x, y, z]: Place, heading: number, radius: number, shift: number): Corner[] => {
  const { ahead, right } = ways(heading);
  const N = 12;
  return Array.from({ length: N + 1 }, (_, i) => {
    const a = (i / N) * TURN;
    // Tighter at the top than at the bottom, like the ones at a fair.
    const r = radius * (1 - 0.16 * (1 - Math.cos(a)) / 2);
    const [on, over] = [r * Math.sin(a), shift * (i / N - Math.sin(a) / TURN * 0.6)];
    return [
      x + ahead[0] * on + right[0] * over, y + radius * (1 - Math.cos(a)) * 0.94, z + ahead[1] * on + right[1] * over, undefined,
      [-Math.sin(a) * ahead[0], Math.cos(a), -Math.sin(a) * ahead[1]],
    ];
  });
};

/** Rolls right over while going straight on, round the inside of a barrel of this radius. Below zero turns, it rolls to the left. `climb` is how much higher it ends. */
export const corkscrew = ([x, y, z]: Place, heading: number, long: number, turns: number, radius: number, climb = 0): Corner[] => {
  const { ahead, right } = ways(heading);
  const N = Math.round(Math.abs(turns) * 10);
  return Array.from({ length: N + 1 }, (_, i) => {
    const a = (i / N) * turns * TURN;
    const [on, over] = [(i / N) * long, radius * Math.sin(a)];
    return [
      x + ahead[0] * on + right[0] * over, y + radius * (1 - Math.cos(a)) + (i / N) * climb, z + ahead[1] * on + right[1] * over, undefined,
      [-Math.sin(a) * right[0], Math.cos(a), -Math.sin(a) * right[1]],
    ];
  });
};
