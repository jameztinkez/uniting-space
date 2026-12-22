import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector2, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import type { Ground, GroundDef, GroundKind } from '../sim/ground';
import type { Vec3 } from '../sim/math';
import { createRng } from '../sim/rng';
import { domeMaterial, landMaterial } from './land-shaders';

interface Look {
  shore: string; low: string; high: string; cliff: string; peak: string; peakAt: number;
  deep: string; shallow: string; sea: 0 | 1 | 2;
  zenith: string; horizon: string; sun: string; clouds: string; cover: number;
  /** One over the distance at which the haze gets thick, in metres. */
  haze: number;
}

const LOOKS: Record<GroundKind, Look> = {
  terran: {
    shore: '#cdb888', low: '#44702f', high: '#7a8a4c', cliff: '#6e655b', peak: '#eef3f6', peakAt: 900, deep: '#0a3a58', shallow: '#2f9aa0', sea: 0,
    zenith: '#2c6cc0', horizon: '#a3c6e2', sun: '#fff0d2', clouds: '#f4f6f8', cover: 0.52, haze: 1 / 34_000,
  },
  desert: {
    shore: '#dcb880', low: '#cc9258', high: '#b46a3a', cliff: '#8c4a2a', peak: '#d8a468', peakAt: 9000, deep: '#c8a070', shallow: '#e0c090', sea: 1,
    zenith: '#6f86ac', horizon: '#ecc794', sun: '#ffe2b0', clouds: '#f2d8b4', cover: 0.3, haze: 1 / 27_000,
  },
  ice: {
    shore: '#d3e4ee', low: '#dfeaf1', high: '#f2f7fa', cliff: '#7893a8', peak: '#ffffff', peakAt: 700, deep: '#5b93b4', shallow: '#a9d4e4', sea: 1,
    zenith: '#3f74ac', horizon: '#d3e3ee', sun: '#f2f6ff', clouds: '#eef3f8', cover: 0.45, haze: 1 / 25_000,
  },
  lava: {
    shore: '#40241c', low: '#332a28', high: '#443833', cliff: '#1f1a1a', peak: '#6a5a50', peakAt: 900, deep: '#000000', shallow: '#000000', sea: 2,
    zenith: '#2a1418', horizon: '#a8481f', sun: '#ffb27a', clouds: '#5a3630', cover: 0.62, haze: 1 / 20_000,
  },
};

/** The colour of the air near the ground. */
export const airOf = (ground: GroundDef): string => LOOKS[ground.kind].horizon;

/** The smallest tiles are this wide, and each step up doubles it. */
const TILE = 800;
const CELLS = 32;
const LEVELS = 6;
/** A tile is split in four once it is closer than this many times its own width. */
const SPLIT = 1.15;
/** Tiles kept in case the ship turns back. */
const KEPT = 300;
/** Milliseconds a frame may spend on making tiles while flying, and while nobody is watching. */
const [BUDGET, RUSH] = [3.5, 14];
/** Trees or rocks tried for in each of the smallest tiles. Tiles up to this level have them. */
const PROPS = 150;
const PROP_LEVEL = 1;

interface Tile {
  mesh: Mesh;
  usedAt: number;
}

/** Land in every direction, finest under the ship, with the sky over it. */
export class GroundView {
  readonly look: Look;
  readonly dome: Mesh;
  private readonly material: ShaderMaterial;
  private readonly sky: ShaderMaterial;
  private readonly tiles = new Map<string, Tile>();
  private wanted: { key: string; level: number; ix: number; iz: number; range: number }[] = [];
  private frame = 0;
  private settled = false;
  /** True once it has been ready at least once. From then on, making land must not hold up flying. */
  private begun = false;

  constructor(private readonly scene: Scene, private readonly ground: Ground, noise: BaseTexture) {
    this.look = LOOKS[ground.def.kind];
    const { look } = this;
    this.material = landMaterial(scene, noise);
    this.sky = domeMaterial(scene, noise);
    const sun = Vector3.FromArray(ground.def.sun).normalize();
    for (const material of [this.material, this.sky]) {
      material.setColor3('zenith', Color3.FromHexString(look.zenith));
      material.setColor3('horizon', Color3.FromHexString(look.horizon));
      material.setColor3('sunColour', Color3.FromHexString(look.sun));
      material.setVector3('sunDirection', sun);
    }
    for (const key of ['shore', 'low', 'high', 'cliff', 'peak', 'deep', 'shallow'] as const) this.material.setColor3(key, Color3.FromHexString(look[key]));
    this.material.setFloat('peakAt', look.peakAt);
    this.material.setFloat('sea', look.sea);
    this.sky.setColor3('cloudColour', Color3.FromHexString(look.clouds));
    this.sky.setFloat('cover', look.cover);
    this.dome = CreateSphere('dome', { diameter: 200_000, segments: 16, sideOrientation: Mesh.BACKSIDE }, scene);
    this.dome.material = this.sky;
    this.dome.alwaysSelectAsActiveMesh = true;
    // Distant haze over the ships and buildings too.
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = look.haze * 1.1;
    scene.fogColor = Color3.FromHexString(look.horizon);
  }

  /** Makes some of the land around a point. True once there is land everywhere it is needed. */
  prepare(position: Vec3): boolean {
    if (!this.begun) this.draw(position, Vector3.Zero(), 0);
    return this.begun;
  }

  draw(position: Vec3, eye: Vector3, time: number): void {
    this.frame++;
    this.wanted = [];
    for (const { mesh } of this.tiles.values()) mesh.setEnabled(false);
    const span = TILE * 2 ** LEVELS;
    const [cx, cz] = [Math.floor(position.x / span), Math.floor(position.z / span)];
    for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) this.show(position, LEVELS, ix, iz);
    this.make();
    this.settled = this.wanted.length === 0;
    this.begun ||= this.settled;
    for (const [key, tile] of this.tiles) {
      if (tile.usedAt === this.frame) {
        const [x, y, z] = tile.mesh.metadata as [number, number, number];
        tile.mesh.position.set(x - position.x, y - position.y, z - position.z);
      } else if (this.tiles.size > KEPT && tile.usedAt < this.frame - 600) {
        tile.mesh.dispose();
        this.tiles.delete(key);
      }
    }
    this.dome.position.copyFrom(eye);
    const thin = Math.exp(-Math.max(0, position.y) / 7000);
    this.material.setVector3('eye', eye);
    this.material.setVector2('shift', new Vector2(position.x % 204_800, position.z % 204_800));
    this.material.setFloat('time', time);
    this.material.setFloat('haze', this.look.haze * (0.45 + 0.55 * thin));
    this.sky.setVector3('eye', eye);
    this.sky.setFloat('time', time);
    this.sky.setVector2('drift', new Vector2(position.x / 26_000 + time * 0.0016, position.z / 26_000));
  }

  /** Draws a tile, or the four that make it up if they are close enough to matter and have been made. */
  private show(from: Vec3, level: number, ix: number, iz: number): void {
    const size = TILE * 2 ** level;
    const gap = (at: number, i: number): number => Math.max(0, i * size - at, at - (i + 1) * size);
    const range = Math.hypot(gap(from.x, ix), gap(from.z, iz), Math.max(0, from.y - 900));
    const key = `${level},${ix},${iz}`;
    const tile = this.tiles.get(key);
    if (level > 0 && range < size * SPLIT) {
      const parts = [0, 1, 2, 3].map((i) => [ix * 2 + (i & 1), iz * 2 + (i >> 1)] as const);
      const missing = parts.filter(([x, z]) => !this.tiles.has(`${level - 1},${x},${z}`));
      if (missing.length === 0) {
        if (tile) tile.usedAt = this.frame;
        for (const [x, z] of parts) this.show(from, level - 1, x, z);
        return;
      }
      if (tile) for (const [x, z] of missing) this.wanted.push({ key: `${level - 1},${x},${z}`, level: level - 1, ix: x, iz: z, range });
    }
    if (tile) {
      tile.usedAt = this.frame;
      tile.mesh.setEnabled(true);
    } else this.wanted.push({ key, level, ix, iz, range });
  }

  private make(): void {
    if (this.wanted.length === 0) return;
    // Whatever is missing altogether comes first, then the closest.
    this.wanted.sort((a, b) => b.level - a.level || a.range - b.range);
    const until = performance.now() + (this.begun ? BUDGET : RUSH);
    do {
      const next = this.wanted.shift();
      if (!next) break;
      this.tiles.set(next.key, { mesh: this.build(next.level, next.ix, next.iz), usedAt: this.frame });
    } while (performance.now() < until);
    // Something was made, so there may be more to come.
    if (this.wanted.length === 0) this.wanted.push({ key: '', level: -1, ix: 0, iz: 0, range: Infinity });
  }

  private build(level: number, ix: number, iz: number): Mesh {
    const { ground } = this;
    const size = TILE * 2 ** level;
    const cell = size / CELLS;
    const [left, near] = [ix * size, iz * size];
    const wide = CELLS + 3;
    const lie = new Float32Array(wide * wide);
    for (let j = 0; j < wide; j++) for (let i = 0; i < wide; i++) lie[j * wide + i] = ground.height(left + (i - 1) * cell, near + (j - 1) * cell);

    const positions: number[] = [];
    const normals: number[] = [];
    const colours: number[] = [];
    const lies: number[] = [];
    const indices: number[] = [];
    const point = (i: number, j: number, sunk: number): void => {
      const at = (j + 1) * wide + i + 1;
      const h = lie[at]!;
      positions.push(i * cell, Math.max(0, h) - sunk, j * cell);
      const [nx, nz] = [lie[at - 1]! - lie[at + 1]!, lie[at - wide]! - lie[at + wide]!];
      const long = Math.hypot(nx, 2 * cell, nz);
      normals.push(nx / long, (2 * cell) / long, nz / long);
      colours.push(0, 0, 0, 0);
      lies.push(h, damp(left + i * cell, near + j * cell));
    };
    const row = CELLS + 1;
    for (let j = 0; j < row; j++) for (let i = 0; i < row; i++) point(i, j, 0);
    for (let j = 0; j < CELLS; j++) {
      for (let i = 0; i < CELLS; i++) {
        const a = j * row + i;
        indices.push(a, a + row + 1, a + row, a, a + 1, a + row + 1);
      }
    }
    // A skirt hangs from the edge, so no gap shows where finer land meets coarser.
    const edge = [
      ...Array.from({ length: row }, (_, i) => [i, 0]), ...Array.from({ length: row }, (_, j) => [CELLS, j]),
      ...Array.from({ length: row }, (_, i) => [CELLS - i, CELLS]), ...Array.from({ length: row }, (_, j) => [0, CELLS - j]),
    ] as [number, number][];
    const first = positions.length / 3;
    for (const [i, j] of edge) point(i, j, size * 0.05);
    edge.forEach(([i, j], n) => {
      const [m, o] = edge[(n + 1) % edge.length]!;
      const [a, b, c, d] = [j * row + i, o * row + m, first + n, first + ((n + 1) % edge.length)];
      indices.push(a, b, d, a, d, c);
    });
    if (level <= PROP_LEVEL) this.plant(level, ix, iz, { positions, normals, colours, lies, indices });

    const mesh = new Mesh(`land-${level}`, this.scene);
    const data = new VertexData();
    Object.assign(data, { positions, normals, colors: colours, uvs: lies, indices });
    data.applyToMesh(mesh);
    mesh.material = this.material;
    mesh.metadata = [left, 0, near];
    mesh.renderingGroupId = 1;
    mesh.isPickable = false;
    return mesh;
  }

  /** Trees, spires and boulders, in the same places however far away they are seen from. */
  private plant(level: number, ix: number, iz: number, into: Shapes): void {
    const { ground } = this;
    const { kind, rows, seed, pads } = ground.def;
    const many = 2 ** level;
    const [left, near] = [ix * TILE * many, iz * TILE * many];
    for (let part = 0; part < many * many; part++) {
      const [px, pz] = [ix * many + (part % many), iz * many + Math.floor(part / many)];
      const roll = createRng(seed ^ Math.imul(px, 73_856_093) ^ Math.imul(pz, 19_349_663));
      for (let n = 0; n < PROPS; n++) {
        const [a, b, c, d] = [roll(), roll(), roll(), roll()];
        // An orchard is planted in lines. Everything else grows where it likes.
        const x = (px + (rows ? (Math.floor(n / 25) + 0.5) / 6 : a)) * TILE;
        const z = (pz + (rows ? ((n % 25) + 0.5) / 25 : b)) * TILE;
        const wood = damp(x, z);
        if (kind === 'terran' ? !rows && wood < 0.35 + c * 0.4 : c > (kind === 'ice' ? 0.22 : 0.28)) continue;
        if (pads.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius * 1.15)) continue;
        const h = ground.height(x, z);
        if (h < 9 || (kind === 'terran' && h > 760)) continue;
        const steep = Math.hypot(ground.height(x + 10, z) - h, ground.height(x, z + 10) - h) / 10;
        if (steep > (kind === 'terran' ? 0.5 : 0.9)) continue;
        const foot: Point = [x - left, h - 3, z - near];
        if (kind === 'terran') {
          const tall = rows ? 24 : 15 + d * 17;
          const shade = 0.75 + a * 0.45;
          const leaf: Point = rows ? [0.3 * shade, 0.42 * shade, 0.16 * shade] : [0.13 * shade, 0.27 * shade, 0.13 * shade];
          cone(into, foot, tall * 0.3, tall * 0.72, leaf);
          cone(into, [foot[0], foot[1] + tall * 0.38, foot[2]], tall * 0.21, tall * 0.62, leaf);
        } else if (kind === 'desert') cone(into, foot, 8 + d * 16, 18 + d * d * 95, [0.6, 0.34, 0.2], 0.45, (a - 0.5) * 12);
        else if (kind === 'ice') cone(into, foot, 5 + d * 9, 22 + d * d * 80, [0.62, 0.83, 0.93], 0, (a - 0.5) * 36);
        else cone(into, foot, 9 + d * 12, 14 + d * 60, [0.17, 0.14, 0.14], 0.8, 0);
      }
    }
  }
}

type Point = [number, number, number];

interface Shapes {
  positions: number[];
  normals: number[];
  colours: number[];
  lies: number[];
  indices: number[];
}

/** Slow changes over the land: how wet it is, from 0 to 1. */
const damp = (x: number, z: number): number =>
  0.5 + 0.25 * Math.sin(x / 1130 + 1.7 * Math.sin(z / 1710)) + 0.25 * Math.sin(z / 890 + 1.3 * Math.sin(x / 2030 + 2));

const SIDES = 5;

/** A cone with its point cut off at `top` times its width, leaning over by `lean` metres. */
const cone = ({ positions, normals, colours, lies, indices }: Shapes, [x, y, z]: Point, wide: number, tall: number, colour: Point, top = 0, lean = 0): void => {
  const first = positions.length / 3;
  for (let i = 0; i < SIDES; i++) {
    const [cos, sin] = [Math.cos((i / SIDES) * Math.PI * 2), Math.sin((i / SIDES) * Math.PI * 2)];
    positions.push(x + cos * wide, y, z + sin * wide, x + cos * wide * top + lean, y + tall, z + sin * wide * top + lean * 0.4);
    for (let end = 0; end < 2; end++) {
      normals.push(cos * 0.86, 0.5, sin * 0.86);
      colours.push(...colour, 1);
      lies.push(100, 0.5);
    }
    const [a, b] = [first + i * 2, first + ((i + 1) % SIDES) * 2];
    indices.push(a, a + 1, b + 1, a, b + 1, b);
  }
  if (top === 0) return;
  positions.push(x + lean, y + tall, z + lean * 0.4);
  normals.push(0, 1, 0);
  colours.push(...colour, 1);
  lies.push(100, 0.5);
  const middle = first + SIDES * 2;
  for (let i = 0; i < SIDES; i++) indices.push(middle, first + ((i + 1) % SIDES) * 2 + 1, first + i * 2 + 1);
};
