import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Constants } from '@babylonjs/core/Engines/constants';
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

Effect.ShadersStore['spaceVertexShader'] = VERTEX;
Effect.ShadersStore['atmosphereFragmentShader'] = ATMOSPHERE;
Effect.ShadersStore['wormholeFragmentShader'] = WORMHOLE;

export const atmosphereMaterial = (name: string, scene: Scene): ShaderMaterial => {
  const material = new ShaderMaterial(name, scene, { vertex: 'space', fragment: 'atmosphere' }, {
    attributes: ['position', 'uv'],
    uniforms: [
      'world', 'worldViewProjection', 'eye', 'centre', 'sunDirection', 'colour', 'planetRadius', 'airRadius',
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
