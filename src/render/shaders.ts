import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/core/Shaders/ShadersInclude/logDepthDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/logDepthFragment';
import '@babylonjs/core/Shaders/ShadersInclude/logDepthVertex';

export const NOISE = `// The two channels hold neighbouring layers, so one read gives smooth noise in three dimensions.
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 layers = texture2D(noiseMap, (i.xy + vec2(37.0, 239.0) * i.z + f.xy + 0.5) / 256.0).rg;
  return mix(layers.x, layers.y, f.z);
}
`;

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
uniform float light;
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
  gl_FragColor = vec4(colour * air * day * light, 1.0);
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
${NOISE}void main() {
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

// Steps along the view ray through a tube around the comet, adding up the light of its gas.
const COMET = `
precision highp float;
varying vec3 vWorld;
varying vec2 vUV;
uniform vec3 eye;
uniform vec3 head;
uniform vec3 axis;
uniform vec3 side;
uniform vec3 colour;
uniform float radius;
uniform float tail;
uniform float coma;
uniform float reach;
uniform float flow;
uniform float time;
uniform sampler2D noiseMap;
#include<logDepthDeclaration>
${NOISE}
void main() {
  vec3 ray = normalize(vWorld - eye);
  vec3 from = eye - head;
  vec3 up = cross(axis, side);
  // Along the tail is z; across it are x and y.
  vec3 o = vec3(dot(from, side), dot(from, up), dot(from, axis));
  vec3 d = vec3(dot(ray, side), dot(ray, up), dot(ray, axis));
  float a = max(dot(d.xy, d.xy), 1e-6);
  float b = dot(o.xy, d.xy);
  float h = b * b - a * (dot(o.xy, o.xy) - reach * reach);
  if (h <= 0.0) discard;
  h = sqrt(h);
  float slope = abs(d.z) < 1e-5 ? 1e-5 : d.z;
  float end1 = (-coma - o.z) / slope;
  float end2 = (tail - o.z) / slope;
  float near = max(max((-b - h) / a, min(end1, end2)), 0.0);
  float far = min((-b + h) / a, max(end1, end2));
  if (far <= near) discard;
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 light = vec3(0.0);
  vec3 pale = mix(colour, vec3(1.0), 0.6);
  float before = near;
  for (int i = 0; i < 6; i++) {
    // Closer together near the eye, where the detail shows.
    float u = (float(i) + jitter) / 6.0;
    float t = near + (far - near) * u * u;
    float stride = max(t - before, 0.0);
    before = t;
    vec3 p = o + d * t;
    float off = length(p.xy);
    float along = clamp(p.z / tail, 0.0, 1.0);
    float width = radius * mix(2.0, 6.0, along);
    float body = clamp(1.0 - off / width, 0.0, 1.0);
    float thin = (1.0 - along) * (1.0 - 0.6 * along) * smoothstep(-0.2, 1.2, p.z / radius);
    float round = clamp(1.0 - length(p) / coma, 0.0, 1.0);
    float glow = round * round * round * round * 3.0;
    vec3 gas = pale * glow;
    if (body * thin > 0.004) {
      // Long threads, blown down the tail.
      float threads = noise(vec3(p.xy / (width * 0.16) + 40.0, p.z / 2600.0 - time * 0.35 * flow));
      float puffs = noise(vec3(p.xy / (width * 0.45) + 9.0, p.z / 900.0 - time * 0.6 * flow));
      float dust = body * body * thin * (0.25 + 1.1 * puffs * puffs);
      float ion = body * body * body * body * body * thin * smoothstep(0.35, 0.8, threads) * 2.2;
      gas += colour * colour * (dust + ion) + pale * dust * 0.25;
    }
    light += gas * stride / (radius * 4.5);
  }
  gl_FragColor = vec4((1.0 - exp(-light)) * 0.85, 1.0);
  #include<logDepthFragment>
}`;

// Follows each ray of light as it bends round a black hole. Lengths are in radii of the hole.
const HOLE = `
precision highp float;
varying vec3 vWorld;
varying vec2 vUV;
uniform vec3 eye;
uniform vec3 centre;
uniform vec3 up;
uniform vec3 colour;
uniform float radius;
uniform float lens;
uniform float time;
uniform sampler2D noiseMap;
uniform sampler2D skyMap;
#include<logDepthDeclaration>
${NOISE}
vec3 skyAt(vec3 d) {
  vec2 uv = vec2(-atan(d.z, d.x) / 6.2831853, 0.5 - asin(clamp(d.y, -1.0, 1.0)) / 3.14159265);
  vec3 light = texture2DLodEXT(skyMap, uv, 0.0).rgb;
  // A scatter of stars, one at most in each cell of a grid around the sky.
  vec3 cell = floor(d * 46.0);
  vec3 dice = fract(sin(vec3(dot(cell, vec3(127.1, 311.7, 74.7)), dot(cell, vec3(269.5, 183.3, 246.1)), dot(cell, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
  vec3 star = normalize(cell + 0.2 + dice * 0.6);
  float spark = smoothstep(0.0032, 0.0008, length(d - star)) * step(0.82, dice.x);
  return light + spark * (0.35 + dice.y * 0.65);
}
void main() {
  vec3 ray = normalize(vWorld - eye);
  vec3 p = (eye - centre) / radius;
  float b = dot(p, ray);
  float h = b * b - dot(p, p) + lens * lens;
  if (h <= 0.0) discard;
  h = sqrt(h);
  if (-b + h <= 0.0) discard;
  p += ray * max(0.0, -b - h);
  float miss = length(cross(p, ray));
  // Nothing out here is changed enough to see.
  if (miss > lens * 0.86) discard;
  vec3 v = ray;
  vec3 side = normalize(abs(up.y) < 0.95 ? cross(up, vec3(0.0, 1.0, 0.0)) : cross(up, vec3(1.0, 0.0, 0.0)));
  vec3 other = cross(up, side);
  vec3 glow = vec3(0.0);
  float clear = 1.0;
  float caught = 0.0;
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  for (int i = 0; i < 26; i++) {
    float r = length(p);
    if (r < 1.0) { caught = 1.0; break; }
    if (r > 6.6 && dot(p, v) > 0.0) break;
    float stride = clamp(r * 0.27, 0.12, 1.9) * (i == 0 ? 0.4 + 0.6 * jitter : 1.0);
    vec3 turn = cross(p, v);
    // Eased off towards the edge, so that nothing jumps where the bending starts.
    float ease = clamp((lens - r) / 3.0, 0.0, 1.0);
    v = normalize(v - p * (1.5 * dot(turn, turn) / (r * r * r * r * r)) * stride * ease);
    vec3 next = p + v * stride;
    float before = dot(p, up);
    float after = dot(next, up);
    if (before * after < 0.0) {
      vec3 q = mix(p, next, before / (before - after));
      float far = length(q);
      float band = smoothstep(2.0, 2.7, far) * smoothstep(6.4, 4.2, far);
      if (band > 0.0) {
        vec2 flat_ = vec2(dot(q, side), dot(q, other));
        float spin = time * 0.5;
        vec2 round = mat2(cos(spin), -sin(spin), sin(spin), cos(spin)) * flat_ / far;
        float streaks = noise(vec3(round * 2.6 + 20.0, far * 5.0)) * 0.6 + noise(vec3(round * 6.0 + 50.0, far * 13.0)) * 0.4;
        float heat = 1.0 - smoothstep(2.2, 6.0, far);
        // The side coming towards us is brighter.
        float speed = dot(normalize(cross(up, q)), -v) * 0.62 / sqrt(far * 0.5);
        float beam = pow(max(0.05, 1.0 + speed), 3.0);
        vec3 tint = mix(colour * colour * vec3(1.0, 0.55, 0.4), mix(colour, vec3(1.0), 0.3), heat);
        float thick = band * (0.08 + 1.5 * streaks * streaks * streaks);
        glow += clear * tint * thick * min(beam, 2.2) * (0.35 + 0.75 * heat);
        clear *= 1.0 - clamp(thick * 0.75, 0.0, 0.92);
      }
    }
    p = next;
  }
  vec3 back = caught > 0.5 ? vec3(0.0) : skyAt(v);
  // Far from the middle light is hardly bent, so the real view behind shows through.
  float cover = max(caught, smoothstep(lens * 0.86, lens * 0.5, miss));
  float light = 1.0 - clear * (1.0 - cover);
  vec3 shown = 1.0 - exp(-glow * 1.25);
  gl_FragColor = vec4((shown + back * clear * cover) / max(light, 0.001), light);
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

// The surface of a sea with no planet under it, from above and from below.
const WATER = `
precision highp float;
varying vec3 vWorld;
varying vec2 vUV;
uniform vec3 eye;
uniform vec3 centre;
uniform vec3 sunDirection;
uniform vec3 colour;
uniform vec3 haze;
uniform float radius;
uniform float murk;
uniform float time;
uniform float within;
uniform sampler2D noiseMap;
#include<logDepthDeclaration>
${NOISE}float swell(vec3 p) {
  return noise(p + time * 0.05) * 0.6 + noise(p * 2.9 - time * 0.09) * 0.28 + noise(p * 7.3 + time * 0.16) * 0.12;
}
void main() {
  vec3 normal = normalize(vWorld - centre);
  vec3 ray = vWorld - eye;
  float range = length(ray);
  ray /= range;
  // Waves look the same size however big the sea is, and fade out before they get too fine to draw.
  float near = exp(-range / 9000.0);
  vec3 p = normal * radius / 1500.0;
  float e = 0.06;
  vec3 side = normalize(cross(normal, abs(normal.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 other = cross(normal, side);
  float here = swell(p);
  vec3 slope = side * (swell(p + side * e) - here) + other * (swell(p + other * e) - here);
  vec3 wave = normalize(normal - slope * mix(1.2, 5.0, near));
  float day = dot(normal, sunDirection);
  if (within < 0.5) {
    float facing = max(0.0, dot(wave, -ray));
    float mirror = 0.03 + 0.97 * pow(1.0 - facing, 5.0);
    float lit = smoothstep(-0.25, 0.9, dot(wave, sunDirection));
    float shine = pow(max(0.0, dot(reflect(ray, wave), sunDirection)), 220.0) * 2.2 + pow(max(0.0, dot(reflect(ray, wave), sunDirection)), 24.0) * 0.22;
    vec3 deep = colour * colour * colour * (0.06 + 0.95 * lit);
    vec3 shallow = mix(colour, vec3(0.75, 1.0, 0.95), 0.35) * lit;
    vec3 shown = mix(deep, shallow, 0.1 + 0.5 * pow(1.0 - facing, 2.0) + 0.25 * (here - 0.5));
    shown += vec3(0.5, 0.7, 0.85) * mirror * (0.08 + 0.5 * lit) + vec3(1.0, 0.97, 0.9) * shine;
    float foam = smoothstep(0.66, 0.78, here + noise(p * 19.0) * 0.12) * (0.25 + 0.75 * lit);
    shown = mix(shown, vec3(0.9, 0.97, 1.0) * (0.12 + 0.88 * lit), foam * 0.4);
    gl_FragColor = vec4(shown, mix(0.72, 0.97, smoothstep(0.0, 0.35, facing)));
  } else {
    // Looking up from below, all of the sky is squeezed into a round window overhead. Beyond that the surface is a mirror.
    float up = abs(dot(wave, ray));
    float window = smoothstep(0.62, 0.74, up);
    float light = smoothstep(-0.35, 0.9, day);
    float ripples = pow(1.0 - abs(here * 2.0 - 1.0), 7.0);
    vec3 sky = mix(colour, vec3(0.8, 1.0, 0.98), 0.45) * light * (0.55 + 0.9 * ripples);
    sky += vec3(1.0, 0.98, 0.9) * pow(max(0.0, dot(ray, sunDirection)), 60.0) * 1.3;
    vec3 under = haze * (1.1 + 0.9 * ripples * light);
    float clear = exp(-pow(range * murk, 2.0));
    gl_FragColor = vec4(mix(haze, mix(under, sky, window), clear), 1.0 - 0.35 * window * clear);
  }
  #include<logDepthFragment>
}`;

// The skin of the bubble round a wormhole. Brightest where it is seen edge on.
const BUBBLE = `
precision highp float;
varying vec3 vWorld;
varying vec2 vUV;
uniform vec3 eye;
uniform vec3 centre;
uniform float time;
uniform float presence;
#include<logDepthDeclaration>
void main() {
  vec3 normal = normalize(vWorld - centre);
  float facing = abs(dot(normal, normalize(vWorld - eye)));
  float rim = pow(1.0 - facing, 3.0);
  // Three sets of fine lines that cross, drifting slowly.
  vec3 way = vec3(dot(normal, vec3(0.94, 0.1, 0.33)), dot(normal, vec3(-0.3, 0.9, 0.3)), dot(normal, vec3(0.1, -0.35, 0.93)));
  vec3 lines = smoothstep(0.985, 1.0, abs(cos(way * 26.0 + time * vec3(0.05, 0.04, -0.045))));
  float web = max(lines.x, max(lines.y, lines.z));
  // Faint from within, where it is all around.
  web *= distance(eye, centre) < distance(vWorld, centre) ? 0.35 : 1.0;
  float light = rim * 0.5 + web * (0.035 + rim * 0.35);
  gl_FragColor = vec4(vec3(0.3, 0.68, 1.0) * light * presence, 1.0);
  #include<logDepthFragment>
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
Effect.ShadersStore['bubbleFragmentShader'] = BUBBLE;
Effect.ShadersStore['cloudFragmentShader'] = CLOUD;
Effect.ShadersStore['waterFragmentShader'] = WATER;
Effect.ShadersStore['cometFragmentShader'] = COMET;
Effect.ShadersStore['holeFragmentShader'] = HOLE;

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

/** The safe bubble round a wormhole: a clear skin that catches the light at its edge. */
export const bubbleMaterial = (name: string, scene: Scene): ShaderMaterial => {
  const material = new ShaderMaterial(name, scene, { vertex: 'space', fragment: 'bubble' }, {
    attributes: ['position', 'uv'],
    uniforms: ['world', 'worldViewProjection', 'eye', 'centre', 'time', 'presence'],
    needAlphaBlending: true,
  });
  material.alphaMode = Constants.ALPHA_ADD;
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

export const waterMaterial = (name: string, scene: Scene, noise: BaseTexture): ShaderMaterial => {
  const material = new ShaderMaterial(name, scene, { vertex: 'space', fragment: 'water' }, {
    attributes: ['position', 'uv'],
    uniforms: ['world', 'worldViewProjection', 'eye', 'centre', 'sunDirection', 'colour', 'haze', 'radius', 'murk', 'time', 'within'],
    samplers: ['noiseMap'],
    needAlphaBlending: true,
  });
  material.setTexture('noiseMap', noise);
  material.useLogarithmicDepth = true;
  return material;
};

export const cometMaterial = (name: string, scene: Scene, noise: BaseTexture): ShaderMaterial => {
  const material = new ShaderMaterial(name, scene, { vertex: 'space', fragment: 'comet' }, {
    attributes: ['position', 'uv'],
    uniforms: [
      'world', 'worldViewProjection', 'eye', 'head', 'axis', 'side', 'colour', 'radius', 'tail', 'coma', 'reach', 'flow', 'time',
    ],
    samplers: ['noiseMap'],
    needAlphaBlending: true,
  });
  material.alphaMode = Constants.ALPHA_ADD;
  material.setTexture('noiseMap', noise);
  material.useLogarithmicDepth = true;
  return material;
};

export const holeMaterial = (name: string, scene: Scene, noise: BaseTexture, sky: BaseTexture): ShaderMaterial => {
  const material = new ShaderMaterial(name, scene, { vertex: 'space', fragment: 'hole' }, {
    attributes: ['position', 'uv'],
    uniforms: ['world', 'worldViewProjection', 'eye', 'centre', 'up', 'colour', 'radius', 'lens', 'time'],
    samplers: ['noiseMap', 'skyMap'],
    needAlphaBlending: true,
  });
  material.setTexture('noiseMap', noise);
  material.setTexture('skyMap', sky);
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
