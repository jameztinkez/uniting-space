import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { createRng } from '../sim/rng';
import { createNoise, layered } from './noise';
import { type Pixels, smooth } from './painting';

/** Sends a painted sphere map to the graphics card. */
export const sphereTexture = (scene: Scene, { data, width, height }: Pixels): Texture => {
  const texture = RawTexture.CreateRGBATexture(
    data, width, height, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE,
  );
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  return texture;
};

/** A one-pixel-high strip read from the inner edge of a ring to the outer edge. */
export const ringTexture = (scene: Scene, seed: number): Texture => {
  const width = 2048;
  const noise = createNoise(seed);
  const data = new Uint8Array(width * 4);
  for (let i = 0; i < width; i++) {
    const t = i / width;
    const density = layered(noise, 7, t * 22, 3.5, 3.5);
    const edge = smooth(0, 0.06, t) * (1 - smooth(0.9, 1, t));
    data.set([214, 190, 160, 255 * edge * smooth(0.3, 0.62, density)], i * 4);
  }
  const texture = RawTexture.CreateRGBATexture(
    data, width, 1, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE,
  );
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.hasAlpha = true;
  return texture;
};

/** Random values whose second channel repeats the first, shifted, so a shader can read two layers of 3D noise at once. */
export const noiseTexture = (scene: Scene): Texture => {
  const size = 256;
  const rng = createRng(7);
  const values = Uint8Array.from({ length: size * size }, () => rng() * 256);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const next = values[((y + 239) % size) * size + ((x + 37) % size)]!;
      data.set([values[y * size + x]!, next, 0, 255], (y * size + x) * 4);
    }
  }
  const texture = RawTexture.CreateRGBATexture(data, size, size, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  // Reads jump about the texture between layers, which anisotropic filtering would smear into thin lines.
  texture.anisotropicFilteringLevel = 1;
  return texture;
};
