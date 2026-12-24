import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Scene } from '@babylonjs/core/scene';
import { NOISE } from './shaders';

const SKY = `
uniform vec3 zenith;
uniform vec3 horizon;
uniform vec3 sunColour;
uniform vec3 sunDirection;
vec3 skyColour(vec3 ray) {
  float up = clamp(ray.y, 0.0, 1.0);
  vec3 c = mix(horizon, zenith, 1.0 - exp(-up * 3.4));
  float towards = max(dot(ray, sunDirection), 0.0);
  c += sunColour * (pow(towards, 6.0) * 0.16 + pow(towards, 60.0) * 0.22);
  return c;
}
`;

const LAND_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec4 color;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 worldViewProjection;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec4 vTint;
varying vec2 vLie;
varying vec2 vSpot;
#include<logDepthDeclaration>
void main() {
  vWorld = (world * vec4(position, 1.0)).xyz;
  vNormalW = normal;
  vTint = color;
  vLie = uv;
  // Tiles start at multiples of 800 metres, and so does the texture.
  vSpot = position.xz / 800.0;
  gl_Position = worldViewProjection * vec4(position, 1.0);
  #include<logDepthVertex>
}`;

// Colours come from how high and how steep the ground is, worked out for every pixel so that shorelines stay sharp.
const LAND = `
precision highp float;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec4 vTint;
varying vec2 vLie;
varying vec2 vSpot;
uniform vec3 eye;
uniform vec3 shore;
uniform vec3 low;
uniform vec3 high;
uniform vec3 cliff;
uniform vec3 peak;
uniform vec3 deep;
uniform vec3 shallow;
uniform float peakAt;
uniform float time;
uniform float haze;
// How high the ship is, and how far up the thick air goes.
uniform float up;
uniform float thick;
// Where the middle of the land is from the ship, and how far off the weather starts.
uniform vec2 middle;
uniform float edge;
// 0 for water, 1 for ice, 2 for molten rock and 3 for a sea of cloud.
uniform float sea;
// Where the ship is, wrapped round every 204.8 km so that small steps are not lost.
uniform vec2 shift;
uniform sampler2D noiseMap;
#include<logDepthDeclaration>
${NOISE}${SKY}
float grit(vec2 p) { return texture2D(noiseMap, p).r; }
void main() {
  vec3 toEye = eye - vWorld;
  float range = length(toEye);
  vec3 ray = -toEye / range;
  vec3 n = normalize(vNormalW);
  float near = exp(-range / 1400.0);
  float close = exp(-range / 380.0);
  float coarse = grit(vSpot) - 0.5;
  float fine = grit(vSpot * 5.0) - 0.5;
  float grain = coarse * near + fine * close * 0.8;
  float height = vLie.x;
  float damp = vLie.y;
  vec3 c;
  float shine = 0.0;
  vec3 glow = vec3(0.0);
  float shade = 1.0;
  if (height < 0.0 && vTint.a < 0.5) {
    if (sea < 0.5) {
      vec2 flow = vSpot * 3.0 + vec2(time * 0.012, time * 0.009);
      vec2 cross_ = vSpot * 7.0 - vec2(time * 0.021, -time * 0.017);
      vec2 ripple = vec2(grit(flow) - grit(flow + 0.02), grit(cross_) - grit(cross_ + 0.02)) * near;
      n = normalize(vec3(ripple.x * 0.35, 1.0, ripple.y * 0.35));
      float skim = pow(1.0 - max(dot(-ray, n), 0.0), 4.0);
      vec3 mirrored = reflect(ray, n);
      mirrored.y = abs(mirrored.y);
      c = mix(shallow, deep, smoothstep(0.0, 95.0, -height));
      c *= 0.55 + 0.45 * sunDirection.y;
      c = mix(c, skyColour(mirrored), 0.08 + 0.75 * skim);
      shine = pow(max(dot(mirrored, sunDirection), 0.0), 140.0) * 1.4;
      // Surf along the shore.
      c = mix(c, vec3(0.92), smoothstep(-7.0, -1.0, height + sin(time * 0.9 + damp * 40.0) * 1.6 + fine * 5.0) * 0.6 * near);
      shade = -1.0;
    } else if (sea < 1.5) {
      float crack = 1.0 - abs(grit(vSpot * 0.5) - 0.5) * 2.0;
      c = mix(deep, shallow, 0.45 + 0.4 * damp + grain * 0.3);
      c = mix(c, shore, smoothstep(0.9, 1.0, crack) * near * 0.6);
      n = vec3(0.0, 1.0, 0.0);
      shine = pow(max(dot(reflect(ray, n), sunDirection), 0.0), 50.0) * 0.5;
    } else if (sea > 2.5) {
      // Billows, rolling slowly. The light on them comes from which way they slope.
      vec2 p = (vWorld.xz + shift) / 900.0;
      float puff = noise(vec3(p, time * 0.02)) * 0.6 + noise(vec3(p * 2.7 + 9.0, time * 0.03)) * 0.28 + noise(vec3(p * 7.0, time * 0.05)) * 0.12;
      float lean = noise(vec3(p + sunDirection.xz * 0.3, time * 0.02)) * 0.6 + noise(vec3(p * 2.7 + 9.0 + sunDirection.xz * 0.5, time * 0.03)) * 0.28 + 0.06;
      c = mix(deep, shallow, clamp(0.5 + (puff - lean) * 2.4, 0.0, 1.0)) * (0.72 + 0.34 * puff);
      n = vec3(0.0, 1.0, 0.0);
    } else {
      // Plates of dark crust, with the glow showing through the cracks between them.
      vec2 p = (vWorld.xz + shift) / 320.0;
      vec2 bend = vec2(noise(vec3(p * 0.7, time * 0.02)), noise(vec3(p * 0.7 + 40.0, time * 0.02)));
      float wide = abs(noise(vec3(p + bend * 1.6, time * 0.03)) - 0.5) * 2.0;
      float thin = abs(noise(vec3(p * 3.1 + bend * 2.0, 7.0)) - 0.5) * 2.0;
      float crack = smoothstep(0.34, 0.0, wide) + smoothstep(0.2, 0.0, thin) * 0.45 * exp(-range / 5000.0);
      crack = mix(crack, 0.34, 1.0 - exp(-range / 14000.0));
      c = low * (0.55 + grain * 0.6);
      glow = mix(vec3(0.8, 0.12, 0.01), vec3(1.0, 0.6, 0.16), clamp(crack - 0.25, 0.0, 1.0)) * crack;
      n = vec3(0.0, 1.0, 0.0);
    }
  } else {
    float steep = 1.0 - n.y;
    float level = height + grain * 26.0;
    c = mix(low, high, smoothstep(40.0, 620.0, level + (damp - 0.5) * 520.0));
    c = mix(c, shore, 1.0 - smoothstep(5.0, 24.0, level));
    c = mix(c, cliff, smoothstep(0.2, 0.42, steep + grain * 0.22));
    c = mix(c, peak, smoothstep(peakAt, peakAt + 260.0, level + grain * 160.0) * (1.0 - smoothstep(0.35, 0.62, steep)));
    c *= 0.94 + grain * 0.5;
    c = mix(c, vTint.rgb * (0.9 + fine * close * 0.4), step(0.5, vTint.a));
    if (sea > 1.5 && sea < 2.5) glow = vec3(0.9, 0.25, 0.04) * smoothstep(22.0, 0.0, height) * 0.7 * step(vTint.a, 0.5);
  }
  if (shade > 0.0) {
    float light = max(dot(n, sunDirection), 0.0);
    vec3 fill = mix(horizon * 0.22, zenith * 0.42 + 0.07, 0.5 + 0.5 * n.y);
    c = c * (sunColour * light * 1.12 + fill);
  }
  // Lamps and lit windows shine by themselves.
  glow += max(vTint.rgb - 1.15, 0.0) * step(0.5, vTint.a) * 0.55;
  c += sunColour * shine + glow;
  // Air lies thickest in the valleys, so hilltops stand clear of it, and far ridges fade one behind the other.
  float from = max(up + eye.y, 0.0) / thick;
  float to = max(up + vWorld.y, 0.0) / thick;
  float layer = abs(from - to) < 0.004 ? exp(-from) : (exp(-to) - exp(-from)) / (from - to);
  float fog = 1.0 - exp(-pow(range * haze * layer, 1.35));
  // Beyond the edge there is nothing but weather.
  fog = max(fog, smoothstep(edge, edge + 3400.0, length(vWorld.xz - middle)));
  gl_FragColor = vec4(mix(c, skyColour(vec3(ray.x, max(ray.y, 0.0) * 0.4, ray.z)), fog), 1.0);
  #include<logDepthFragment>
}`;

// The wall of weather all the way round the land. It boils slowly, and has lightning in it now and then.
const WALL = `
precision highp float;
varying vec3 vWorld;
varying vec2 vUV;
uniform vec3 eye;
uniform vec3 storm;
uniform float time;
uniform float haze;
uniform float up;
uniform float thick;
uniform float flash;
uniform float within;
uniform sampler2D noiseMap;
#include<logDepthDeclaration>
${NOISE}${SKY}
void main() {
  vec3 toWall = vWorld - eye;
  float range = length(toWall);
  vec3 ray = toWall / range;
  float around = vUV.x * 6.2831853;
  vec3 p = vec3(cos(around) * 9.0, vUV.y * 3.4 - time * 0.012, sin(around) * 9.0);
  float big = noise(p + vec3(time * 0.01, 0.0, 0.0));
  float puffs = noise(p * 2.7 + 5.0) * 0.55 + noise(p * 6.1 + time * 0.03) * 0.3 + noise(p * 13.0) * 0.15;
  float body = big * 0.55 + puffs * 0.45;
  // Its top is ragged.
  float cover = smoothstep(0.0, 0.16, body * 1.25 - vUV.y * 0.98);
  float lit = clamp(0.5 + (puffs - noise(p * 2.7 + 5.0 + vec3(sunDirection.x, 0.5, sunDirection.z) * 0.5) * 0.55 - 0.2) * 1.5, 0.0, 1.0);
  vec3 c = mix(storm * 0.55, mix(storm, horizon, 0.55) + sunColour * 0.12, lit * (0.45 + 0.55 * vUV.y));
  c += vec3(0.75, 0.8, 1.0) * flash * smoothstep(0.86, 1.0, noise(vec3(around * 2.0, floor(time * 0.7), 1.0))) * (0.3 + puffs);
  float from = max(up + eye.y, 0.0) / thick;
  float to = max(up + vWorld.y, 0.0) / thick;
  float layer = abs(from - to) < 0.004 ? exp(-from) : (exp(-to) - exp(-from)) / (from - to);
  float fog = 1.0 - exp(-pow(range * haze * layer, 1.35));
  gl_FragColor = vec4(mix(c, skyColour(vec3(ray.x, max(ray.y, 0.0) * 0.4, ray.z)), fog * 0.82), cover * (1.0 - within));
  #include<logDepthFragment>
}`;

// A shaft of light over anything nobody has been to see yet.
const SHAFT_VERTEX = `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 eye;
varying vec2 vPlace;
#include<logDepthDeclaration>
void main() {
  // It always turns its flat side to whoever is looking.
  vec3 foot = (world * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec2 way = normalize(foot.xz - eye.xz + 0.001);
  vPlace = position.xy;
  gl_Position = viewProjection * vec4(foot + vec3(way.y * position.x * 46.0, position.y * 2600.0, -way.x * position.x * 46.0), 1.0);
  #include<logDepthVertex>
}`;
const SHAFT = `
precision highp float;
varying vec2 vPlace;
uniform vec3 colour;
uniform float time;
uniform float show;
#include<logDepthDeclaration>
void main() {
  float across = 1.0 - abs(vPlace.x);
  float core = pow(across, 6.0) * 0.9 + pow(across, 2.0) * 0.28;
  gl_FragColor = vec4(colour * core * pow(1.0 - vPlace.y, 1.6) * (0.88 + 0.12 * sin(time * 1.4 - vPlace.y * 9.0)) * show, 1.0);
  #include<logDepthFragment>
}`;

// Birds, flapping and gliding, each a pair of triangles.
const BIRD_VERTEX = `
precision highp float;
attribute vec3 position;
// Which bird, and how far out along the wing.
attribute vec2 uv;
uniform mat4 viewProjection;
uniform vec3 flock;
uniform float time;
uniform float wide;
varying float vWing;
#include<logDepthDeclaration>
void main() {
  float bird = uv.x;
  float turn = time * (0.1 + 0.03 * fract(bird * 0.37)) + bird * 0.21;
  float r = 130.0 + 90.0 * fract(bird * 0.618);
  vec3 at = flock + vec3(cos(turn) * r, sin(bird * 2.1 + time * 0.3) * 26.0, sin(turn) * r);
  vec2 way = vec2(-sin(turn), cos(turn));
  float beat = sin(time * 7.0 + bird * 1.9) * smoothstep(-0.4, 0.3, sin(time * 0.6 + bird));
  vec3 p = vec3(position.x * way.y + position.z * way.x, uv.y * beat * 3.4 + uv.y * 0.6, -position.x * way.x + position.z * way.y) * wide;
  vWing = uv.y;
  gl_Position = viewProjection * vec4(at + p, 1.0);
  #include<logDepthVertex>
}`;
const BIRD = `
precision highp float;
varying float vWing;
uniform vec3 colour;
uniform vec3 air;
uniform float far;
#include<logDepthDeclaration>
void main() {
  gl_FragColor = vec4(mix(colour * (0.8 + 0.3 * vWing), air, far), 1.0);
  #include<logDepthFragment>
}`;

const DOME = `
precision highp float;
varying vec3 vWorld;
varying vec2 vUV;
uniform vec3 eye;
uniform vec3 cloudColour;
uniform vec2 drift;
uniform float cover;
uniform float time;
uniform sampler2D noiseMap;
#include<logDepthDeclaration>
${NOISE}${SKY}
float billow(vec3 p) {
  float sum = 0.0;
  float size = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += noise(p) * size;
    p = p * 2.03 + 11.7;
    size *= 0.5;
  }
  return sum;
}
void main() {
  vec3 ray = normalize(vWorld - eye);
  vec3 c = skyColour(ray);
  float towards = max(dot(ray, sunDirection), 0.0);
  float veil = 0.0;
  if (ray.y > 0.015) {
    vec2 p = ray.xz / (ray.y + 0.06) * 2.1 + drift;
    float thick = billow(vec3(p, time * 0.01));
    veil = smoothstep(1.0 - cover, 1.0 - cover + 0.3, thick) * smoothstep(0.015, 0.22, ray.y);
    // Thinner towards the sun means this side is lit. Only the big shapes matter for that.
    vec3 towardsSun = vec3(sunDirection.xz * 0.2, 0.0);
    vec3 q = vec3(p, time * 0.01);
    float slope = (noise(q) - noise(q + towardsSun)) * 0.5 + (noise(q * 2.03 + 11.7) - noise((q + towardsSun) * 2.03 + 11.7)) * 0.25;
    float bright = clamp(0.86 + slope * 2.6 - (thick - 0.5) * 0.5, 0.45, 1.25);
    vec3 puff = cloudColour * bright + sunColour * pow(towards, 10.0) * 0.35;
    c = mix(c, puff, veil * 0.86);
  }
  c += sunColour * smoothstep(0.9994, 0.9998, towards) * 2.4 * (1.0 - veil * 0.85);
  gl_FragColor = vec4(c, 1.0);
  #include<logDepthFragment>
}`;

// Fire streams past the ship from the middle of the screen, and clears to show what lies beyond.
const ENTRY = `
precision highp float;
varying vec2 vPlace;
uniform float time;
uniform float aspect;
uniform float progress;
// 1 on the way down, 0 on the way up.
uniform float down;
uniform vec3 air;
uniform vec3 fire;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mod(i.x, period);
  float b = mod(i.x + 1.0, period);
  return mix(mix(hash(vec2(a, i.y)), hash(vec2(b, i.y)), f.x),
             mix(hash(vec2(a, i.y + 1.0)), hash(vec2(b, i.y + 1.0)), f.x), f.y);
}
void main() {
  vec2 p = vPlace * vec2(aspect, 1.0) - vec2(0.0, -0.12);
  float r = length(p) + 0.001;
  float around = atan(p.y, p.x) / 6.2831853 + 0.5;
  float along = log(r) * 2.2 - time * 3.6;
  float t = mix(1.0 - progress, progress, down);
  float heat = smoothstep(0.02, 0.35, t) * (1.0 - smoothstep(0.62, 0.95, t));
  vec3 space = vec3(0.01, 0.012, 0.03);
  for (int i = 0; i < 2; i++) {
    float size = 60.0 + float(i) * 45.0;
    vec2 cell = vec2(around * size, log(r) * size * 0.16);
    space += vec3(step(0.988, hash(floor(cell)))) * 0.5 * (1.0 - smoothstep(0.1, 0.4, t));
  }
  vec3 c = mix(space, air, smoothstep(0.3, 0.95, t));
  // Flames lick round the shock wave in front of the ship.
  float tongues = noise(vec2(around * 14.0, along), 14.0) * 0.55 + noise(vec2(around * 34.0, along * 1.9), 34.0) * 0.45;
  float shell = smoothstep(0.1, 0.32, r) * (0.35 + 0.65 * exp(-abs(r - 0.42) * 2.2));
  float flame = pow(tongues, 1.6) * shell * heat;
  c += fire * flame * 2.3 + vec3(1.0, 0.86, 0.6) * pow(flame, 2.2) * 2.6;
  float streak = pow(noise(vec2(around * 110.0, log(r) * 0.9 - time * 5.0), 110.0), 9.0);
  c += mix(fire, vec3(1.0), 0.5) * streak * (0.25 + heat) * smoothstep(0.15, 0.7, r) * 1.6;
  // Wisps of cloud, close to the ground.
  float wisp = noise(vec2(around * 9.0, log(r) * 1.4 - time * 2.4), 9.0) * noise(vec2(around * 21.0, log(r) * 3.0 - time * 3.1), 21.0);
  c = mix(c, vec3(0.95), smoothstep(0.2, 0.7, wisp) * smoothstep(0.6, 0.95, t) * 0.9);
  gl_FragColor = vec4(c, 1.0);
}`;

Effect.ShadersStore['landVertexShader'] = LAND_VERTEX;
Effect.ShadersStore['landFragmentShader'] = LAND;
Effect.ShadersStore['domeFragmentShader'] = DOME;
Effect.ShadersStore['wallFragmentShader'] = WALL;
Effect.ShadersStore['shaftVertexShader'] = SHAFT_VERTEX;
Effect.ShadersStore['shaftFragmentShader'] = SHAFT;
Effect.ShadersStore['birdVertexShader'] = BIRD_VERTEX;
Effect.ShadersStore['birdFragmentShader'] = BIRD;
Effect.ShadersStore['entryFragmentShader'] = ENTRY;

const SKY_UNIFORMS = ['zenith', 'horizon', 'sunColour', 'sunDirection'];

export const landMaterial = (scene: Scene, noise: BaseTexture): ShaderMaterial => {
  const material = new ShaderMaterial('land', scene, { vertex: 'land', fragment: 'land' }, {
    attributes: ['position', 'normal', 'color', 'uv'],
    uniforms: ['world', 'worldViewProjection', 'eye', 'shore', 'low', 'high', 'cliff', 'peak', 'deep', 'shallow', 'peakAt', 'time', 'haze', 'up', 'thick', 'middle', 'edge', 'sea', 'shift', ...SKY_UNIFORMS],
    samplers: ['noiseMap'],
  });
  material.setTexture('noiseMap', noise);
  material.backFaceCulling = false;
  material.useLogarithmicDepth = true;
  return material;
};

export const domeMaterial = (scene: Scene, noise: BaseTexture): ShaderMaterial => {
  const material = new ShaderMaterial('dome', scene, { vertex: 'space', fragment: 'dome' }, {
    attributes: ['position', 'uv'],
    uniforms: ['world', 'worldViewProjection', 'eye', 'cloudColour', 'drift', 'cover', 'time', ...SKY_UNIFORMS],
    samplers: ['noiseMap'],
  });
  material.setTexture('noiseMap', noise);
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.useLogarithmicDepth = true;
  return material;
};

export const wallMaterial = (scene: Scene, noise: BaseTexture): ShaderMaterial => {
  const material = new ShaderMaterial('wall', scene, { vertex: 'space', fragment: 'wall' }, {
    attributes: ['position', 'uv'],
    uniforms: ['world', 'worldViewProjection', 'eye', 'storm', 'time', 'haze', 'up', 'thick', 'flash', 'within', ...SKY_UNIFORMS],
    samplers: ['noiseMap'],
    needAlphaBlending: true,
  });
  material.setTexture('noiseMap', noise);
  material.backFaceCulling = false;
  material.useLogarithmicDepth = true;
  return material;
};

export const shaftMaterial = (scene: Scene): ShaderMaterial => {
  const material = new ShaderMaterial('shaft', scene, { vertex: 'shaft', fragment: 'shaft' }, {
    attributes: ['position'], uniforms: ['world', 'viewProjection', 'eye', 'colour', 'time', 'show'], needAlphaBlending: true,
  });
  material.alphaMode = Constants.ALPHA_ADD;
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.useLogarithmicDepth = true;
  return material;
};

export const birdMaterial = (scene: Scene): ShaderMaterial => {
  const material = new ShaderMaterial('birds', scene, { vertex: 'bird', fragment: 'bird' }, {
    attributes: ['position', 'uv'], uniforms: ['viewProjection', 'flock', 'time', 'wide', 'colour', 'air', 'far'],
  });
  material.backFaceCulling = false;
  material.useLogarithmicDepth = true;
  return material;
};

export const entryMaterial = (scene: Scene): ShaderMaterial => {
  const material = new ShaderMaterial('entry', scene, { vertex: 'screen', fragment: 'entry' }, {
    attributes: ['position'],
    uniforms: ['time', 'aspect', 'progress', 'down', 'air', 'fire'],
  });
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  return material;
};
