import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';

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
    c = vec3(0.075, 0.07, 0.105) * (0.85 + 0.3 * grit * exp(-range / 160.0));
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
  c += step(0.9925, star) * smoothstep(0.32, 0.0, length(inside)) * smoothstep(0.2, 0.7, up) * (0.6 + 0.4 * sin(time * 2.0 + star * 900.0));
  // The sun, low and wide in the dust.
  float towards = dot(ray, sunWay);
  
  // Photo Finish, with its rings.
  vec3 way = normalize(vec3(0.72, 0.33, 0.62));
  vec3 side = normalize(cross(vec3(0.25, 1.0, 0.1), way));
  vec3 top = cross(way, side);
  if (dot(ray, way) > 0.0) {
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
  if (ray.y > 0.01) {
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

  land(): ShaderMaterial {
    const material = this.make('race-land', { vertex: 'raceLand', fragment: 'raceLand' }, ['position', 'uv', 'bore'], ['rockA', 'rockB', 'rockC', 'rockD', 'leftGlow', 'rightGlow']);
    ['rockA', 'rockB', 'rockC', 'rockD'].forEach((name, i) => material.setColor3(name, Color3.FromHexString(this.mood.rock[i]!)));
    return material;
  }

  track(): ShaderMaterial {
    return this.make('race-track', { vertex: 'raceTrack', fragment: 'raceTrack' }, ['position', 'normal', 'color', 'uv'], ['leftGlow', 'rightGlow', 'beat']);
  }

  sky(): ShaderMaterial {
    return this.make('race-sky', { vertex: 'raceSky', fragment: 'raceSky' }, ['position'], []);
  }

  board(picture: BaseTexture): ShaderMaterial {
    const material = this.make('race-board', { vertex: 'raceGlow', fragment: 'raceBoard' }, ['position', 'color', 'uv'], [], ['picture']);
    material.setTexture('picture', picture);
    return material;
  }

  glow(kind: 'flame' | 'trail' | 'pad' | 'shadow', strength = 1): ShaderMaterial {
    const material = this.make(`race-${kind}`, { vertex: 'raceGlow', fragment: 'raceGlow' }, ['position', 'color', 'uv'], ['strength', 'kind']);
    material.setFloat('kind', { flame: -1, trail: 0, pad: 1, shadow: 2 }[kind]);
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
