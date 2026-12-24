import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { PATTERNS, type Skin } from '../../sim/race/skins';

/** The colours of a place, by day or by night. */
export interface Mood {
  zenith: string;
  middle: string;
  horizon: string;
  sun: string;
  /** Rock, from the bottom of a cliff to the top. */
  rock: [string, string, string, string];
  /** The lights along the left of the track, and the right. */
  left: string;
  right: string;
  /** Metres at which the haze hides about two thirds of what is behind it. */
  haze: number;
  /** What the track is made of: its colour, and whether it is metal or marble. */
  road?: { colour: string; marble: boolean };
  /** Which sky there is above it. */
  heaven?: 'ringed' | 'smoke' | 'dawn' | 'day';
}

const SKY = `
uniform vec3 zenith;
uniform vec3 middle;
uniform vec3 horizon;
uniform vec3 sunColour;
uniform vec3 sunWay;
uniform float haze;
vec3 skyColour(vec3 ray) {
  float up = clamp(ray.y, 0.0, 1.0);
  vec3 c = mix(horizon, middle, smoothstep(0.0, 0.22, up));
  c = mix(c, zenith, smoothstep(0.12, 0.62, up));
  float towards = max(dot(ray, sunWay), 0.0);
  return c + sunColour * (pow(towards, 5.0) * 0.22 + pow(towards, 40.0) * 0.3);
}
// Far things take on the colour of the sky behind them, and low ground sits in thicker air.
vec3 hazed(vec3 c, vec3 ray, float range, float height) {
  float thick = 1.0 + 0.9 * exp(-max(height + 40.0, 0.0) / 60.0);
  float clear = exp(-pow(range * thick / haze, 1.35));
  vec3 air = skyColour(normalize(vec3(ray.x, max(ray.y, 0.015), ray.z)));
  return mix(air, c, clear);
}
`;

const NOISE2 = `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

// Shared by everything solid. The second number of `uv` is when somebody in the crowd jumps, and the first is how high.
Effect.ShadersStore['raceSolidVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec4 color;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float time;
uniform float cheer;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec4 vTint;
void main() {
  vec4 at = world * vec4(position, 1.0);
  at.y += uv.x * abs(sin(time * (3.0 + fract(uv.y) * 2.5) + uv.y)) * cheer;
  vWorld = at.xyz;
  vNormalW = normalize(mat3(world) * normal);
  vTint = color;
  gl_Position = viewProjection * at;
}`;

Effect.ShadersStore['raceSolidFragmentShader'] = `
precision highp float;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec4 vTint;
uniform vec3 eye;
uniform float shine;
${SKY}
void main() {
  vec3 toEye = eye - vWorld;
  float range = length(toEye);
  vec3 ray = -toEye / range;
  vec3 n = normalize(vNormalW);
  if (dot(n, ray) > 0.0) n = -n;
  vec3 light = mix(horizon * 0.34, middle * 0.75 + 0.16, n.y * 0.5 + 0.5) + sunColour * max(dot(n, sunWay), 0.0) * 0.95;
  vec3 c = vTint.rgb * light;
  if (shine > 0.0) {
    vec3 off = reflect(ray, n);
    float edge = pow(1.0 - max(dot(-ray, n), 0.0), 3.0);
    c = mix(c, skyColour(vec3(off.x, abs(off.y), off.z)), shine * (0.1 + 0.6 * edge));
    c += sunColour * pow(max(dot(off, sunWay), 0.0), 60.0) * shine;
  }
  // The last number says how much of its own light it gives.
  c = mix(c, vTint.rgb * 1.18, vTint.a);
  gl_FragColor = vec4(hazed(c, ray, range * (1.0 - vTint.a * 0.35), vWorld.y), 1.0);
}`;

// The painted panels of a racer. The pattern is worked out from where a point is on the racer, in metres.
Effect.ShadersStore['raceSkinVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vAt;
varying vec3 vSide;
void main() {
  vec4 at = world * vec4(position, 1.0);
  vWorld = at.xyz;
  vNormalW = normalize(mat3(world) * normal);
  vAt = position;
  vSide = normal;
  gl_Position = viewProjection * at;
}`;

Effect.ShadersStore['raceSkinFragmentShader'] = `
precision highp float;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vAt;
varying vec3 vSide;
uniform vec3 eye;
uniform float shine;
uniform float time;
uniform float pattern;
uniform vec3 first;
uniform vec3 second;
uniform vec3 third;
${SKY}
vec2 rand(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float soft(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rand(i).x, rand(i + vec2(1.0, 0.0)).x, f.x), mix(rand(i + vec2(0.0, 1.0)).x, rand(i + vec2(1.0, 1.0)).x, f.x), f.y);
}
// Distance to the nearest edge between cells, and a number for the cell.
vec2 cells(vec2 p) {
  vec2 i = floor(p), f = fract(p), away = vec2(8.0), at = vec2(0.0), id = vec2(0.0);
  float best = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), r = g + rand(i + g) * 0.86 + 0.07 - f;
    float d = dot(r, r);
    if (d < best) { best = d; at = r; id = i + g; }
  }
  float edge = 8.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 g = vec2(float(x), float(y)), r = g + rand(i + g) * 0.86 + 0.07 - f;
    if (dot(at - r, at - r) > 0.0001) edge = min(edge, dot(0.5 * (at + r), normalize(r - at)));
  }
  return vec2(edge, rand(id).x);
}
// The colour of the paint, and in the last number how much it glows.
vec4 painted(vec2 p) {
  if (pattern < 0.5) return vec4(first, 0.0);
  if (pattern < 1.5) {
    vec2 q = floor(p * 1.7);
    float fade = smoothstep(2.6, -1.8, p.y);
    return vec4(mix(first, mix(first, mod(q.x + q.y, 2.0) < 0.5 ? second : third, 0.92), step(0.5, fade + (rand(q).x - 0.5) * 0.5)), 0.0);
  }
  if (pattern < 2.5) {
    vec2 c = cells(p * 1.5 + 3.0);
    float heat = (0.55 + 0.45 * sin(time * 1.7 + c.y * 9.0)) * smoothstep(3.4, -2.6, p.y) * 1.3;
    float crack = smoothstep(0.1, 0.015, c.x) * heat;
    return vec4(mix(first * (0.8 + c.y * 0.5), mix(second, third, crack), crack), crack * 0.95);
  }
  if (pattern < 3.5) {
    float hair = soft(vec2(p.x * 9.0, p.y * 1.4 + soft(p * 2.0) * 1.5));
    float mane = smoothstep(0.35, -1.9, p.y + (hair - 0.5) * 2.4);
    vec3 fur = mix(first, third, smoothstep(2.0, 4.6, p.y) * 0.7) * (0.86 + hair * 0.24);
    return vec4(mix(fur, mix(second, first, hair * 0.45), mane), 0.0);
  }
  if (pattern < 4.5) {
    vec2 q = p * 1.25;
    vec2 s = vec2(1.0, 1.7320508);
    vec4 h = vec4(floor(q / s) + 0.5, floor((q - vec2(0.5, 0.866)) / s) + 0.5);
    vec4 r = vec4(q - h.xy * s, q - (h.zw + 0.5) * s);
    bool one = dot(r.xy, r.xy) < dot(r.zw, r.zw);
    vec2 d = abs(one ? r.xy : r.zw), at = one ? h.xy : h.zw + 7.0;
    float edge = 0.5 - max(dot(d, normalize(s)), d.x);
    float dark = step(0.5, mod(floor(at.x) + floor(at.y) * 2.0, 3.0)) < 0.5 ? 1.0 : 0.0;
    return vec4(mix(mix(first, second, dark), third * 0.55, smoothstep(0.05, 0.02, edge)), 0.0);
  }
  if (pattern < 5.5) {
    float band = p.y * 0.95 + sin(p.x * 2.4 + p.y * 1.3) * 0.16 + 20.0;
    float n = mod(floor(band), 5.0);
    vec3 flag = n < 0.5 ? vec3(0.13, 0.32, 0.72) : n < 1.5 ? vec3(0.96, 0.95, 0.9) : n < 2.5 ? vec3(0.8, 0.12, 0.12) : n < 3.5 ? vec3(0.1, 0.5, 0.24) : vec3(0.98, 0.76, 0.16);
    float script = step(0.62, soft(vec2(p.x * 15.0, floor(p.y * 9.0) * 3.1))) * step(0.3, fract(p.y * 9.0)) * step(0.2, fract(band)) * step(fract(band), 0.8);
    return vec4(mix(mix(flag, flag * 0.5, script * 0.55), first, smoothstep(0.05, 0.02, abs(fract(band + 0.5) - 0.5)) * 0.8), 0.0);
  }
  if (pattern < 6.5) {
    vec2 q = p * vec2(1.6, 1.15);
    q.x += mod(floor(q.y), 2.0) * 0.5;
    vec2 i = floor(q), f = fract(q);
    float n = rand(i + 4.0).x;
    vec3 brick = n < 0.3 ? first : n < 0.58 ? second : n < 0.84 ? third : vec3(0.16, 0.62, 0.27);
    float gap = min(min(f.x, 1.0 - f.x) / 1.6, min(f.y, 1.0 - f.y) / 1.15);
    float stud = length((fract(f * vec2(2.0, 2.0)) - 0.5) * vec2(0.62, 0.86));
    brick *= 1.0 + 0.18 * smoothstep(0.24, 0.2, stud) - 0.22 * smoothstep(0.04, 0.0, abs(stud - 0.24));
    return vec4(brick * (0.45 + 0.55 * smoothstep(0.01, 0.035, gap)), 0.0);
  }
  if (pattern < 7.5) {
    vec2 c = cells(p * 0.85 + 11.0);
    float line = smoothstep(0.045, 0.0, c.x), frost = soft(p * 7.0) * smoothstep(0.3, 0.0, c.x);
    return vec4(mix(first * (0.7 + c.y * 1.1), second, line * 0.85 + frost * 0.3) + third * 0.12 * c.y, line * 0.35);
  }
  if (pattern < 8.5) {
    vec2 q = p * vec2(1.35, 0.95);
    q.x += mod(floor(q.y), 2.0) * 0.5;
    vec2 f = fract(q) - vec2(0.5, 0.42);
    f.y *= 1.15;
    float d = length(f * vec2(1.0, 1.0 + f.y * 0.5));
    float barbs = 0.8 + 0.3 * sin(atan(f.y, f.x) * 26.0);
    vec3 c = mix(first, second, smoothstep(0.62, 0.3, d) * barbs);
    c = mix(c, third, smoothstep(0.36, 0.32, d));
    c = mix(c, vec3(0.05, 0.65, 0.72), smoothstep(0.25, 0.22, d));
    c = mix(c, vec3(0.07, 0.08, 0.34), smoothstep(0.15, 0.12, length(f - vec2(0.0, 0.02))));
    return vec4(c, 0.1 * smoothstep(0.36, 0.32, d));
  }
  if (pattern < 9.5) {
    float blot = soft(p * 0.75 + 5.3) * 0.7 + soft(p * 1.9 + 1.7) * 0.3;
    vec3 c = mix(first, second, smoothstep(0.475, 0.5, blot + smoothstep(3.0, -3.0, p.y) * 0.16));
    // A pink nose.
    return vec4(mix(c, third, smoothstep(3.0, 3.1, p.y) * step(abs(p.x), 0.6)), 0.0);
  }
  if (pattern < 10.5) return vec4(mix(third, second, 0.5 + 0.5 * sin(p.y * 1.3 + p.x * 0.7)), 0.0);
  if (pattern < 11.5) {
    vec2 q = p * 2.1, i = floor(q), f = fract(q) - 0.5;
    float n = rand(i).x, w = 0.055;
    float d = n < 0.35 ? abs(f.x) : n < 0.6 ? abs(f.y) : n < 0.8 ? min(abs(length(f - 0.5) - 0.5), abs(length(f + 0.5) - 0.5)) : min(abs(length(f - vec2(0.5, -0.5)) - 0.5), abs(length(f - vec2(-0.5, 0.5)) - 0.5));
    float line = smoothstep(w, w * 0.4, d), pad = smoothstep(0.17, 0.14, length(f)) * step(0.82, rand(i + 9.0).y);
    float pulse = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(p.y * 1.6 - time * 5.0 + n), 4.0);
    return vec4(mix(mix(first, second, line * pulse), third, pad), max(line * pulse, 0.0) * 0.9);
  }
  if (pattern < 12.5) {
    vec2 q = p * 1.5;
    float a = cells(q + vec2(sin(time * 0.6 + q.y), cos(time * 0.5 + q.x)) * 0.22).x;
    float b = cells(q * 1.4 + 6.0 - vec2(sin(time * 0.5 + q.x), cos(time * 0.7)) * 0.2).x;
    float net = smoothstep(0.13, 0.0, a) + smoothstep(0.1, 0.0, b) * 0.6;
    return vec4(mix(mix(third, first, soft(p * 0.8 + time * 0.1)), second, clamp(net * 0.8, 0.0, 1.0)), clamp(net, 0.0, 1.0) * 0.4);
  }
  if (pattern < 13.5) {
    vec2 q = p * 3.2, i = floor(q);
    vec2 r = rand(i);
    float star = smoothstep(0.16 * r.x + 0.04, 0.0, length(fract(q) - 0.2 - r * 0.6)) * step(0.45, r.y);
    float cloud = soft(p * 0.9 + 2.0) * soft(p * 2.3 + 7.0);
    float twinkle = 0.55 + 0.45 * sin(time * (2.0 + r.x * 4.0) + r.y * 20.0);
    return vec4(mix(first, second, smoothstep(0.12, 0.6, cloud)) + third * star * twinkle, max(star * twinkle, cloud * 0.55));
  }
  if (pattern < 14.5) {
    // A horseshoe magnet: two ends, and bare metal at the tips.
    float ends = step(0.0, p.x);
    vec3 paint = mix(first, second, ends) * (0.92 + 0.1 * step(0.5, fract(p.y * 1.4)));
    return vec4(mix(paint, third, smoothstep(3.0, 3.06, p.y)), 0.0);
  }
  if (pattern < 15.5) {
    // Black doors, and a row of blue lights that take turns.
    vec3 paint = mix(first, second, step(-1.6, p.y) * step(p.y, 1.1));
    float row = smoothstep(0.16, 0.12, abs(p.y + 2.1));
    float turn = step(0.0, sin(time * 9.0 + step(0.0, p.x) * 3.14159));
    return vec4(mix(paint, mix(third * 0.3, third + 0.15, turn), row), row * turn);
  }
  if (pattern < 16.5) {
    // Stickers, round ones and square ones, none of them quite straight.
    vec3 paint = first;
    vec2 q = p * 0.82, i = floor(q), r = rand(i + 5.0), b = rand(i + 31.0);
    vec2 f = fract(q) - 0.5 - (r - 0.5) * 0.2;
    float turn = (b.x - 0.5) * 1.3;
    f = vec2(cos(turn) * f.x - sin(turn) * f.y, sin(turn) * f.x + cos(turn) * f.y);
    float d = b.y < 0.5 ? length(f) : max(abs(f.x), abs(f.y) * 1.35);
    float inner = r.x < 0.34 ? step(0.0, f.x * f.y) : r.x < 0.67 ? step(abs(f.x), 0.1) : step(length(f), 0.13);
    vec3 ink = r.y < 0.22 ? second : r.y < 0.44 ? third : r.y < 0.62 ? vec3(0.85, 0.16, 0.24) : r.y < 0.8 ? vec3(0.12, 0.58, 0.36) : vec3(0.42, 0.22, 0.64);
    paint = mix(paint, paint * 0.55, smoothstep(0.46, 0.42, d));
    paint = mix(paint, vec3(0.86), smoothstep(0.43, 0.415, d));
    paint = mix(paint, mix(ink, vec3(0.95, 0.84, 0.55), inner), smoothstep(0.38, 0.365, d));
    return vec4(paint, 0.0);
  }
  if (pattern < 17.5) {
    // Nearly nothing: panels that hardly show, and one thin line.
    vec2 q = p * vec2(0.9, 0.7);
    float panel = rand(floor(q)).x;
    float line = smoothstep(0.05, 0.02, abs(abs(p.x) - 0.42 - 0.12 * p.y));
    return vec4(mix(mix(first, third, panel * 0.6), second, line), line * 0.9);
  }
  if (pattern < 18.5) {
    // Stalks along it, with pairs of leaves.
    vec2 q = vec2(mod(p.x + 0.7, 1.4) - 0.7, p.y * 1.7);
    float stalk = smoothstep(0.05, 0.02, abs(q.x));
    vec2 f = vec2(abs(q.x), fract(q.y) - 0.5);
    f = vec2(f.x * 0.8 + f.y * 0.6, f.y * 0.8 - f.x * 0.6) - vec2(0.17, -0.12);
    float leaf = smoothstep(0.02, -0.02, length(f * vec2(1.0, 2.5)) - 0.21);
    float cloth = 0.9 + 0.14 * sin(p.x * 5.0 + sin(p.y * 2.0));
    vec3 c = mix(first, third, smoothstep(1.2, 2.2, abs(p.x)) * 0.8) * cloth;
    return vec4(mix(c, second, max(stalk, leaf)), 0.0);
  }
  if (pattern < 19.5) {
    // Blue flowers on white, with a gold line round the rim.
    vec2 q = p * 1.05 + 0.5, i = floor(q), r = rand(i + 3.0);
    vec2 f = fract(q) - 0.5 - (r - 0.5) * 0.24;
    float d = length(f), a = atan(f.y, f.x) + r.x * 6.0;
    float bloom = smoothstep(0.02, -0.02, d - 0.19 - 0.09 * cos(a * 6.0)) * (0.7 + 0.3 * step(0.1, d));
    float ring = smoothstep(0.03, 0.01, abs(d - 0.1));
    float vine = smoothstep(0.05, 0.02, abs(sin(p.x * 2.1 + sin(p.y * 2.6) * 0.9) * 0.4)) * 0.75;
    vec3 c = mix(first, second, max(bloom, vine));
    c = mix(c, first, ring * bloom);
    return vec4(mix(c, third, smoothstep(0.09, 0.05, abs(abs(p.x) - 1.7))), 0.0);
  }
  if (pattern < 20.5) {
    // Steps up, and steps down, in gold on green stone.
    float grain = soft(p * 1.6) * 0.6 + soft(p * 5.0) * 0.4;
    vec3 c = mix(third, first, smoothstep(0.25, 0.7, grain));
    vec2 q = vec2(p.x * 2.2, p.y * 0.9);
    float row = floor(q.y), along = fract(q.x * 0.5 + row * 0.5) * 2.0 - 1.0;
    float stair = floor(abs(along) * 4.0) / 4.0, up = fract(q.y);
    float line = smoothstep(0.13, 0.1, abs(up - 0.12 - stair * 0.72));
    float eye = step(max(abs(along) * 1.1, abs(up - 0.72)), 0.12);
    return vec4(mix(c, second, max(line, eye)), 0.0);
  }
  // Scales, each over the next, with a light under some of them.
  vec2 q = p * vec2(2.1, 2.5);
  float best = 0.0, n = 0.0;
  for (int k = 0; k < 2; k++) {
    float row = floor(q.y) + float(k);
    vec2 at = vec2(floor(q.x + mod(row, 2.0) * 0.5) + 0.5 - mod(row, 2.0) * 0.5, row);
    float d = length((q - at) * vec2(1.0, 0.72));
    if (d < 0.72 && best < 0.5) { best = 1.0 - d * 0.6; n = rand(at + 2.0).x; q.y += 0.0; }
  }
  float rim = smoothstep(0.66, 0.58, best);
  float lit = step(0.8, n) * (0.5 + 0.5 * sin(time * 1.6 + n * 60.0));
  vec3 c = mix(first, second, clamp((best - 0.57) * 2.1, 0.0, 1.0) * (0.55 + 0.45 * n));
  c = mix(c, first * 0.4, rim);
  return vec4(mix(c, third, lit * 0.75 * (1.0 - rim)), lit * 0.55 * (1.0 - rim));
}
void main() {
  vec3 toEye = eye - vWorld;
  float range = length(toEye);
  vec3 ray = -toEye / range;
  vec3 n = normalize(vNormalW);
  if (dot(n, ray) > 0.0) n = -n;
  // Laid over the top like cloth, and up the sides.
  vec3 side = abs(vSide);
  vec2 p = side.x > side.y && side.x > side.z ? vec2(vAt.y * 1.0 + vAt.x, vAt.z) : side.y > side.z ? vAt.xz : vec2(vAt.x, vAt.y + vAt.z);
  vec4 paint = painted(p);
  // Too far away to see the pattern, and it would only flicker.
  paint = mix(paint, vec4(mix(first, second, 0.3), paint.a * 0.5), smoothstep(110.0, 260.0, range));
  vec3 light = mix(horizon * 0.34, middle * 0.75 + 0.16, n.y * 0.5 + 0.5) + sunColour * max(dot(n, sunWay), 0.0) * 0.95;
  vec3 c = paint.rgb * light;
  vec3 off = reflect(ray, n);
  float edge = pow(1.0 - max(dot(-ray, n), 0.0), 3.0);
  c = mix(c, skyColour(vec3(off.x, abs(off.y), off.z)) * mix(vec3(1.0), paint.rgb * 1.3, step(1.0, shine)), min(shine * (0.1 + 0.6 * edge), 0.9));
  c += sunColour * pow(max(dot(off, sunWay), 0.0), 60.0) * min(shine, 1.0);
  c = mix(c, paint.rgb * 1.25, clamp(paint.a, 0.0, 1.0));
  gl_FragColor = vec4(hazed(c, ray, range, vWorld.y), 1.0);
}`;

Effect.ShadersStore['raceLandVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec3 bore;
uniform mat4 viewProjection;
varying vec3 vWorld;
varying vec2 vNear;
varying vec3 vBore;
void main() {
  vBore = bore;
  vWorld = position;
  vNear = uv;
  gl_Position = viewProjection * vec4(position, 1.0);
}`;

Effect.ShadersStore['raceLandFragmentShader'] = `
precision highp float;
varying vec3 vWorld;
varying vec2 vNear;
varying vec3 vBore;
uniform vec3 eye;
uniform vec3 rockA;
uniform vec3 rockB;
uniform vec3 rockC;
uniform vec3 rockD;
uniform vec3 leftGlow;
uniform vec3 rightGlow;
${SKY}${NOISE2}
void main() {
  // Leaves a hole where a tube goes through.
  if (vBore.z > 0.5 && vBore.y > -6.0 && length(vec2(vBore.x, max(vBore.y, 0.0))) < 1.0) discard;
  vec3 toEye = eye - vWorld;
  float range = length(toEye);
  vec3 ray = -toEye / range;
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(n, ray) > 0.0) n = -n;
  // Layers of rock, bent a little, with thin dark lines between them.
  float bend = noise(vWorld.xz / 210.0) * 26.0 + noise(vWorld.xz / 47.0) * 5.0;
  float layer = (vWorld.y + bend) / 17.0;
  float which = hash(vec2(floor(layer), 3.7));
  float rise = clamp((vWorld.y + 60.0) / 270.0, 0.0, 1.0);
  vec3 c = mix(mix(rockA, rockB, smoothstep(0.0, 0.35, rise)), mix(rockC, rockD, smoothstep(0.5, 1.0, rise)), smoothstep(0.25, 0.6, rise));
  c *= 0.72 + 0.5 * which;
  float seam = abs(fract(layer) - 0.5);
  c *= 1.0 - 0.4 * smoothstep(0.42, 0.5, seam) * exp(-range / 900.0);
  // Dust lies on whatever is level.
  float flatness = smoothstep(0.62, 0.92, n.y);
  c = mix(c, rockC * 1.04, flatness * 0.75);
  float grain = noise(vWorld.xz * 0.35 + vWorld.y * 0.3) * 0.5 + noise(vWorld.zy * 0.8 + vWorld.x) * 0.5;
  c *= 1.0 + (grain - 0.5) * 0.5 * exp(-range / 500.0);
  vec3 light = mix(horizon * 0.3, middle * 0.7 + 0.12, n.y * 0.5 + 0.5) + sunColour * max(dot(n, sunWay), 0.0) * 1.05;
  c *= light;
  // The lights of the track fall on the rock beside it.
  c += mix(leftGlow, rightGlow, vNear.y) * vNear.x * vNear.x * (0.25 + 0.5 * grain) * 0.55;
  gl_FragColor = vec4(hazed(c, ray, range, vWorld.y), 1.0);
}`;

Effect.ShadersStore['raceTrackVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec4 color;
attribute vec2 uv;
uniform mat4 viewProjection;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec2 vLie;
varying vec4 vKind;
void main() {
  vWorld = position;
  vNormalW = normal;
  vLie = uv;
  vKind = color;
  gl_Position = viewProjection * vec4(position, 1.0);
}`;

// \`vLie\` is metres to the right of the middle, and metres from the start line. \`vKind\` holds half the width, how
// sharply it bends, whether it is in a tube, and whether this is the road (0) or a wall (1).
Effect.ShadersStore['raceTrackFragmentShader'] = `
precision highp float;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec2 vLie;
varying vec4 vKind;
uniform vec3 eye;
uniform vec3 leftGlow;
uniform vec3 rightGlow;
uniform float time;
uniform float beat;
uniform vec3 road;
uniform float marble;
${SKY}${NOISE2}
void main() {
  vec3 toEye = eye - vWorld;
  float range = length(toEye);
  vec3 ray = -toEye / range;
  vec3 n = normalize(vNormalW);
  if (dot(n, ray) > 0.0) n = -n;
  float x = vLie.x, s = vLie.y;
  float half_ = vKind.x;
  vec3 glow = x < 0.0 ? leftGlow : rightGlow;
  float soft = max(fwidth(s), 0.001);
  float softX = max(fwidth(x), 0.001);
  // Fine marks shimmer in the distance unless they fade away first.
  float fine = clamp(1.0 - soft / 3.0, 0.0, 1.0);
  vec3 c;
  if (vKind.a > 0.5) {
    float up = clamp(x, 0.0, 1.0);
    glow = vKind.g > 0.5 ? rightGlow : leftGlow;
    c = vec3(0.09, 0.085, 0.13) * (0.7 + 0.3 * smoothstep(0.02, 0.1, abs(fract(s / 6.0) - 0.5)));
    c += glow * (0.18 * exp(-(1.0 - up) * 3.0));
    // Lights run along the wall the way the race goes.
    float run = smoothstep(0.55, 1.0, fract(s / 84.0 - time * 1.3)) * fine;
    float strip = smoothstep(0.74, 0.8, up);
    c = mix(c, glow * (1.05 + 0.9 * run), strip);
    c = mix(c, glow * 0.8, smoothstep(0.1, 0.0, abs(up - 0.42)) * 0.35);
  } else {
    float grit = noise(vWorld.xz * 1.7) * 0.6 + noise(vWorld.xz * 6.0) * 0.4;
    c = road * (0.85 + 0.3 * grit * exp(-range / 160.0));
    if (marble > 0.5) {
      // Pale stone with veins, laid with flowers of gold.
      float vein = abs(noise(vec2(x * 0.16, s * 0.07)) + noise(vec2(x * 0.5, s * 0.23)) * 0.5 - 0.75);
      c *= 1.0 - 0.3 * smoothstep(0.07, 0.0, vein) * fine;
      vec2 q = vec2(x, mod(s, 72.0) - 36.0);
      float r = length(q), turn = atan(q.y, q.x);
      float petal = 4.4 + 4.6 * abs(cos(turn * 4.0));
      float gold = smoothstep(0.35 + soft, 0.12, abs(r - petal)) + smoothstep(0.4 + soft, 0.15, abs(r - 10.4));
      gold += smoothstep(0.3 + softX, 0.1, abs(abs(x) - half_ * 0.72));
      c = mix(c, vec3(0.86, 0.6, 0.2), clamp(gold, 0.0, 1.0) * fine * 0.85);
    }
    // Plates.
    float seam = smoothstep(0.05 + soft / 12.0, 0.0, abs(fract(s / 12.0) - 0.5) - 0.0) * 0.5 * fine;
    seam = max(seam, smoothstep(0.12 + softX, 0.0, abs(abs(x) - half_ * 0.5)) * 0.5 * fine);
    c *= 1.0 - seam * 0.7;
    // Worn darker where everybody goes.
    c *= 0.86 + 0.14 * smoothstep(0.0, half_ * 0.5, abs(x));
    // Dashes down the middle.
    float dash = step(0.62, fract(s / 24.0)) * smoothstep(0.28 + softX, 0.28, abs(x));
    c = mix(c, vec3(0.75, 0.72, 0.8), dash * 0.5 * fine);
    // Bright edges.
    float edge = max(half_ - abs(x), 0.0);
    float line = smoothstep(0.9 + softX, 0.9, abs(edge - 2.2));
    c = mix(c, glow * 1.15, line);
    c += glow * 0.22 * exp(-edge / 4.5);
    // Chequers at the start.
    float lap = s;
    if (lap < 7.0) {
      vec2 sq = floor(vec2(x, lap) / 1.75);
      c = mix(vec3(0.05), vec3(0.95), mod(sq.x + sq.y, 2.0));
    }
    // It is polished enough to hold the sky.
    vec3 off = reflect(ray, n);
    float skim = pow(1.0 - max(dot(-ray, n), 0.0), 4.0);
    vec3 above = mix(skyColour(vec3(off.x, abs(off.y), off.z)), glow * 0.35, vKind.b);
    c = mix(c, above, (0.05 + 0.5 * skim) * (0.75 + 0.25 * grit));
  }
  float lit = mix(1.0, 0.75, vKind.b);
  gl_FragColor = vec4(hazed(c * lit, ray, range * 0.8, vWorld.y), 1.0);
}`;

// What lies far below. It is one wide sheet that goes along with whoever is looking.
const SEA_HEIGHT = `
uniform float clouds;
uniform float water;
float swell(vec2 p) {
  p += time * vec2(1.6, 0.7);
  float big = noise(p / 420.0), mid = noise(p / 150.0 + 9.0), small = noise(p / 58.0 + 31.0);
  return (big * big * 190.0 + mid * 62.0 + small * 22.0) * clouds;
}`;
Effect.ShadersStore['raceSeaVertexShader'] = `
precision highp float;
attribute vec3 position;
uniform mat4 viewProjection;
uniform vec3 eye;
uniform float time;
uniform float level;
varying vec3 vWorld;
${NOISE2}${SEA_HEIGHT}
void main() {
  vec2 at = floor(eye.xz / 60.0) * 60.0 + position.xz;
  vWorld = vec3(at.x, level + swell(at), at.y);
  gl_Position = viewProjection * vec4(vWorld, 1.0);
}`;
Effect.ShadersStore['raceSeaFragmentShader'] = `
precision highp float;
varying vec3 vWorld;
uniform vec3 eye;
uniform float time;
${SKY}${NOISE2}${SEA_HEIGHT}
void main() {
  vec3 toEye = eye - vWorld;
  float range = length(toEye);
  vec3 ray = -toEye / range;
  vec2 p = vWorld.xz;
  vec3 c;
  if (clouds > 0.5) {
    float h = swell(p), e = 9.0;
    vec3 n = normalize(vec3(h - swell(p + vec2(e, 0.0)), e, h - swell(p + vec2(0.0, e))));
    float lit = 0.5 + 0.5 * dot(n, sunWay);
    vec3 shade = mix(zenith * 0.5 + middle * 0.35, middle * 0.55 + horizon * 0.4, smoothstep(10.0, 170.0, h));
    c = mix(shade, horizon * 0.92 + sunColour * 0.2, smoothstep(0.42, 0.9, lit) * smoothstep(0.0, 150.0, h));
    c += sunColour * 0.25 * pow(max(dot(ray, sunWay), 0.0), 6.0);
  } else if (water > 0.5) {
    // Small waves near by, that settle into one dark sheet further off, with a path of light under the moon.
    float near_ = exp(-range / 520.0);
    vec2 q = p / 17.0 + vec2(time * 0.35, time * 0.22), w = p / 6.5 - vec2(time * 0.5, -time * 0.31);
    vec2 slope = vec2(noise(q) - noise(q + vec2(0.6, 0.0)), noise(q) - noise(q + vec2(0.0, 0.6))) + vec2(noise(w) - noise(w + vec2(0.6, 0.0)), noise(w) - noise(w + vec2(0.0, 0.6))) * 0.6;
    vec3 n = normalize(vec3(slope.x * (0.12 + 0.4 * near_), 1.0, slope.y * (0.12 + 0.4 * near_)));
    vec3 off = reflect(ray, n);
    off.y = abs(off.y);
    float skim = pow(1.0 - max(dot(-ray, n), 0.0), 4.0);
    c = mix(zenith * 0.45 + vec3(0.0, 0.02, 0.035), skyColour(off), 0.12 + 0.75 * skim);
    c += sunColour * pow(max(dot(off, sunWay), 0.0), 180.0) * 1.5;
    c += vec3(0.05, 0.4, 0.42) * smoothstep(0.62, 0.9, noise(p / 70.0 + time * 0.05)) * noise(q * 2.0) * near_ * 0.6;
  } else {
    // Dark crust in plates that drift, with the heat showing between them.
    vec2 q = p / 95.0 + vec2(time * 0.012, 0.0);
    q += (vec2(noise(q * 1.7), noise(q * 1.7 + 40.0)) - 0.5) * 1.3;
    float a = noise(q * 2.0), b = noise(q * 5.0 + 3.0);
    float crack = 1.0 - smoothstep(0.0, 0.13, abs(a - 0.5 + (b - 0.5) * 0.22));
    float glow = crack * (0.65 + 0.35 * sin(time * 0.7 + a * 20.0));
    c = mix(vec3(0.05, 0.022, 0.025) * (0.7 + b), mix(vec3(0.9, 0.16, 0.02), vec3(1.5, 0.85, 0.28), glow * glow), glow);
    c += vec3(0.5, 0.1, 0.02) * (0.25 + 0.4 * noise(p / 300.0));
  }
  gl_FragColor = vec4(hazed(c, ray, range * (clouds > 0.5 ? 0.62 : 0.8), 200.0), 1.0);
}`;

Effect.ShadersStore['raceSkyVertexShader'] = `
precision highp float;
attribute vec3 position;
uniform mat4 viewProjection;
uniform vec3 eye;
varying vec3 vRay;
void main() {
  vRay = position;
  gl_Position = (viewProjection * vec4(position * 4000.0 + eye, 1.0)).xyww;
  gl_Position.z = gl_Position.w * 0.99999;
}`;

Effect.ShadersStore['raceSkyFragmentShader'] = `
precision highp float;
varying vec3 vRay;
uniform float time;
uniform float heaven;
${SKY}${NOISE2}
float cloud(vec2 p) { return noise(p) * 0.5 + noise(p * 2.3 + 7.0) * 0.3 + noise(p * 5.1) * 0.2; }
void main() {
  vec3 ray = normalize(vRay);
  vec3 c = skyColour(ray);
  float up = max(ray.y, 0.0);
  // Stars come out at the top first.
  vec3 cell = floor(ray * 190.0);
  float star = hash(cell.xy + cell.z * 17.0);
  vec3 inside = fract(ray * 190.0) - 0.5;
  if (heaven != 1.0 && heaven < 2.5) c += step(0.9925, star) * smoothstep(0.32, 0.0, length(inside)) * smoothstep(0.2, 0.7, up) * (0.6 + 0.4 * sin(time * 2.0 + star * 900.0));
  // The sun, low and wide in the dust.
  float towards = dot(ray, sunWay);
  
  // Photo Finish, with its rings.
  vec3 way = normalize(vec3(0.72, 0.33, 0.62));
  vec3 side = normalize(cross(vec3(0.25, 1.0, 0.1), way));
  vec3 top = cross(way, side);
  if (heaven > 2.5) {
    // An ordinary hot day.
    c += sunColour * pow(max(dot(ray, sunWay), 0.0), 18.0) * 0.12;
  } else if (heaven > 1.5) {
    // Feathers of light, high up, and the moon that has stayed to watch.
    vec2 p = ray.xz / (ray.y + 0.5);
    float fan = atan(p.x, p.y + 0.4), out_ = length(p + vec2(0.0, 0.4));
    float veil = smoothstep(0.35, 0.75, noise(vec2(fan * 7.0 + time * 0.02, out_ * 1.4 - time * 0.03))) * smoothstep(0.1, 0.45, up);
    vec3 plume = mix(vec3(0.1, 0.75, 0.7), vec3(0.35, 0.4, 1.0), noise(vec2(fan * 3.0, out_ * 2.0)));
    c += plume * veil * 0.24 * (0.7 + 0.3 * sin(out_ * 40.0));
    vec3 moonWay = normalize(vec3(-0.62, 0.42, 0.55));
    float moon = dot(ray, moonWay);
    vec3 face = (ray - moonWay * moon) * 26.0;
    c = mix(c, vec3(1.0, 0.97, 0.9) * (0.9 + 0.16 * noise(face.xy * 3.0 + 4.0)), smoothstep(0.9968, 0.9972, moon) * 0.9);
    c += vec3(0.9, 0.85, 1.0) * pow(max(moon, 0.0), 90.0) * 0.16;
  } else if (heaven > 0.5) {
    // Smoke, lit from underneath, and a hot moon behind it.
    float moon = dot(ray, way);
    vec2 m = vec2(dot(ray, side), dot(ray, top)) * 9.0;
    float crust = noise(m * 2.4) * 0.6 + noise(m * 6.0) * 0.4;
    vec3 hot = mix(vec3(1.0, 0.34, 0.06), vec3(0.12, 0.03, 0.03), smoothstep(0.36, 0.52, crust)) * (0.5 + 0.6 * smoothstep(0.975, 0.995, moon));
    c = mix(c, hot, smoothstep(0.9745, 0.976, moon) * 0.9);
    c += vec3(1.0, 0.3, 0.08) * pow(max(moon, 0.0), 24.0) * 0.16;
    vec2 p = ray.xz / (ray.y + 0.2);
    float smoke = cloud(p * 1.3 + vec2(time * 0.01, 0.0)) * 0.6 + cloud(p * 3.1 - vec2(0.0, time * 0.016)) * 0.4;
    float thick = smoothstep(0.42, 0.78, smoke) * smoothstep(0.0, 0.1, ray.y);
    c = mix(c, mix(vec3(0.03, 0.022, 0.035), horizon * 0.62, smoothstep(0.62, 0.42, smoke) * (1.0 - up)), thick * 0.85);
  } else if (dot(ray, way) > 0.0) {
    vec2 p = vec2(dot(ray, side), dot(ray, top)) / dot(ray, way) / 0.17;
    float r = length(p);
    float ball = smoothstep(1.0, 0.985, r);
    float z = sqrt(max(0.0, 1.0 - r * r));
    vec3 n = side * p.x + top * p.y - way * z;
    float bands = 0.5 + 0.5 * sin(p.y * 13.0 + noise(vec2(p.x * 2.0, p.y * 7.0)) * 2.4);
    vec3 gas = mix(vec3(0.62, 0.3, 0.42), vec3(0.98, 0.7, 0.55), bands);
    gas *= 0.16 + 0.95 * smoothstep(-0.15, 0.7, dot(n, sunWay));
    c = mix(c, mix(c, gas, 0.86), ball);
    vec2 q = vec2(p.x * 0.96 + p.y * 0.28, p.y * 0.96 - p.x * 0.28);
    float ring = length(vec2(q.x, q.y * 4.6));
    float band = smoothstep(1.35, 1.42, ring) * smoothstep(2.25, 2.15, ring) * (0.55 + 0.45 * sin(ring * 46.0)) * (1.0 - smoothstep(0.02, 0.0, abs(ring - 1.86)) * 0.8);
    float front = step(q.y, 0.0);
    c = mix(c, vec3(1.0, 0.8, 0.72) * 0.85, band * 0.6 * max(front, 1.0 - ball));
  }
  // Long thin clouds, lit from below.
  if (ray.y > 0.01 && heaven != 1.0) {
    vec2 p = ray.xz / (ray.y + 0.16);
    float bank = smoothstep(0.52, 0.8, cloud(vec2(p.x * 0.7 + p.y * 0.5, p.y * 2.4 - p.x * 1.2) + time * 0.004)) * smoothstep(0.01, 0.12, ray.y) * smoothstep(0.75, 0.3, ray.y);
    c = mix(c, mix(horizon * 1.1, sunColour, 0.3 + 0.7 * pow(max(towards, 0.0), 3.0)), bank * 0.6);
  }
  c = mix(c, vec3(1.35, 1.0, 0.62), smoothstep(0.9975, 0.9981, towards));
  gl_FragColor = vec4(c, 1.0);
}`;

// Flat lights: flames, trails, pads and the shine under a racer.
Effect.ShadersStore['raceGlowVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec4 color;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec2 vUv;
varying vec4 vTint;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vTint = color;
  vec4 at = world * vec4(position, 1.0);
  vWorld = at.xyz;
  gl_Position = viewProjection * at;
}`;

// \`kind\`: 0 a flame or trail, 1 a boost pad, 2 a soft shadow.
Effect.ShadersStore['raceGlowFragmentShader'] = `
precision highp float;
varying vec2 vUv;
varying vec4 vTint;
varying vec3 vWorld;
uniform float time;
uniform float strength;
uniform float kind;
uniform float haze;
uniform vec3 eye;
void main() {
  float far = exp(-pow(length(eye - vWorld) / haze, 1.35));
  if (kind > 2.5) {
    // Something pouring down. The numbers across are -1 to 1, and up it one for every so many metres.
    float side = clamp(1.0 - abs(vUv.x), 0.0, 1.0);
    float run = 0.5 + 0.5 * sin(vUv.x * 9.0 + sin(vUv.y * 3.0 + time * 2.0) * 1.4) * sin(vUv.y * 11.0 + time * 9.0);
    float a = smoothstep(0.0, 0.5, side) * (0.55 + 0.6 * run) * strength * far;
    gl_FragColor = vec4(mix(vTint.rgb, vec3(1.0), run * side * 0.55) * a, 1.0);
    return;
  }
  if (kind > 1.5) {
    float d = length(vUv);
    gl_FragColor = vec4(0.0, 0.0, 0.02, smoothstep(1.0, 0.25, d) * strength);
    return;
  }
  if (kind > 0.5) {
    float arrow = fract(vUv.y * 4.0 - abs(vUv.x) * 0.9 - time * 2.6);
    float mark = smoothstep(0.42, 0.5, arrow) * smoothstep(1.0, 0.9, arrow);
    float rim = smoothstep(0.86, 0.94, abs(vUv.x));
    gl_FragColor = vec4(vTint.rgb * (0.16 + mark * 1.25 + rim * 0.9) * far, 1.0);
    return;
  }
  // Kept in bounds, because thin slivers can go far outside them.
  float across = clamp(1.0 - vUv.x * vUv.x, 0.0, 1.0);
  float a = across * across * vTint.a * strength * far;
  if (kind < 0.0) {
    float along = clamp(vUv.y, 0.0, 1.0);
    a *= pow(1.0 - along, 1.5) * smoothstep(0.0, 0.1, along);
  }
  gl_FragColor = vec4(mix(vTint.rgb, vec3(1.0), a * 0.45) * a, 1.0);
}`;

// Dust streaming past, stretched out by speed. Each speck keeps its place in a box that follows the eye.
Effect.ShadersStore['raceDustVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 viewProjection;
uniform vec3 eye;
uniform vec3 going;
uniform vec3 aside;
uniform float stretch;
varying float vFade;
void main() {
  vec3 box = vec3(90.0, 50.0, 90.0);
  vec3 at = mod(position * box - eye, box) - box * 0.5;
  float range = length(at);
  vFade = smoothstep(45.0, 22.0, range) * smoothstep(5.0, 11.0, range) * (1.0 - abs(uv.x) * 0.6);
  at += going * uv.y * stretch + aside * uv.x * 0.035;
  gl_Position = viewProjection * vec4(at + eye, 1.0);
}`;
Effect.ShadersStore['raceDustFragmentShader'] = `
precision highp float;
varying float vFade;
uniform vec3 sunColour;
uniform float strength;
void main() { gl_FragColor = vec4(sunColour * vFade * strength, 1.0); }`;

// Something see-through, brightest where you look along its edge.
Effect.ShadersStore['raceBubbleVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vWorld;
varying vec3 vNormalW;
void main() {
  vec4 at = world * vec4(position, 1.0);
  vWorld = at.xyz;
  vNormalW = mat3(world) * normal;
  gl_Position = viewProjection * at;
}`;
Effect.ShadersStore['raceBubbleFragmentShader'] = `
precision highp float;
varying vec3 vWorld;
varying vec3 vNormalW;
uniform vec3 eye;
uniform vec3 tint;
uniform float strength;
uniform float time;
void main() {
  vec3 n = normalize(vNormalW + vec3(0.0, 0.0001, 0.0));
  float facing = clamp(abs(dot(n, normalize(eye - vWorld))), 0.0, 1.0);
  float rim = pow(1.0 - facing, 2.2);
  float ripple = 0.85 + 0.15 * sin(vWorld.y * 3.0 + time * 9.0);
  gl_FragColor = vec4(tint * (0.1 + rim * 1.1) * ripple * strength, 1.0);
}`;

Effect.ShadersStore['raceBoardFragmentShader'] = `
precision highp float;
varying vec2 vUv;
varying vec4 vTint;
varying vec3 vWorld;
uniform sampler2D picture;
uniform vec3 eye;
${SKY}
void main() {
  vec3 toEye = eye - vWorld;
  float range = length(toEye);
  gl_FragColor = vec4(hazed(texture2D(picture, vUv).rgb * 1.05, -toEye / range, range * 0.7, vWorld.y), 1.0);
}`;

const SKY_UNIFORMS = ['zenith', 'middle', 'horizon', 'sunColour', 'sunWay', 'haze'];

/** Makes the materials for one race, and keeps the things they all need to know up to date. */
export class RacePaints {
  private readonly all: ShaderMaterial[] = [];

  constructor(private readonly scene: Scene, readonly mood: Mood, private readonly sunWay: Vector3) {}

  private make(name: string, shader: { vertex: string; fragment: string }, attributes: string[], uniforms: string[], samplers: string[] = []): ShaderMaterial {
    const { mood } = this;
    const material = new ShaderMaterial(name, this.scene, shader, { attributes, uniforms: ['world', 'viewProjection', 'eye', 'time', ...SKY_UNIFORMS, ...uniforms], samplers });
    const colour = (uniform: string, hex: string): void => void material.setColor3(uniform, Color3.FromHexString(hex));
    colour('zenith', mood.zenith);
    colour('middle', mood.middle);
    colour('horizon', mood.horizon);
    colour('sunColour', mood.sun);
    colour('leftGlow', mood.left);
    colour('rightGlow', mood.right);
    material.setVector3('sunWay', this.sunWay);
    material.setFloat('haze', mood.haze);
    material.backFaceCulling = false;
    this.all.push(material);
    return material;
  }

  solid(shine = 0): ShaderMaterial {
    const material = this.make('race-solid', { vertex: 'raceSolid', fragment: 'raceSolid' }, ['position', 'normal', 'color', 'uv'], ['shine', 'cheer']);
    material.setFloat('shine', shine);
    material.setFloat('cheer', 1);
    return material;
  }

  /** Paint for a racer. */
  skin({ pattern, colours }: Pick<Skin, 'pattern' | 'colours'>): ShaderMaterial {
    const material = this.make('race-skin', { vertex: 'raceSkin', fragment: 'raceSkin' }, ['position', 'normal'], ['shine', 'pattern', 'first', 'second', 'third']);
    (['first', 'second', 'third'] as const).forEach((name, i) => material.setColor3(name, Color3.FromHexString(colours[i]!)));
    material.setFloat('pattern', PATTERNS.indexOf(pattern));
    material.setFloat('shine', ({ mirror: 5, ice: 1.4, mane: 0.35, flags: 0.3, willow: 1.3, scales: 1.2 } as Partial<Record<Skin['pattern'], number>>)[pattern] ?? 0.75);
    return material;
  }

  land(): ShaderMaterial {
    const material = this.make('race-land', { vertex: 'raceLand', fragment: 'raceLand' }, ['position', 'uv', 'bore'], ['rockA', 'rockB', 'rockC', 'rockD', 'leftGlow', 'rightGlow']);
    ['rockA', 'rockB', 'rockC', 'rockD'].forEach((name, i) => material.setColor3(name, Color3.FromHexString(this.mood.rock[i]!)));
    return material;
  }

  track(): ShaderMaterial {
    const material = this.make('race-track', { vertex: 'raceTrack', fragment: 'raceTrack' }, ['position', 'normal', 'color', 'uv'], ['leftGlow', 'rightGlow', 'beat', 'road', 'marble']);
    const { colour, marble } = this.mood.road ?? { colour: '#13121b', marble: false };
    material.setColor3('road', Color3.FromHexString(colour));
    material.setFloat('marble', marble ? 1 : 0);
    return material;
  }

  sky(): ShaderMaterial {
    const material = this.make('race-sky', { vertex: 'raceSky', fragment: 'raceSky' }, ['position'], ['heaven']);
    material.setFloat('heaven', { ringed: 0, smoke: 1, dawn: 2, day: 3 }[this.mood.heaven ?? 'ringed']);
    return material;
  }

  /** What lies far below: melted metal, clouds, or water. */
  sea(kind: 'melt' | 'clouds' | 'water', height: number): ShaderMaterial {
    const material = this.make('race-sea', { vertex: 'raceSea', fragment: 'raceSea' }, ['position'], ['clouds', 'water', 'level']);
    material.setFloat('clouds', kind === 'clouds' ? 1 : 0);
    material.setFloat('water', kind === 'water' ? 1 : 0);
    material.setFloat('level', height);
    return material;
  }

  board(picture: BaseTexture): ShaderMaterial {
    const material = this.make('race-board', { vertex: 'raceGlow', fragment: 'raceBoard' }, ['position', 'color', 'uv'], [], ['picture']);
    material.setTexture('picture', picture);
    return material;
  }

  glow(kind: 'flame' | 'trail' | 'pad' | 'shadow' | 'pour', strength = 1): ShaderMaterial {
    const material = this.make(`race-${kind}`, { vertex: 'raceGlow', fragment: 'raceGlow' }, ['position', 'color', 'uv'], ['strength', 'kind']);
    material.setFloat('kind', { flame: -1, trail: 0, pad: 1, shadow: 2, pour: 3 }[kind]);
    material.setFloat('strength', strength);
    material.alphaMode = kind === 'shadow' ? Constants.ALPHA_COMBINE : Constants.ALPHA_ADD;
    material.alpha = 0.99;
    material.disableDepthWrite = true;
    return material;
  }

  /** A ball of light, or a racer that can hardly be seen. */
  bubble(hex: string, strength: number): ShaderMaterial {
    const material = this.make('race-bubble', { vertex: 'raceBubble', fragment: 'raceBubble' }, ['position', 'normal'], ['tint', 'strength']);
    material.setColor3('tint', Color3.FromHexString(hex));
    material.setFloat('strength', strength);
    material.alphaMode = Constants.ALPHA_ADD;
    material.alpha = 0.99;
    material.disableDepthWrite = true;
    return material;
  }

  /** Throws away a material that nothing uses any more. */
  forget(material: ShaderMaterial): void {
    this.all.splice(this.all.indexOf(material), 1);
    material.dispose();
  }

  dust(): ShaderMaterial {
    const material = this.make('race-dust', { vertex: 'raceDust', fragment: 'raceDust' }, ['position', 'uv'], ['going', 'aside', 'stretch', 'strength']);
    material.alphaMode = Constants.ALPHA_ADD;
    material.alpha = 0.99;
    material.disableDepthWrite = true;
    return material;
  }

  update(eye: Vector3, time: number): void {
    for (const material of this.all) {
      material.setVector3('eye', eye);
      material.setFloat('time', time);
    }
  }
}
