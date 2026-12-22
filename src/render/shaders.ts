import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/core/Shaders/ShadersInclude/logDepthDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/logDepthFragment';
import '@babylonjs/core/Shaders/ShadersInclude/logDepthVertex';

const VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 worldViewProjection;
varying vec3 vWorld;
varying vec2 vUV;
#include<logDepthDeclaration>
void main() {
  vWorld = (world * vec4(position, 1.0)).xyz;
  vUV = uv;
  gl_Position = worldViewProjection * vec4(position, 1.0);
  #include<logDepthVertex>
}`;

// How close the view ray passes to the planet decides how much air it crosses.
const ATMOSPHERE = `
precision highp float;
varying vec3 vWorld;
varying vec2 vUV;
uniform vec3 eye;
uniform vec3 centre;
uniform vec3 sunDirection;
uniform vec3 colour;
uniform float planetRadius;
uniform float airRadius;
uniform float glows;
#include<logDepthDeclaration>
void main() {
  vec3 ray = normalize(vWorld - eye);
  vec3 toCentre = centre - eye;
  float along = max(dot(toCentre, ray), 0.0);
  vec3 nearest = eye + ray * along - centre;
  float passing = length(nearest);
  float outside = clamp((airRadius - passing) / (airRadius - planetRadius), 0.0, 1.0);
  float inside = pow(clamp(passing / planetRadius, 0.0, 1.0), 7.0);
  float air = passing > planetRadius ? outside * outside : inside * 0.75;
  float day = smoothstep(-0.25, 0.55, dot(normalize(vWorld - centre), sunDirection));
  day = max(day, glows);
  gl_FragColor = vec4(colour * air * day, 1.0);
  #include<logDepthFragment>
}`;

const WORMHOLE = `
precision highp float;
varying vec3 vWorld;
varying vec2 vUV;
uniform float time;
uniform float presence;
#include<logDepthDeclaration>
void main() {
  vec2 p = vUV * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float twist = a + 2.6 / (r + 0.18) - time * 0.7;
  float arms = 0.5 + 0.5 * sin(twist * 3.0);
  float fine = 0.5 + 0.5 * sin(twist * 7.0 + r * 18.0 + time);
  float rim = smoothstep(0.26, 0.4, r) * (1.0 - smoothstep(0.42, 1.0, r));
  vec3 c = mix(vec3(0.25, 0.4, 1.0), vec3(1.0, 0.72, 0.42), arms);
  float light = rim * (0.35 + arms * 0.9 + fine * 0.3);
  float throat = 1.0 - smoothstep(0.22, 0.34, r);
  gl_FragColor = vec4(c * light * 1.5, clamp(light + throat, 0.0, 1.0) * presence);
  #include<logDepthFragment>
}`;

// Steps along the view ray through a ball of gas, gathering colour until nothing more shows through.
const CLOUD = `
precision highp float;
varying vec3 vWorld;
varying vec2 vUV;
uniform vec3 eye;
uniform vec3 centre;
uniform vec3 colour;
uniform float radius;
uniform float seed;
uniform float time;
uniform float flicker;
uniform float steps;
uniform sampler2D noiseMap;
#include<logDepthDeclaration>
// The two channels hold neighbouring layers, so one read gives smooth noise in three dimensions.
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 layers = texture2D(noiseMap, (i.xy + vec2(37.0, 239.0) * i.z + f.xy + 0.5) / 256.0).rg;
  return mix(layers.x, layers.y, f.z);
}
void main() {
  vec3 ray = normalize(vWorld - eye);
  vec3 from = (eye - centre) / radius;
  float b = dot(from, ray);
  float h = b * b - dot(from, from) + 1.0;
  if (h <= 0.0) discard;
  h = sqrt(h);
  float near = max(-b - h, 0.0);
  float stride = (-b + h - near) / steps;
  // Starting each pixel a little differently hides the steps.
  float t = near + stride * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 light = vec3(0.0);
  float clear = 1.0;
  vec3 pale = mix(colour, vec3(1.0), 0.55);
  for (int i = 0; i < 14; i++) {
    if (float(i) >= steps) break;
    vec3 p = from + ray * t;
    float r = length(p);
    vec3 q = p * 2.2 + seed;
    float billow = noise(q + time * 0.012);
    float wisp = noise(q * 2.7 - time * 0.03) * 0.65 + noise(q * 6.1) * 0.35;
    float gas = 1.0 - smoothstep(0.35, 0.95, r + (0.5 - billow) * 0.9);
    gas *= smoothstep(1.0, 0.82, r) * (0.3 + 0.7 * smoothstep(0.3, 0.7, wisp));
    float vein = pow(1.0 - abs(wisp * 2.0 - 1.0), 26.0) * billow * billow;
    float flash = flicker * pow(max(0.0, sin(time * 0.37 + billow * 14.0)), 24.0);
    vec3 glow = colour * colour * (0.05 + 0.75 * wisp * wisp) + pale * (vein * (0.35 + 0.5 * flash));
    float seen = 1.0 - exp(-gas * 9.0 * stride);
    light += glow * seen * clear;
    clear *= 1.0 - seen;
    if (clear < 0.025) break;
    t += stride;
  }
  // Close enough to solid counts as solid, or stars would twinkle through.
  float cover = min(1.0, (1.0 - clear) * 1.03);
  gl_FragColor = vec4(light / max(1.0 - clear, 0.001), cover);
  #include<logDepthFragment>
}`;

// Covers the whole screen, whatever the camera does.
const SCREEN = `
precision highp float;
attribute vec3 position;
varying vec2 vPlace;
void main() {
  vPlace = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// Looks down a twisting tube: the closer to the middle of the screen, the further along it.
const TUNNEL = `
precision highp float;
varying vec2 vPlace;
uniform float time;
uniform float travel;
uniform float aspect;
uniform float progress;
uniform vec3 from;
uniform vec3 to;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Repeats every 'period' cells around the tube, so there is no seam.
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
  vec2 p = vPlace * vec2(aspect, 1.0);
  p += vec2(sin(time * 0.9), cos(time * 0.7)) * 0.16 * (1.0 - min(length(p), 1.0));
  float r = length(p) + 0.001;
  float depth = 0.55 / r;
  float around = atan(p.y, p.x) / 6.2831853 + 0.5 + depth * 0.05 + time * 0.03;
  float along = depth + travel;
  float cloud = noise(vec2(around * 10.0, along * 0.9), 10.0) * 0.6
              + noise(vec2(around * 24.0, along * 2.1), 24.0) * 0.4;
  float threads = pow(noise(vec2(around * 64.0, along * 0.35), 64.0), 5.0);
  float ribs = pow(0.5 + 0.5 * sin(along * 3.2 + cloud * 5.0), 6.0);
  // The wormhole's own blue and amber wind round each other, warmed or cooled by the star ahead.
  float strand = 0.5 + 0.5 * sin((around * 3.0 + along * 0.22) * 6.2831853 + cloud * 2.5);
  vec3 star = mix(from, to, progress);
  vec3 cool = vec3(0.10, 0.24, 1.0);
  vec3 warm = vec3(1.0, 0.42, 0.12);
  vec3 tint = mix(mix(cool, warm, smoothstep(0.3, 0.75, strand)), star, 0.12 + threads * 0.6);
  float light = cloud * cloud * 1.5 + threads * 1.6 + ribs * 0.3;
  light *= smoothstep(0.02, 0.5, r);
  // The far end opens up as the ship gets there.
  float mouth = exp(-r * mix(16.0, 1.6, progress * progress * progress));
  gl_FragColor = vec4(tint * light + mix(vec3(1.0), to, 0.35) * mouth * (0.35 + progress), 1.0);
}`;

Effect.ShadersStore['screenVertexShader'] = SCREEN;
Effect.ShadersStore['tunnelFragmentShader'] = TUNNEL;
Effect.ShadersStore['spaceVertexShader'] = VERTEX;
Effect.ShadersStore['atmosphereFragmentShader'] = ATMOSPHERE;
Effect.ShadersStore['wormholeFragmentShader'] = WORMHOLE;
Effect.ShadersStore['cloudFragmentShader'] = CLOUD;

export const atmosphereMaterial = (name: string, scene: Scene): ShaderMaterial => {
  const material = new ShaderMaterial(name, scene, { vertex: 'space', fragment: 'atmosphere' }, {
    attributes: ['position', 'uv'],
    uniforms: [
      'world', 'worldViewProjection', 'eye', 'centre', 'sunDirection', 'colour', 'planetRadius', 'airRadius', 'glows',
    ],
    needAlphaBlending: true,
  });
  material.alphaMode = Constants.ALPHA_ADD;
  material.useLogarithmicDepth = true;
  return material;
};

export const wormholeMaterial = (name: string, scene: Scene): ShaderMaterial => {
  const material = new ShaderMaterial(name, scene, { vertex: 'space', fragment: 'wormhole' }, {
    attributes: ['position', 'uv'],
    uniforms: ['world', 'worldViewProjection', 'time', 'presence'],
    needAlphaBlending: true,
  });
  material.backFaceCulling = false;
  material.useLogarithmicDepth = true;
  return material;
};

export const cloudMaterial = (name: string, scene: Scene, noise: BaseTexture): ShaderMaterial => {
  const material = new ShaderMaterial(name, scene, { vertex: 'space', fragment: 'cloud' }, {
    attributes: ['position', 'uv'],
    uniforms: ['world', 'worldViewProjection', 'eye', 'centre', 'colour', 'radius', 'seed', 'time', 'flicker', 'steps'],
    samplers: ['noiseMap'],
    needAlphaBlending: true,
  });
  material.setTexture('noiseMap', noise);
  material.useLogarithmicDepth = true;
  return material;
};

export const tunnelMaterial = (scene: Scene): ShaderMaterial => {
  const material = new ShaderMaterial('tunnel', scene, { vertex: 'screen', fragment: 'tunnel' }, {
    attributes: ['position'],
    uniforms: ['time', 'travel', 'aspect', 'progress', 'from', 'to'],
  });
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  return material;
};
