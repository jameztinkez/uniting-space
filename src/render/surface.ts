import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Block } from '../sim/hulls';
import { type Vec3, add, vec } from '../sim/math';
import type { Door } from '../sim/shell';

const VARYING = `
varying vec3 vLocal;
#ifdef VERTEXCOLOR
varying float vGlow;
#endif`;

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
// Lays flat squares over a ball: like the faces of a die, swollen to fit it. Each face starts a whole number
// of squares along from the last, so grids meet at the edges.
vec2 plates(vec3 p) {
  vec3 a = abs(p);
  float m = max(a.x, max(a.y, a.z));
  vec2 q = a.x == m ? p.zy : a.y == m ? p.xz : p.xy;
#ifdef VERTEXCOLOR
  // Some things really are dice.
  return q + (a.x == m ? 0.0 : a.y == m ? 88400.0 : 176800.0);
#endif
  return q * length(p) / m + (a.x == m ? 0.0 : a.y == m ? 88400.0 : 176800.0);
}
// The same for boxes: straight onto whichever way each side faces.
vec2 flat_(vec3 p) {
  vec3 n = abs(cross(dFdx(p), dFdy(p)));
  return n.x > n.y && n.x > n.z ? p.zy : n.y > n.z ? p.xz : p.xy;
}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// 1 along the edges of a grid, softened to the size of a pixel, and fading once too fine to see.
float seams(vec2 q, float size, float width, float foot) {
  vec2 d = abs(fract(q / size + 0.5) - 0.5) * size;
  return (1.0 - smoothstep(width, width + foot * 1.5, min(d.x, d.y))) * mix(width * 4.0 / size, 1.0, visible(size, foot));
}
// What machines draw on each side of something: grooves down the middle and round it (x), and a square of light (y).
vec2 workLines(vec3 p, float foot) {
  vec3 a = abs(p);
  float m = max(a.x, max(a.y, a.z));
  vec2 q = a.x == m ? a.yz : a.y == m ? a.xz : a.xy;
  float outer = max(q.x, q.y);
  float inner = min(q.x, q.y);
  float soft = foot * 1.5;
  float groove = max(1.0 - smoothstep(60.0, 60.0 + soft, inner), 1.0 - smoothstep(45.0, 45.0 + soft, abs(outer - m * 0.55)));
  float light = 1.0 - smoothstep(38.0, 38.0 + soft, abs(outer - m * 0.24));
  light = max(light, (1.0 - smoothstep(16.0, 16.0 + soft, abs(outer - m * 0.8))) * step(m * 0.3, inner));
  return vec2(groove * step(m * 0.24, outer), light);
}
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
#if defined(SURFACE_ROCK) || defined(SURFACE_CINDER)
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
#endif
#if defined(SURFACE_HULL) || defined(SURFACE_WORKS)
{
  float foot = length(fwidth(vLocal));
  vec2 q = plates(vLocal);
  float shade = 0.72 + 0.34 * hash(floor(q / 1700.0 + 0.5));
  shade *= mix(1.0, 0.7 + 0.6 * hash(floor(q / 425.0 + 0.5)), 0.45);
  shade *= mix(1.0, 0.75 + 0.5 * hash(floor(q / 85.0 + 0.5)), visible(85.0, foot) * 0.8);
  shade *= 1.0 - 0.75 * seams(q, 1700.0, 26.0, foot);
  shade *= 1.0 - 0.5 * seams(q, 425.0, 7.0, foot);
  shade *= 1.0 - 0.35 * seams(q, 85.0, 1.6, foot);
  // Long stains, from more years than anyone has counted.
  shade *= 0.7 + 0.6 * grain(vLocal / 3100.0);
  baseColor.rgb *= shade;
#ifdef SURFACE_WORKS
  baseColor.rgb *= 1.0 - 0.8 * workLines(vLocal, foot).x;
#endif
}
#endif
#if defined(SURFACE_PANEL) || defined(SURFACE_WRECK) || defined(SURFACE_CITY)
{
  float foot = length(fwidth(vLocal));
  vec2 q = flat_(vLocal);
  float shade = 0.8 + 0.3 * hash(floor(q / 44.0 + 0.5));
  shade *= mix(1.0, 0.8 + 0.4 * hash(floor(q / 11.0 + 0.5)), visible(11.0, foot) * 0.6);
  shade *= 1.0 - 0.6 * seams(q, 44.0, 0.45, foot);
  shade *= 1.0 - 0.35 * seams(q, 11.0, 0.14, foot);
  shade *= 0.75 + 0.5 * grain(vLocal / 37.0);
  baseColor.rgb *= shade;
#ifdef SURFACE_WRECK
  // Rust in patches, and scorched here and there.
  float worn = grain(vLocal / 71.0) * 0.6 + grain(TURN * vLocal / 19.0) * 0.4;
  baseColor.rgb *= mix(vec3(1.0), vec3(0.92, 0.46, 0.26), smoothstep(0.48, 0.68, worn));
  baseColor.rgb *= 1.0 - 0.75 * smoothstep(0.6, 0.72, grain(vLocal / 130.0 + 11.0));
#endif
}
#endif
#ifdef SURFACE_STONE
{
  float foot = length(fwidth(vLocal));
  float shade = 0.0;
  float height = 0.0;
  float size = 160.0;
  vec3 p = vLocal;
  for (int i = 0; i < 6; i++) {
    float seen = visible(size, foot);
    if (seen <= 0.0) break;
    p = TURN * p;
    float g = (grain(p / size + float(i) * 17.3) - 0.5) * seen;
    shade += g * 0.36;
    height += g * size * 0.05;
    size *= 0.42;
  }
  // Fitted blocks, with joints too fine for any tool anyone knows of.
  vec2 q = flat_(vLocal);
  float course = floor(q.y / 26.0);
  float joint = seams(vec2(q.x + course * 23.0, q.y) - 13.0, 26.0, 0.35, foot);
  baseColor.rgb *= clamp(1.0 + shade, 0.4, 1.6) * (1.0 - mix(0.2, 0.55, visible(4.0, foot)) * joint) * (0.86 + 0.28 * hash(vec2(floor((q.x + course * 23.0) / 26.0), course)));
  normalW = tilt(normalW, vPositionW, height);
}
#endif`;

const GLOW = `
#if defined(SURFACE_PLASMA) || defined(SURFACE_BLAZE) || defined(SURFACE_CORE) || defined(SURFACE_BURST)
{
  // Rolling folds of light with bright threads through them. Further off it all sinks into haze, so tunnels look deep.
  float foot = length(fwidth(vLocal));
  float away = length(vPositionW - vEyePosition.xyz);
  float flow = surfaceTime * 0.05;
  float fold = grain(vLocal / 1500.0 + vec3(0.0, flow, 0.0));
  float swirl = grain(TURN * vLocal / 420.0 + fold * 3.0 - vec3(flow * 2.0, 0.0, 0.0));
  float fine = grain(vLocal / 110.0 + swirl * 2.5 + vec3(0.0, 0.0, flow * 6.0)) * visible(110.0, foot);
  float thread = pow(1.0 - abs(swirl * 2.0 - 1.0), 9.0) + 0.5 * pow(1.0 - abs(fine * 2.0 - 1.0), 12.0) * visible(110.0, foot);
  float facing = abs(dot(viewDirectionW, normalW));
  vec3 base = vEmissiveColor;
#if defined(SURFACE_BLAZE) || defined(SURFACE_CORE) || defined(SURFACE_BURST)
  vec3 deep = base * base * vec3(0.55, 0.2, 0.1);
  color.rgb = mix(deep, base, smoothstep(0.25, 0.8, fold * 0.5 + swirl * 0.6)) + vec3(1.0, 0.8, 0.5) * thread * 0.55;
#else
  color.rgb = base * base * (0.14 + 0.95 * swirl * fold) + mix(base, vec3(1.0), 0.45) * thread * 0.62;
#endif
#ifdef SURFACE_CORE
  // Something this hot is brightest in the middle, and as bright from far away.
  color.rgb = (color.rgb * 1.15 + base * 0.45) * (0.55 + 0.75 * facing);
#elif defined(SURFACE_BURST)
  // Soot rolls over the outside of it, and the fire shows through the splits. Deeper in there is less soot.
  float soot = smoothstep(0.43, 0.7, grain(vLocal / 2300.0 + swirl * 0.7) * 0.75 + fine * 0.12 + 0.12);
  soot *= smoothstep(3500.0, 11000.0, length(vLocal));
  vec3 smoke = vec3(0.085, 0.05, 0.05) * (0.5 + 1.1 * swirl) + base * base * thread * 0.35;
  color.rgb = mix(color.rgb * (0.5 + 0.4 * facing), smoke, soot * 0.92);
#else
  color.rgb *= 0.7 + 0.5 * (1.0 - facing);
  color.rgb = mix(base * base * 0.16, color.rgb, exp(-away / 5200.0) * 0.8 + 0.2);
#endif
}
#endif
#ifdef SURFACE_CINDER
{
  // Cracks that still glow, in patches.
  float foot = length(fwidth(vLocal));
  float patch_ = smoothstep(0.52, 0.74, grain(vLocal / 2600.0 + 5.0));
  float bend = grain(vLocal / 260.0) * 1.3;
  float crack = pow(1.0 - abs(grain(TURN * vLocal / 640.0 + bend) * 2.0 - 1.0), 26.0) + 0.6 * pow(1.0 - abs(grain(vLocal / 170.0 + bend) * 2.0 - 1.0), 22.0) * visible(170.0, foot);
  float beat = 0.75 + 0.25 * sin(surfaceTime * 0.4 + grain(vLocal / 900.0) * 9.0);
#ifdef VERTEXCOLOR
  // Only where the rock below shows, and more of it further down.
  beat *= vGlow * 2.0;
  patch_ = mix(patch_, 1.0, vGlow * vGlow);
#endif
  color.rgb += vec3(1.0, 0.33, 0.08) * crack * patch_ * beat * surfaceLit;
}
#endif
#ifdef SURFACE_FLESH
{
  float foot = length(fwidth(vLocal));
  float bend = grain(vLocal / 420.0) * 1.6;
  float vein = pow(1.0 - abs(grain(TURN * vLocal / 520.0 + bend) * 2.0 - 1.0), 14.0) + 0.7 * pow(1.0 - abs(grain(vLocal / 120.0 + bend) * 2.0 - 1.0), 12.0) * visible(120.0, foot);
  float pulse = 0.6 + 0.4 * pow(max(0.0, sin(surfaceTime * 1.9 - length(vLocal) / 1400.0)), 6.0);
  color.rgb = mix(color.rgb, color.rgb * vec3(0.7, 0.3, 0.42), clamp(vein, 0.0, 1.0));
  color.rgb += vec3(0.42, 0.06, 0.09) * vein * pulse * 0.55;
  // Light comes through from behind.
  color.rgb += baseColor.rgb * vDiffuseColor.rgb * vec3(0.3, 0.13, 0.13);
}
#endif
#ifdef SURFACE_STONE
{
  // Rows of carved signs, each its own small mirrored pattern. More of them light as it wakes.
  float foot = length(fwidth(vLocal));
  vec2 q = flat_(vLocal) / vec2(9.0, 13.0);
  float row = floor(q.y);
  vec2 cell = floor(q);
  vec2 dot_ = floor(fract(q) * vec2(5.0, 7.0));
  float inked = step(0.5, dot_.x) * step(dot_.x, 3.5) * step(0.5, dot_.y) * step(dot_.y, 5.5);
  float carved = step(0.42, hash(cell * 7.0 + vec2(abs(dot_.x - 2.0), dot_.y) * 1.7 + 3.0));
  float written = step(0.72, hash(vec2(row, 5.0))) * step(0.12, hash(cell + 40.0));
  float woken = smoothstep(0.0, 0.12, surfaceLit * 1.12 - hash(cell + 11.0));
  float near = visible(2.4, foot);
  float sign_ = written * mix(0.24, inked * carved, near);
  color.rgb *= 1.0 - 0.5 * sign_ * near;
  color.rgb += vec3(0.42, 1.0, 0.82) * sign_ * woken * (0.75 + 0.25 * sin(surfaceTime * 1.3 + hash(cell) * 6.0));
}
#endif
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
#endif
#if defined(SURFACE_HULL) || defined(SURFACE_WORKS)
{
  // Lit windows, gathered into districts.
  float foot = length(fwidth(vLocal));
  vec2 q = plates(vLocal);
  float district = smoothstep(0.55, 0.8, grain(vLocal / 1900.0 + 40.0));
  float lit = step(0.9, hash(floor(q / 28.0))) * step(max(abs(fract(q.x / 28.0) - 0.5), abs(fract(q.y / 28.0) - 0.5)), 0.22);
  float near = visible(28.0, foot);
#ifdef SURFACE_WORKS
  color.rgb += vec3(0.25, 0.85, 1.0) * (workLines(vLocal, foot).y + district * mix(0.03, lit, near) * 0.7);
#else
  color.rgb += vec3(1.0, 0.72, 0.4) * district * mix(0.05, lit, near);
#endif
}
#endif
#ifdef SURFACE_PANEL
{
  float foot = length(fwidth(vLocal));
  vec2 q = flat_(vLocal) / vec2(4.0, 5.5);
  vec2 inset = abs(fract(q) - 0.5);
  // Windows belong in walls, not floors and ceilings.
  vec3 facing = abs(cross(dFdx(vLocal), dFdy(vLocal)));
  float wall = step(facing.y, max(facing.x, facing.z));
  float block = wall * step(0.8, hash(floor(flat_(vLocal) / vec2(28.0, 22.0)) + 3.0));
  float lit = block * step(0.45, hash(floor(q))) * step(inset.x, 0.28) * step(inset.y, 0.2);
  color.rgb += vec3(1.0, 0.8, 0.52) * lit * visible(4.0, foot) * 0.8;
}
#endif
#ifdef SURFACE_CITY
{
  // Rows of windows on every wall. From far off they blur into a glow, so the whole city shines.
  float foot = length(fwidth(vLocal));
  vec2 at = flat_(vLocal);
  vec2 q = at / vec2(7.0, 9.0);
  vec2 inset = abs(fract(q) - 0.5);
  vec2 block = floor(at / vec2(42.0, 63.0));
  float busy = 0.12 + 0.6 * step(0.42, hash(block + 5.0)) * hash(block + 9.0);
  float lit = step(1.0 - busy, hash(floor(q))) * step(inset.x, 0.3) * step(inset.y, 0.26);
  vec3 tone = mix(vec3(1.0, 0.76, 0.46), vec3(0.72, 0.86, 1.0), step(0.7, hash(block + 21.0)));
  color.rgb += tone * mix(busy * 0.2, lit * (0.6 + 0.5 * hash(floor(q) + 2.0)), visible(7.0, foot));
}
#endif
#ifdef SURFACE_LAND
{
  // The inside of the shell: countryside under a sun that never sets.
  float foot = length(fwidth(vLocal));
  vec2 q = plates(vLocal);
  float wide = grain(vLocal / 5200.0 + 9.0) * 0.62 + grain(vLocal / 1900.0 + 31.0) * 0.26;
  wide += (grain(TURN * vLocal / 620.0) - 0.5) * 0.14 * visible(620.0, foot);
  float fine = 0.0;
  float size = 260.0;
  vec3 p = vLocal;
  for (int i = 0; i < 4; i++) {
    p = TURN * p;
    fine += (grain(p / size) - 0.5) * visible(size, foot);
    size *= 0.42;
  }
  vec2 plot = floor(q / 340.0);
  vec3 crop = mix(vec3(0.36, 0.42, 0.14), vec3(0.72, 0.58, 0.26), hash(plot));
  crop = mix(crop, vec3(0.2, 0.36, 0.14), step(0.6, hash(plot + 7.0)));
  crop *= 1.0 - 0.4 * seams(q + 170.0, 340.0, 9.0, foot);
  vec3 land = mix(crop, vec3(0.1, 0.22, 0.09), smoothstep(0.5, 0.56, wide));
  land = mix(land, vec3(0.5, 0.46, 0.42), smoothstep(0.62, 0.7, wide));
  land = mix(vec3(0.04, 0.2, 0.27), land, smoothstep(0.36, 0.375, wide));
  land = mix(land, vec3(0.78, 0.68, 0.46), smoothstep(0.02, 0.0, abs(wide - 0.378)) * 0.6);
  land *= 1.0 + fine * mix(0.2, 0.7, smoothstep(0.36, 0.38, wide));
  // Great ribs hold it all up.
  float rib = seams(q, 5200.0, 95.0, foot);
  land = mix(land, vec3(0.44, 0.42, 0.4) * (1.0 + fine * 0.3), rib);
  float haze = 1.0 - exp(-length(vPositionW - vEyePosition.xyz) / 30000.0);
  color.rgb = mix(land * color.rgb * 1.25, color.rgb * vec3(0.62, 0.52, 0.44), haze * 0.7);
}
#endif`;

const KINDS = ['rock', 'gas', 'star', 'hull', 'works', 'land', 'panel', 'wreck', 'stone', 'city', 'plasma', 'blaze', 'core', 'burst', 'cinder', 'flesh'] as const;
export type SurfaceKind = (typeof KINDS)[number];

const flagOf = (kind: SurfaceKind): string => `SURFACE_${kind.toUpperCase()}`;

/** Leaves round holes for these doors. */
const cutOut = (doors: Door[]): string => doors.map(({ axis, radius }) => `
{
  vec3 axis = vec3(${[axis.x, axis.y, axis.z].map((n) => n.toFixed(6)).join(', ')});
  float along = dot(vLocal, axis);
  if (along > 0.0 && length(vLocal - axis * along) < ${radius.toFixed(1)}) discard;
}`).join('');

/** Dark rooms, lit by what still glows in them and by the lamp on the ship. Everything is as the hull sees it. */
export interface Gloom {
  rooms: Block[];
  lights: { at: Vec3; colour: Vec3; reach: number; flicker: number }[];
}

const glsl = (v: Vec3): string => `vec3(${[v.x, v.y, v.z].map((n) => n.toFixed(4)).join(', ')})`;

const darken = ({ rooms, lights }: Gloom): string => `
if (${rooms.map(({ at, half }) => `all(lessThan(abs(vLocal - ${glsl(at)}), ${glsl(add(half, vec(1.5, 1.5, 1.5)))}))`).join(' || ')}) {
  vec3 lit = vec3(0.016, 0.018, 0.024);
  vec3 ray = vPositionW - lampAt;
  float range = length(ray);
  ray /= range;
  float beam = smoothstep(0.78, 0.98, dot(ray, lampWay));
  lit += vec3(1.0, 0.94, 0.82) * clamp(dot(normalW, -ray), 0.0, 1.0) * (beam * 1.25 / (1.0 + range * range / 60000.0) + 0.16 / (1.0 + range * range / 5000.0));
  vec3 face = normalize(cross(dFdx(vLocal), dFdy(vLocal)));
  ${lights.map(({ at, colour, reach, flicker }, i) => `{
    vec3 to = ${glsl(at)} - vLocal;
    float away = length(to);
    float alive = 1.0 - ${flicker.toFixed(3)} * step(0.62, grain(vec3(surfaceTime * 5.0, ${i}.5, 3.0)));
    lit += ${glsl(colour)} * alive * abs(dot(face, to / away)) / (1.0 + away * away / ${(reach * reach).toFixed(1)});
  }`).join('\n  ')}
  color.rgb = baseColor.rgb * vDiffuseColor.rgb * lit;
}`;

/** Adds close-up detail to the material of something enormous. */
/** Copies of one mesh are drawn at many sizes, and the pattern keeps its own. */
const LOCAL = `#ifdef THIN_INSTANCES
vLocal = position * length(world0.xyz) + fract(world3.xyz / 7919.0) * 900.0;
#else
vLocal = position;
#endif
#ifdef VERTEXCOLOR
// The engine only passes this on for things that can be seen through.
vGlow = color.a;
#endif`;

export class Surface extends MaterialPluginBase {
  time = 0;
  /** How much of the writing on ancient stone glows, from 0 to 1. */
  lit = 1;
  /** Where the ship's lamp shines from, and which way. */
  readonly lamp = { at: vec(), way: vec(0, 0, 1) };

  constructor(
    material: StandardMaterial, private readonly kind: SurfaceKind, private readonly noise: BaseTexture, private readonly doors: Door[] = [],
    private readonly gloom: Gloom | null = null,
  ) {
    super(material, 'Surface', 200, { ...Object.fromEntries(KINDS.map((k) => [flagOf(k), false])), SURFACE_DOORS: '0' });
    this._enable(true);
  }

  override getClassName(): string {
    return 'Surface';
  }

  override prepareDefines(defines: Record<string, unknown>): void {
    for (const kind of KINDS) defines[flagOf(kind)] = this.kind === kind;
    // The doors are written into the shader, so shells with different ones must not share it.
    let sum = 0;
    for (const c of cutOut(this.doors) + (this.gloom ? darken(this.gloom) : '')) sum = (Math.imul(sum, 31) + c.charCodeAt(0)) >>> 0;
    defines['SURFACE_DOORS'] = String(sum % 1e6);
  }

  override isReadyForSubMesh(): boolean {
    return this.noise.isReady();
  }

  override getSamplers(samplers: string[]): void {
    samplers.push('grainMap');
  }

  override getUniforms(): { ubo: { name: string; size: number; type: string }[]; fragment: string } {
    return {
      ubo: [{ name: 'surfaceTime', size: 1, type: 'float' }, { name: 'surfaceLit', size: 1, type: 'float' }, { name: 'lampAt', size: 3, type: 'vec3' }, { name: 'lampWay', size: 3, type: 'vec3' }],
      fragment: 'uniform float surfaceTime;\nuniform float surfaceLit;\nuniform vec3 lampAt;\nuniform vec3 lampWay;',
    };
  }

  override bindForSubMesh(uniforms: UniformBuffer): void {
    uniforms.updateFloat('surfaceTime', this.time);
    uniforms.updateFloat('surfaceLit', this.lit);
    const { at, way } = this.lamp;
    uniforms.updateFloat3('lampAt', at.x, at.y, at.z);
    uniforms.updateFloat3('lampWay', way.x, way.y, way.z);
    uniforms.setTexture('grainMap', this.noise);
  }

  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex') {
      return { CUSTOM_VERTEX_DEFINITIONS: VARYING, CUSTOM_VERTEX_MAIN_END: LOCAL };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: TOOLS,
      // The base class asks for this once before the doors are set, to learn which places are written to.
      CUSTOM_FRAGMENT_MAIN_BEGIN: cutOut(this.doors ?? []),
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: DIFFUSE, 
      // The dark hides lit windows, but writing in stone shines in it.
      CUSTOM_FRAGMENT_BEFORE_FOG: this.gloom ? (this.kind === 'stone' ? darken(this.gloom) + GLOW : GLOW + darken(this.gloom)) : GLOW,
    };
  }
}
