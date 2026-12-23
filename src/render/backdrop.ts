import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { type Vec3, clamp, length, normalize } from '../sim/math';
import { createRng } from '../sim/rng';
import { FIGURE_STARS } from '../sim/figures';
import type { SystemDef } from '../sim/system';

/** Stars and nebula that never get closer. Returns the meshes so they can be drawn first. */
export const buildSky = (scene: Scene, sky: SystemDef['sky'], nebula: Texture, pixelRatio: number): Mesh[] => {
  const dome = CreateSphere('nebula', { diameter: 2000, segments: 24, sideOrientation: Mesh.BACKSIDE }, scene);
  const domeMaterial = new StandardMaterial('nebula', scene);
  domeMaterial.emissiveTexture = nebula;
  domeMaterial.disableLighting = true;
  domeMaterial.disableDepthWrite = true;
  dome.material = domeMaterial;

  const rng = createRng(sky.seed);
  const layer = (name: string, count: number, size: number, brightness: number): Mesh => {
    const positions: number[] = [];
    const colors: number[] = [];
    for (let i = 0; i < count; i++) {
      const y = rng() * 2 - 1;
      const ring = Math.sqrt(1 - y * y);
      const angle = rng() * Math.PI * 2;
      positions.push(Math.cos(angle) * ring * 900, y * 900, Math.sin(angle) * ring * 900);
      const light = brightness * (0.25 + 0.75 * rng() ** 2.5);
      const warmth = rng();
      colors.push(light * (0.8 + warmth * 0.2), light * 0.9, light * (1.05 - warmth * 0.3), 1);
    }
    const mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = positions;
    data.colors = colors;
    data.indices = positions.slice(0, count).map((_, i) => i);
    data.applyToMesh(mesh);
    const material = new StandardMaterial(name, scene);
    material.emissiveColor = Color3.White();
    material.disableLighting = true;
    material.pointsCloud = true;
    material.pointSize = size * pixelRatio;
    material.disableDepthWrite = true;
    mesh.material = material;
    return mesh;
  };
  const meshes = [dome, layer('stars-small', 5000, 1.3, 0.9), layer('stars-large', 260, 2.4, 1)];
  if (sky.figure) {
    // High up ahead, looking along +Z, and rather larger than life.
    const { stars, lines } = FIGURE_STARS[sky.figure];
    const points = stars.map(([across, up]): [number, number, number] => {
      const [turn, rise] = [across * 1.7 * Math.PI / 180, (up * 1.7 + 19) * Math.PI / 180];
      return [Math.sin(turn) * Math.cos(rise) * 880, Math.sin(rise) * 880, Math.cos(turn) * Math.cos(rise) * 880];
    });
    {
      const mesh = new Mesh('figure-lines', scene);
      const data = new VertexData();
      data.positions = lines.flatMap(([a, b]) => [...points[a]!, ...points[b]!]);
      data.colors = lines.flatMap(() => [0.5, 0.42, 0.28, 1, 0.5, 0.42, 0.28, 1]);
      data.indices = Array.from({ length: lines.length * 2 }, (_, i) => i);
      data.applyToMesh(mesh);
      const material = new StandardMaterial('figure-lines', scene);
      material.emissiveColor = Color3.White();
      material.disableLighting = true;
      material.disableDepthWrite = true;
      material.fillMode = Constants.MATERIAL_LineListDrawMode;
      mesh.material = material;
      meshes.push(mesh);
    }
    for (const [i, [, , bright]] of stars.entries()) {
      const star = CreateSphere(`figure-star-${i}`, { diameter: 2.5 + bright * 4.5, segments: 6 }, scene);
      star.position.set(...points[i]!);
      star.bakeCurrentTransformIntoVertices();
      const material = new StandardMaterial(`figure-star-${i}`, scene);
      material.emissiveColor = new Color3(1, 0.95, 0.82);
      material.disableLighting = true;
      material.disableDepthWrite = true;
      star.material = material;
      meshes.push(star);
    }
  }
  for (const m of meshes) {
    m.infiniteDistance = true;
    m.alwaysSelectAsActiveMesh = true;
  }
  return meshes;
};

const DUST_COUNT = 420;
const DUST_RANGE = 420;

/** Specks around the ship that stretch into streaks. They are what makes speed and drift visible. */
export class Dust {
  readonly mesh: Mesh;
  private readonly specks: Float32Array;
  private readonly positions = new Float32Array(DUST_COUNT * 6);
  private readonly colors = new Float32Array(DUST_COUNT * 8);

  constructor(scene: Scene, name = 'dust', private readonly tint = [0.85, 0.88, 1]) {
    const rng = createRng(99 + name.length);
    this.specks = Float32Array.from({ length: DUST_COUNT * 3 }, () => (rng() * 2 - 1) * DUST_RANGE);
    this.mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = this.positions;
    data.colors = this.colors;
    data.indices = Array.from({ length: DUST_COUNT * 2 }, (_, i) => i);
    data.applyToMesh(this.mesh, true);
    this.mesh.hasVertexAlpha = true;
    this.mesh.alwaysSelectAsActiveMesh = true;
    const material = new StandardMaterial(name, scene);
    material.emissiveColor = Color3.White();
    material.disableLighting = true;
    material.useLogarithmicDepth = true;
    material.fillMode = Constants.MATERIAL_LineListDrawMode;
    material.alphaMode = Constants.ALPHA_ADD;
    this.mesh.material = material;
  }

  /** `moved` is how far the ship travelled since the last frame. */
  update(moved: Vec3, velocity: Vec3, presence = 1): void {
    this.mesh.setEnabled(presence > 0);
    if (presence <= 0) return;
    const [red, green, blue] = this.tint as [number, number, number];
    const speed = length(velocity);
    const streak = clamp(speed * 0.028, 0.7, 150);
    const direction = speed > 0.01 ? normalize(velocity) : { x: 0, y: 0, z: 1 };
    const brightness = clamp(0.35 + speed / 700, 0.35, 0.95) * presence;
    const step = [moved.x, moved.y, moved.z];
    const tail = [direction.x * streak, direction.y * streak, direction.z * streak];
    for (let i = 0; i < DUST_COUNT; i++) {
      let far = 0;
      for (let axis = 0; axis < 3; axis++) {
        const s = i * 3 + axis;
        const span = DUST_RANGE * 2;
        const shifted = this.specks[s]! - step[axis]! + DUST_RANGE;
        const p = shifted - Math.floor(shifted / span) * span - DUST_RANGE;
        this.specks[s] = p;
        this.positions[i * 6 + axis] = p;
        this.positions[i * 6 + 3 + axis] = p + tail[axis]!;
        far += p * p;
      }
      // Fade out at the edge of the box so specks never pop when they wrap round.
      const alpha = clamp(1.15 - Math.sqrt(far) / DUST_RANGE, 0, 1) * brightness;
      this.colors.set([red, green, blue, alpha, red, green, blue, alpha * 0.2], i * 8);
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.positions);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.colors);
  }
}
