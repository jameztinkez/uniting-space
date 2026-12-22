import type { World } from '../sim/world';

/** Low ground and high ground, for each kind of planet. */
const LAND: Record<string, [number[], number[]]> = {
  terran: [[38, 58, 42], [112, 118, 96]], desert: [[78, 56, 38], [168, 130, 92]], ice: [[70, 92, 108], [188, 206, 216]], lava: [[44, 34, 34], [104, 78, 70]],
};
const SEA: Record<string, number[]> = { terran: [16, 38, 58], desert: [40, 46, 48], ice: [26, 50, 72], lava: [118, 44, 18] };
const REACH = 16_000;
const SIZE = 160;

let last: { key: string; url: string } | null = null;

/** The hills and seas of a planet from above, as a picture to lay under the chart. */
export const paintGround = ({ ground, def }: World): { url: string; reach: number } => {
  const kind = def.ground!.kind;
  const key = JSON.stringify(def.ground);
  if (last?.key === key) return { url: last.url, reach: REACH };
  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  const context = canvas.getContext('2d')!;
  const picture = context.createImageData(SIZE, SIZE);
  const [low, high] = LAND[kind]!;
  for (let row = 0; row < SIZE; row++) {
    for (let column = 0; column < SIZE; column++) {
      const height = ground!.surface(((column + 0.5) / SIZE) * REACH * 2 - REACH, REACH - ((row + 0.5) / SIZE) * REACH * 2);
      const part = Math.min(1, height / 1400);
      const colour = height <= 0 ? SEA[kind]! : low.map((n, i) => n + (high[i]! - n) * part);
      picture.data.set([...colour, 255], (row * SIZE + column) * 4);
    }
  }
  context.putImageData(picture, 0, 0);
  last = { key, url: canvas.toDataURL() };
  return { url: last.url, reach: REACH };
};
