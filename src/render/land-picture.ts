import { EDGE, stormAt } from '../sim/ground';
import type { World } from '../sim/world';
import { lookOf } from './looks';

/** The land from above, as far as anybody can go, and how far that is from the middle. */
export interface LandPicture {
  url: string;
  reach: number;
}

const REACH = EDGE + 1800;
const SIZE = 300;
type Rgb = [number, number, number];

const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const part = (lo: number, hi: number, v: number): number => Math.min(1, Math.max(0, (v - lo) / (hi - lo)));

let last: { key: string; picture: LandPicture } | null = null;

/** Paints the hills and seas of a planet in their own colours, lit from the top left like any good map. */
export const paintLand = ({ ground, def }: Pick<World, 'ground' | 'def'>): LandPicture => {
  const key = JSON.stringify(def.ground);
  if (last?.key === key) return last.picture;
  const look = lookOf(def.ground!);
  const [shore, low, high, cliff, peak, deep, shallow, storm] = [look.shore, look.low, look.high, look.cliff, look.peak, look.deep, look.shallow, look.storm].map(rgb) as Rgb[];
  const molten = look.sea === 2;
  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  const context = canvas.getContext('2d')!;
  const picture = context.createImageData(SIZE, SIZE);
  const cell = (REACH * 2) / SIZE;
  const heights = new Float32Array((SIZE + 1) * (SIZE + 1));
  for (let row = 0; row <= SIZE; row++) for (let column = 0; column <= SIZE; column++) heights[row * (SIZE + 1) + column] = ground!.height((column + 0.5) * cell - REACH, REACH - (row + 0.5) * cell);
  for (let row = 0; row < SIZE; row++) {
    for (let column = 0; column < SIZE; column++) {
      const at = row * (SIZE + 1) + column;
      const h = heights[at]!;
      const [x, z] = [(column + 0.5) * cell - REACH, REACH - (row + 0.5) * cell];
      // Uphill to the right or downwards faces the light.
      const [east, south] = [heights[at + 1]! - h, heights[at + SIZE + 1]! - h];
      const steep = Math.hypot(east, south) / cell;
      let colour: Rgb;
      if (h < 0) colour = molten ? mix([255, 150, 40], [150, 34, 10], part(0, 160, -h)) : mix(shallow!, deep!, part(0, 110, -h) * 0.8);
      else {
        colour = mix(mix(shore!, low!, part(4, 40, h)), high!, part(40, 640, h));
        colour = mix(mix(colour, cliff!, part(0.25, 0.7, steep) * 0.75), peak!, part(look.peakAt, look.peakAt + 260, h) * (1 - part(0.5, 0.9, steep)));
        const light = 0.86 + Math.max(-0.42, Math.min(0.42, ((east + south) / cell) * 0.75));
        colour = mix([0, 0, 0], colour, light);
      }
      // Dim enough for names to stand out on it.
      const away = Math.hypot(x, z);
      const shown = away > REACH - cell ? 0 : 255 - part(EDGE + 900, REACH, away) * 255;
      picture.data.set([...mix(mix([8, 10, 18], colour, 0.74), storm!, stormAt({ x, y: 0, z }) * 0.7), shown], (row * SIZE + column) * 4);
    }
  }
  context.putImageData(picture, 0, 0);
  last = { key, picture: { url: canvas.toDataURL(), reach: REACH } };
  return last.picture;
};
