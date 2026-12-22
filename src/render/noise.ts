import { createRng } from '../sim/rng';

export type Noise = (x: number, y: number, z: number) => number;

/** Smooth 3D value noise in the range 0 to 1. */
export const createNoise = (seed: number): Noise => {
  const rng = createRng(seed);
  const values = new Float32Array(256);
  const perm = new Uint8Array(512);
  for (let i = 0; i < 256; i++) {
    values[i] = rng();
    perm[i] = i;
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const swap = perm[i]!;
    perm[i] = perm[j]!;
    perm[j] = swap;
  }
  perm.copyWithin(256, 0, 256);

  const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
  const at = (x: number, y: number, z: number): number =>
    values[perm[perm[perm[x & 255]! + (y & 255)]! + (z & 255)]!]!;

  return (x, y, z) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const u = fade(x - ix);
    const v = fade(y - iy);
    const w = fade(z - iz);
    const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
    const plane = (k: number): number =>
      mix(
        mix(at(ix, iy, k), at(ix + 1, iy, k), u),
        mix(at(ix, iy + 1, k), at(ix + 1, iy + 1, k), u),
        v,
      );
    return mix(plane(iz), plane(iz + 1), w);
  };
};

/** Layered noise, still roughly 0 to 1. */
export const layered = (noise: Noise, octaves: number, x: number, y: number, z: number): number => {
  let sum = 0;
  let total = 0;
  let amplitude = 1;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x * f, y * f, z * f) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    f *= 2.07;
  }
  return sum / total;
};
