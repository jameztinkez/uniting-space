import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec3 } from '../sim/math';
import '@babylonjs/core/Shaders/ShadersInclude/logDepthDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/logDepthFragment';
import '@babylonjs/core/Shaders/ShadersInclude/logDepthVertex';

/**
 * A flower of light round a star. Every petal is the same flat grid, and is bent into shape as it is drawn, so the whole
 * flower costs one draw and can open and close. `position` is how far across and along the petal a point is, and which
 * layer it is in; `uv` is the way the petal points, and how much bigger or smaller than its neighbours it is.
 */
const PETAL_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
uniform float radius;
uniform float open;
varying vec2 vAt;
varying float vLayer;
#include<logDepthDeclaration>
void main() {
  float u = position.x;
  float v = position.y;
  float layer = position.z;
  // Out from the middle, and up. The inner petals stand up, and the outer ones lie almost flat.
  vec2 foot = vec2(0.25, -1.04);
  vec2 bend = layer < 0.5 ? vec2(1.42, -0.62) : layer < 1.5 ? vec2(1.9, -0.95) : vec2(2.2, -1.2);
  vec2 tip = layer < 0.5 ? vec2(1.5, 1.42) : layer < 1.5 ? vec2(2.45, 0.86) : vec2(3.25, 0.02);
  tip = mix(vec2(1.0 + layer * 0.12, 2.1 - layer * 0.1), tip, open);
  bend = mix(vec2(1.5 + layer * 0.1, -0.5), bend, open);
  tip *= uv.y;
  float w = 1.0 - v;
  vec2 line = foot * w * w + bend * 2.0 * v * w + tip * v * v;
  float wide = (layer < 0.5 ? 0.62 : layer < 1.5 ? 0.66 : 0.6) * sin(3.14159 * pow(v, 0.72));
  float cup = u * u * wide * 0.34;
  vec2 lie = normalize(tip - foot);
  line += vec2(-lie.y, lie.x) * cup;
  vec2 way = vec2(sin(uv.x), cos(uv.x));
  vec3 at = vec3(way.x * line.x + way.y * u * wide, line.y, way.y * line.x - way.x * u * wide) * radius;
  vAt = vec2(u, v);
  vLayer = layer;
  gl_Position = worldViewProjection * vec4(at, 1.0);
  #include<logDepthVertex>
}`;

const PETAL = `
precision highp float;
varying vec2 vAt;
varying float vLayer;
uniform float time;
uniform float calm;
#include<logDepthDeclaration>
void main() {
  float u = abs(vAt.x);
  float v = vAt.y;
  vec3 inner = mix(vec3(1.0, 0.78, 0.36), vec3(1.0, 0.42, 0.56), smoothstep(0.15, 0.95, v));
  vec3 middle = mix(vec3(1.0, 0.5, 0.42), vec3(0.95, 0.26, 0.62), smoothstep(0.2, 0.9, v));
  vec3 outer = mix(vec3(0.55, 0.3, 0.75), vec3(0.08, 0.46, 0.92), smoothstep(0.25, 0.85, v));
  vec3 tint = vLayer < 0.5 ? inner : vLayer < 1.5 ? middle : outer;
  // Veins run from the foot to the tip, and light runs along them.
  float veins = 0.5 + 0.5 * cos(vAt.x * 26.0);
  veins *= veins * (1.0 - v * 0.6);
  float edge = smoothstep(0.8, 0.99, u);
  float light = 0.13 + veins * 0.1 + edge * 0.32 + pow(v, 6.0) * 0.4;
  float run = fract(v * 0.8 - time * 0.07 + vLayer * 0.33);
  light += veins * smoothstep(0.86, 1.0, run) * (0.35 + calm * 1.2);
  light *= smoothstep(0.0, 0.3, v) * (0.85 + calm * 0.9);
  gl_FragColor = vec4(tint * light, 1.0);
  #include<logDepthFragment>
}`;

/** Threads of light from the flower to every door. They face the camera, and never get too thin to see. `uv` is how far along a point is, and which side of the thread it is on. */
const THREAD_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec4 color;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 eye;
varying vec2 vAt;
varying vec4 vTint;
#include<logDepthDeclaration>
void main() {
  vec3 at = (world * vec4(position, 1.0)).xyz;
  vec3 look = at - eye;
  float far = length(look);
  vec3 across = cross(look / far, normal);
  float reach = length(across);
  float wide = max(70.0, far * 0.0024);
  at += across / max(reach, 0.05) * wide * uv.y;
  vAt = uv;
  vTint = color;
  gl_Position = viewProjection * vec4(at, 1.0);
  #include<logDepthVertex>
}`;

const THREAD = `
precision highp float;
varying vec2 vAt;
varying vec4 vTint;
uniform float time;
uniform float calm;
#include<logDepthDeclaration>
void main() {
  float off = abs(vAt.y);
  float core = exp(-off * off * 14.0);
  float halo = (1.0 - off) * (1.0 - off);
  // Beads of light on every thread. They all set off from the middle together.
  float along = fract(vAt.x * 5.0 - time * 0.11);
  float bead = smoothstep(0.9, 0.97, along) * (1.0 - smoothstep(0.985, 1.0, along));
  float ends = smoothstep(0.0, 0.04, vAt.x) * (1.0 - smoothstep(0.985, 1.0, vAt.x));
  float light = (core * 0.42 + halo * 0.1) * (0.6 + calm * 2.2) + bead * (core * 1.5 + halo * 0.5);
  gl_FragColor = vec4(mix(vTint.rgb, vec3(1.0, 0.94, 0.8), core * 0.16 + bead * 0.45) * light * ends, 1.0);
  #include<logDepthFragment>
}`;

Effect.ShadersStore['petalVertexShader'] = PETAL_VERTEX;
Effect.ShadersStore['petalFragmentShader'] = PETAL;
Effect.ShadersStore['threadVertexShader'] = THREAD_VERTEX;
Effect.ShadersStore['threadFragmentShader'] = THREAD;

const LAYERS = [8, 10, 14];
const [ACROSS, ALONG] = [8, 16];
const JOINTS = 40;

/** Where a thread goes, seen from the star, and its colour: that of the star at the other end. */
export interface Thread { to: Vec3; colour: string }

export class LotusModel {
  private readonly petals: ShaderMaterial;
  private readonly threads: ShaderMaterial | null;
  private calm = 0;

  constructor(scene: Scene, private readonly radius: number, threads: Thread[], root: TransformNode) {
    this.petals = this.material(scene, 'petal', ['position', 'uv'], ['worldViewProjection', 'radius', 'open', 'time', 'calm']);
    this.petals.setFloat('radius', radius);
    const flower = this.mesh(scene, 'petals', buildPetals(), this.petals, root);
    // Its real shape is only known once it is drawn.
    flower.alwaysSelectAsActiveMesh = true;
    this.threads = threads.length > 0 ? this.material(scene, 'thread', ['position', 'normal', 'color', 'uv'], ['world', 'viewProjection', 'eye', 'time', 'calm']) : null;
    if (this.threads) this.mesh(scene, 'threads', buildThreads(threads, radius), this.threads, root).alwaysSelectAsActiveMesh = true;
    this.draw(0, 0, 0, null);
  }

  private material(scene: Scene, name: string, attributes: string[], uniforms: string[]): ShaderMaterial {
    const material = new ShaderMaterial(name, scene, { vertex: name, fragment: name }, { attributes, uniforms, needAlphaBlending: true });
    material.alphaMode = Constants.ALPHA_ADD;
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.useLogarithmicDepth = true;
    return material;
  }

  private mesh(scene: Scene, name: string, data: VertexData, material: ShaderMaterial, root: TransformNode): Mesh {
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.parent = root;
    return mesh;
  }

  /** `calm` is how far through being still the pilot is, from 0 to 1. The flower answers, slowly. */
  draw(time: number, seconds: number, calm: number, eye: Vector3 | null): void {
    this.calm += (calm - this.calm) * Math.min(1, seconds * 0.9);
    for (const material of [this.petals, this.threads]) {
      material?.setFloat('time', time);
      material?.setFloat('calm', this.calm);
    }
    // It breathes as slowly as somebody asleep, and opens all the way for a pilot who is still.
    this.petals.setFloat('open', 0.8 + 0.12 * Math.sin((time * Math.PI) / 14) * (1 - this.calm) + this.calm * 0.24);
    if (eye) this.threads?.setVector3('eye', eye);
  }

  get reach(): number {
    return this.radius * 3.3;
  }
}

const buildPetals = (): VertexData => {
  const [positions, uvs, indices]: [number[], number[], number[]] = [[], [], []];
  LAYERS.forEach((many, layer) => {
    for (let i = 0; i < many; i++) {
      const from = positions.length / 3;
      const turn = ((i + layer * 0.5) / many) * Math.PI * 2;
      const size = 0.96 + ((i * 7 + layer * 3) % 5) * 0.02;
      for (let v = 0; v <= ALONG; v++) for (let u = 0; u <= ACROSS; u++) {
        positions.push((u / ACROSS) * 2 - 1, v / ALONG, layer);
        uvs.push(turn, size);
      }
      for (let v = 0; v < ALONG; v++) for (let u = 0; u < ACROSS; u++) {
        const at = from + v * (ACROSS + 1) + u;
        indices.push(at, at + 1, at + ACROSS + 1, at + 1, at + ACROSS + 2, at + ACROSS + 1);
      }
    }
  });
  return Object.assign(new VertexData(), { positions, uvs, indices });
};

const buildThreads = (threads: Thread[], radius: number): VertexData => {
  const [positions, normals, colors, uvs, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []];
  for (const { to, colour } of threads) {
    const { r, g, b } = Color3.Lerp(Color3.FromHexString(colour), new Color3(1, 0.8, 0.45), 0.1);
    const flat = Math.hypot(to.x, to.z) || 1;
    // Up out of the middle of the flower, over the petals, and out to the door.
    const [start, over] = [[0, radius * 0.9, 0], [(to.x / flat) * radius * 2.6, radius * 2.1 + to.y * 0.3, (to.z / flat) * radius * 2.6]];
    const end = [to.x, to.y, to.z];
    const point = (t: number): number[] => start.map((a, i) => a * (1 - t) ** 2 + over[i]! * 2 * t * (1 - t) + end[i]! * t * t);
    const from = positions.length / 3;
    for (let i = 0; i <= JOINTS; i++) {
      const [at, ahead, behind] = [point(i / JOINTS), point(i / JOINTS + 0.01), point(i / JOINTS - 0.01)];
      const way = ahead.map((a, n) => a - behind[n]!);
      const long = Math.hypot(...way);
      for (const side of [-1, 1]) {
        positions.push(...at);
        normals.push(...way.map((n) => n / long));
        colors.push(r, g, b, 1);
        uvs.push(i / JOINTS, side);
      }
      if (i < JOINTS) indices.push(from + i * 2, from + i * 2 + 1, from + i * 2 + 2, from + i * 2 + 1, from + i * 2 + 3, from + i * 2 + 2);
    }
  }
  return Object.assign(new VertexData(), { positions, normals, colors, uvs, indices });
};
