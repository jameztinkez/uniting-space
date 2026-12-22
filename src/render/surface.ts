import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';

const VARYING = `
varying vec3 vLocal;`;

/**
 * A painted sphere map goes soft up close, so these add detail as the camera nears: each layer is finer than
 * the last, and fades in once it is large enough on screen to see. `foot` is the size of a pixel in metres.
 */
const TOOLS = `${VARYING}
uniform sampler2D grainMap;
float grain(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 layers = texture2DLodEXT(grainMap, (i.xy + vec2(37.0, 239.0) * i.z + f.xy + 0.5) / 256.0, 0.0).rg;
  return mix(layers.x, layers.y, f.z);
}
// Turning each layer hides the grid the noise is built on.
const mat3 TURN = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64);
float visible(float size, float foot) { return 1.0 - smoothstep(0.2, 0.6, foot / size); }
// Tilts the surface to match a height that varies across it.
vec3 tilt(vec3 normal, vec3 at, float height) {
  vec3 dx = dFdx(at);
  vec3 dy = dFdy(at);
  vec3 a = cross(dy, normal);
  vec3 b = cross(normal, dx);
  float d = dot(dx, a);
  return normalize(abs(d) * normal - sign(d) * (dFdx(height) * a + dFdy(height) * b));
}`;

const DIFFUSE = `
#ifdef SURFACE_ROCK
{
  float foot = length(fwidth(vLocal));
  float shade = 0.0;
  float height = 0.0;
  float size = 1100.0;
  vec3 p = vLocal;
  for (int i = 0; i < 6; i++) {
    float seen = visible(size, foot);
    if (seen <= 0.0) break;
    p = TURN * p;
    float g = (grain(p / size + float(i) * 17.3) - 0.5) * seen;
    shade += g * 0.42;
    height += g * size * 0.1;
    size *= 0.4;
  }
  // Seas and cloud tops stay smoother than land.
  float calm = max(smoothstep(0.08, 0.3, baseColor.b - baseColor.r), smoothstep(0.75, 0.95, baseColor.r) * 0.6);
  baseColor.rgb *= clamp(1.0 + shade * (1.0 - calm * 0.8), 0.35, 1.7);
  normalW = normalize(mix(tilt(normalW, vPositionW, height), normalW, calm * 0.92));
}
#endif
#ifdef SURFACE_GAS
{
  float foot = length(fwidth(vLocal));
  float shade = 0.0;
  float size = 2600.0;
  vec3 p = vLocal * vec3(1.0, 3.5, 1.0);
  for (int i = 0; i < 5; i++) {
    float seen = visible(size * 0.3, foot);
    if (seen <= 0.0) break;
    // Each layer is pushed about by the one before, which curls it into eddies.
    float g = grain(p / size + shade * 2.2 + float(i) * 17.3) - 0.5;
    shade += g * 0.34 * seen;
    size *= 0.42;
  }
  baseColor.rgb *= clamp(1.0 + shade, 0.5, 1.5);
}
#endif`;

const GLOW = `
#ifdef SURFACE_STAR
{
  float foot = length(fwidth(vLocal));
  float cells = 0.0;
  float size = 2600.0;
  float weight = 0.5;
  vec3 p = vLocal;
  for (int i = 0; i < 5; i++) {
    float seen = visible(size, foot);
    if (seen <= 0.0) break;
    p = TURN * p;
    // Pushing each layer about with the last makes it look like it is boiling.
    float g = grain(p / size + cells * 1.4 + vec3(0.0, surfaceTime * 0.07 * float(i + 1), float(i) * 17.3));
    cells += (g - 0.5) * weight * seen;
    size *= 0.45;
    weight *= 0.8;
  }
  float facing = clamp(abs(dot(viewDirectionW, normalW)), 0.0, 1.0);
  float near = 1.0 - smoothstep(4.0, 60.0, foot);
  float bright = clamp(0.5 + cells * 1.5, 0.0, 1.0);
  // Up close the glare gives way to fire, or there would be nothing to see but white.
  vec3 deep = color.rgb * color.rgb * vec3(0.62, 0.24, 0.12);
  vec3 fire = mix(deep, color.rgb * vec3(0.98, 0.72, 0.46), bright * bright) * (0.55 + 0.45 * facing);
  color.rgb = mix(color.rgb * (0.75 + 0.35 * bright), fire, near);
}
#endif`;

export type SurfaceKind = 'rock' | 'gas' | 'star';

/** Adds close-up detail to the material of something enormous. */
export class Surface extends MaterialPluginBase {
  time = 0;

  constructor(material: StandardMaterial, private readonly kind: SurfaceKind, private readonly noise: BaseTexture) {
    super(material, 'Surface', 200, { SURFACE_ROCK: false, SURFACE_GAS: false, SURFACE_STAR: false });
    this._enable(true);
  }

  override getClassName(): string {
    return 'Surface';
  }

  override prepareDefines(defines: Record<string, unknown>): void {
    defines['SURFACE_ROCK'] = this.kind === 'rock';
    defines['SURFACE_GAS'] = this.kind === 'gas';
    defines['SURFACE_STAR'] = this.kind === 'star';
  }

  override isReadyForSubMesh(): boolean {
    return this.noise.isReady();
  }

  override getSamplers(samplers: string[]): void {
    samplers.push('grainMap');
  }

  override getUniforms(): { ubo: { name: string; size: number; type: string }[]; fragment: string } {
    return { ubo: [{ name: 'surfaceTime', size: 1, type: 'float' }], fragment: 'uniform float surfaceTime;' };
  }

  override bindForSubMesh(uniforms: UniformBuffer): void {
    uniforms.updateFloat('surfaceTime', this.time);
    uniforms.setTexture('grainMap', this.noise);
  }

  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex') {
      return { CUSTOM_VERTEX_DEFINITIONS: VARYING, CUSTOM_VERTEX_MAIN_END: 'vLocal = position;' };
    }
    return { CUSTOM_FRAGMENT_DEFINITIONS: TOOLS, CUSTOM_FRAGMENT_UPDATE_DIFFUSE: DIFFUSE, CUSTOM_FRAGMENT_BEFORE_FOG: GLOW };
  }
}
