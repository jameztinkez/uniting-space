import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector2, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import { EDGE, type Ground, type GroundDef, stormAt } from '../sim/ground';
import type { Vec3 } from '../sim/math';
import { PLOT, type Prop, damp } from '../sim/scenery';
import type { Sight } from '../sim/sights';
import type { Theme } from '../sim/themes';
import { birdMaterial, domeMaterial, landMaterial, shaftMaterial, wallMaterial } from './land-shaders';
import { type Look, lookOf } from './looks';

/** The thick air ends about this far up. */
const THICK = 1150;
/** The wall of weather: how far out, and how high. */
const [WALL_OUT, WALL_HIGH] = [EDGE + 1300, 5200];
const [FLOCKS, BIRDS] = [3, 13];

/** The smallest tiles are this wide, and each step up doubles it. */
const TILE = PLOT;
const CELLS = 32;
const LEVELS = 5;
/** A tile is split in four once it is closer than this many times its own width. */
const SPLIT = 1.15;
/** Tiles kept in case the ship turns back. */
const KEPT = 300;
/** Milliseconds a frame may spend on making tiles while flying, and while nobody is watching. */
const [BUDGET, RUSH] = [3.5, 14];
/** Tiles up to this level have trees and rocks. */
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
  private readonly wall: Mesh;
  private readonly weather: ShaderMaterial;
  private readonly shafts: { sight: Sight; mesh: Mesh; material: ShaderMaterial }[];
  private readonly flocks: { mesh: Mesh; material: ShaderMaterial; at: Vec3 }[];
  private readonly tiles = new Map<string, Tile>();
  private readonly standing: Mesh[] = [];
  private wanted: { key: string; level: number; ix: number; iz: number; range: number }[] = [];
  private frame = 0;
  private settled = false;
  /** True once it has been ready at least once. From then on, making land must not hold up flying. */
  private begun = false;

  constructor(private readonly scene: Scene, private readonly ground: Ground, noise: BaseTexture) {
    this.look = lookOf(ground.def);
    const { look } = this;
    this.material = landMaterial(scene, noise);
    this.sky = domeMaterial(scene, noise);
    this.weather = wallMaterial(scene, noise);
    const sun = Vector3.FromArray(ground.def.sun).normalize();
    for (const material of [this.material, this.sky, this.weather]) {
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
    this.material.setFloat('thick', THICK);
    this.material.setFloat('edge', EDGE - 200);
    this.weather.setFloat('thick', THICK);
    this.weather.setColor3('storm', Color3.FromHexString(look.storm));
    this.wall = CreateCylinder('weather', { diameter: WALL_OUT * 2, height: WALL_HIGH, tessellation: 72, cap: Mesh.NO_CAP }, scene);
    this.wall.material = this.weather;
    this.wall.alwaysSelectAsActiveMesh = true;
    this.wall.isPickable = false;
    for (const sight of ground.sights) this.stand(sight);
    this.shafts = ground.sights.map((sight) => {
      const mesh = new Mesh(`shaft-${sight.id}`, scene);
      const data = new VertexData();
      Object.assign(data, { positions: [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], indices: [0, 1, 2, 0, 2, 3] });
      data.applyToMesh(mesh);
      const material = shaftMaterial(scene);
      material.setColor3('colour', Color3.Lerp(Color3.FromHexString(look.sun), Color3.White(), 0.4));
      Object.assign(mesh, { material, alwaysSelectAsActiveMesh: true, isPickable: false });
      return { sight, mesh, material };
    });
    this.flocks = ground.def.kind === 'lava' ? [] : Array.from({ length: FLOCKS }, (_, i) => this.hatch(i));
    // Distant haze over the ships and buildings too.
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = look.haze;
    scene.fogColor = Color3.FromHexString(look.horizon);
  }

  /** Makes some of the land around a point. True once there is land everywhere it is needed. */
  prepare(position: Vec3): boolean {
    if (!this.begun) this.draw(position, Vector3.Zero(), 0);
    return this.begun;
  }

  /** `seen` holds the ids of the sights the pilot has been to. */
  draw(position: Vec3, eye: Vector3, time: number, seen: ReadonlySet<string> = NONE): void {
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
    for (const mesh of this.standing) {
      const [x, y, z] = mesh.metadata as [number, number, number];
      mesh.position.set(x - position.x, y - position.y, z - position.z);
    }
    this.dome.position.copyFrom(eye);
    const storm = stormAt(position);
    const haze = this.look.haze * (1 + storm * 9);
    const up = Math.max(0, position.y);
    this.scene.fogDensity = haze * (0.12 + 0.88 * Math.exp(-up / (THICK * 2)));
    for (const material of [this.material, this.weather]) {
      material.setVector3('eye', eye);
      material.setFloat('time', time);
      material.setFloat('up', position.y);
      material.setFloat('haze', haze);
    }
    this.material.setVector2('middle', new Vector2(-position.x, -position.z));
    this.wall.position.set(-position.x, WALL_HIGH / 2 - 500 - position.y, -position.z);
    this.weather.setFloat('within', storm);
    // Now and then, for a moment.
    this.weather.setFloat('flash', Math.sin(time * 0.7) > 0.8 && Math.sin(time * 23) > 0.3 ? 1 : 0);
    this.shine(position, eye, time, seen);
    this.glide(position, time);
    this.material.setVector2('shift', new Vector2(position.x % 204_800, position.z % 204_800));
    this.sky.setVector3('eye', eye);
    this.sky.setFloat('time', time);
    this.sky.setVector2('drift', new Vector2(position.x / 26_000 + time * 0.0016, position.z / 26_000));
  }

  /** Lights over whatever is still to be seen. */
  private shine(position: Vec3, eye: Vector3, time: number, seen: ReadonlySet<string>): void {
    for (const { sight, mesh, material } of this.shafts) {
      const range = Math.hypot(sight.x - position.x, sight.z - position.z);
      const show = seen.has(sight.id) ? 0 : Math.min(1, Math.max(0, (range - 900) / 1500)) * (0.3 + 0.5 * Math.exp(-range / 9000));
      mesh.setEnabled(show > 0.01);
      if (show <= 0.01) continue;
      mesh.position.set(sight.x - position.x, sight.floor + sight.tall * 0.8 - position.y, sight.z - position.z);
      material.setVector3('eye', eye);
      material.setFloat('time', time);
      material.setFloat('show', show);
    }
  }

  /** A few birds, going round in circles together. */
  private hatch(i: number): { mesh: Mesh; material: ShaderMaterial; at: Vec3 } {
    const mesh = new Mesh(`birds-${i}`, this.scene);
    const [positions, uvs, indices]: number[][] = [[], [], []];
    for (let bird = 0; bird < BIRDS; bird++) {
      const n = bird * 5;
      // Beak, tail, middle, and the two wing tips.
      positions!.push(0, 0, 1.5, 0, 0, -1.4, 0, 0, 0.2, -2.6, 0, -0.5, 2.6, 0, -0.5);
      uvs!.push(bird, 0, bird, 0, bird, 0, bird, 1, bird, 1);
      indices!.push(n, n + 3, n + 1, n, n + 1, n + 4);
    }
    const data = new VertexData();
    Object.assign(data, { positions, uvs, indices });
    data.applyToMesh(mesh);
    const material = birdMaterial(this.scene);
    const { kind } = this.ground.def;
    material.setColor3('colour', kind === 'ice' || (i + this.ground.def.seed) % 2 ? new Color3(0.94, 0.94, 0.92) : new Color3(0.16, 0.15, 0.17));
    material.setColor3('air', Color3.FromHexString(this.look.horizon));
    material.setFloat('wide', 2.3);
    Object.assign(mesh, { material, alwaysSelectAsActiveMesh: true, isPickable: false });
    return { mesh, material, at: { x: i * 1900 - 1500, y: 0, z: i * 2700 - 9000 } };
  }

  /** Flocks that are left behind turn up again somewhere ahead. */
  private glide(position: Vec3, time: number): void {
    const reach = 2600;
    const wrap = (n: number): number => n - Math.floor((n + reach) / (reach * 2)) * reach * 2;
    this.flocks.forEach(({ mesh, material, at }, i) => {
      const [x, z] = [wrap(at.x + time * 9 - position.x), wrap(at.z + time * (i - 1) * 7 - position.z)];
      const floor = this.ground.surface(position.x + x, position.z + z);
      const range = Math.hypot(x, z);
      mesh.setEnabled(position.y < floor + 2600);
      material.setVector3('flock', new Vector3(x, floor + 150 + i * 60 - position.y, z));
      material.setFloat('time', time);
      // They fade in and out with the haze, so nobody sees them come and go.
      material.setFloat('far', Math.min(1, Math.max(0, (range - 1300) / 1100)));
    });
  }

  /** One of the great things, all in one piece, so that it shows from the other side of the land. */
  private stand(sight: Sight): void {
    const into: Shapes = { positions: [], normals: [], colours: [], lies: [], indices: [] };
    for (const p of sight.props) {
      const { steps = 1 } = p;
      for (let i = 0; i < steps; i++) {
        const wide = p.wide * (1 + (p.top - 1) * (steps > 1 ? i / (steps - 1) : 0));
        facet(into, [p.foot.x - sight.x, p.foot.y + (p.tall * i) / steps, p.foot.z - sight.z], steps > 1 ? { ...p, wide, tall: p.tall / steps, top: 0.96 } : p);
      }
    }
    const mesh = new Mesh(sight.id, this.scene);
    const data = new VertexData();
    Object.assign(data, { positions: into.positions, normals: into.normals, colors: into.colours, uvs: into.lies, indices: into.indices });
    data.applyToMesh(mesh);
    Object.assign(mesh, { material: this.material, metadata: [sight.x, 0, sight.z], isPickable: false, alwaysSelectAsActiveMesh: true });
    this.standing.push(mesh);
  }

  /** Draws a tile, or the four that make it up if they are close enough to matter and have been made. */
  private show(from: Vec3, level: number, ix: number, iz: number): void {
    const size = TILE * 2 ** level;
    // Nothing shows through the weather at the edge.
    const nearest = (i: number): number => Math.max(0, i * size, -(i + 1) * size);
    if (Math.hypot(nearest(ix), nearest(iz)) > EDGE + 3400) return;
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
    const { kind, rows, theme } = this.ground.def;
    const many = 2 ** level;
    const [left, near] = [ix * TILE * many, iz * TILE * many];
    for (let part = 0; part < many * many; part++) {
      for (const p of this.ground.scenery(ix * many + (part % many), iz * many + Math.floor(part / many))) {
        const foot: Point = [p.foot.x - left, p.foot.y, p.foot.z - near];
        if (p.tint) {
          const { tint, sides = SIDES, steps = 1 } = p;
          // Each step is a block as wide as the slope is half way up it.
          for (let i = 0; i < steps; i++) {
            const at: Point = [foot[0], foot[1] + (p.tall * i) / steps, foot[2]];
            const wide = p.wide * (1 + (p.top - 1) * (steps > 1 ? i / (steps - 1) : 0));
            const light = steps > 1 ? 0.88 + (i % 2) * 0.16 : 1;
            cone(into, at, wide, p.tall / steps, [tint[0] * light, tint[1] * light, tint[2] * light], steps > 1 ? 0.95 : p.top, p.lean, sides);
          }
        } else if (p.tree) {
          const shade = 0.75 + p.shade * 0.45;
          const leaf = LEAF[rows ? 'rows' : theme ?? 'wild']!.map((n) => n * shade) as Point;
          cone(into, foot, p.wide, p.tall * 0.72, leaf);
          cone(into, [foot[0], foot[1] + p.tall * 0.38, foot[2]], p.tall * 0.21, p.tall * 0.62, leaf);
        } else cone(into, foot, p.wide, p.tall, ROCK[kind], p.top, p.lean);
      }
    }
  }
}

const NONE: ReadonlySet<string> = new Set();

type Point = [number, number, number];

const ROCK: Record<GroundDef['kind'], Point> = { terran: [0.5, 0.5, 0.5], desert: [0.6, 0.34, 0.2], ice: [0.62, 0.83, 0.93], lava: [0.17, 0.14, 0.14], cloud: [0.6, 0.56, 0.56] };

const WILD: Point = [0.13, 0.27, 0.13];
/** The colour of the trees. There is blossom where the monks live. */
const LEAF: Record<Theme | 'rows' | 'wild', Point> = {
  rows: [0.3, 0.42, 0.16], wild: WILD, forest: [0.14, 0.34, 0.12], ice: [0.4, 0.52, 0.52], fire: [0.36, 0.24, 0.12], cloud: [0.56, 0.6, 0.4],
  buddhist: [1.2, 0.5, 0.68], maya: [0.1, 0.36, 0.14], roman: [0.12, 0.25, 0.15],
  frontier: [0.3, 0.33, 0.15], harbour: [0.15, 0.4, 0.2], egyptian: [0.26, 0.38, 0.12], neon: [0.08, 0.32, 0.4], safari: [0.4, 0.4, 0.15], gothic: [0.34, 0.17, 0.3], machine: [0.5, 0.62, 0.62], toy: [0.12, 0.55, 0.2], living: [0.6, 0.2, 0.24], football: [0.16, 0.42, 0.14], cats: [0.3, 0.3, 0.3], lions: [0.46, 0.4, 0.14], hindu: [0.16, 0.44, 0.16],
};

interface Shapes {
  positions: number[];
  normals: number[];
  colours: number[];
  lies: number[];
  indices: number[];
}

const SIDES = 5;

/** A cone with its point cut off at `top` times its width, leaning over by `lean` metres. */
const cone = ({ positions, normals, colours, lies, indices }: Shapes, [x, y, z]: Point, wide: number, tall: number, colour: Point, top = 0, lean = 0, sides = SIDES): void => {
  const first = positions.length / 3;
  // Square things stand square, and are as wide as they are said to be across the flat.
  if (sides === 4) wide *= Math.SQRT2;
  for (let i = 0; i < sides; i++) {
    const angle = ((i + (sides === 4 ? 0.5 : 0)) / sides) * Math.PI * 2;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    positions.push(x + cos * wide, y, z + sin * wide, x + cos * wide * top + lean, y + tall, z + sin * wide * top + lean * 0.4);
    for (let end = 0; end < 2; end++) {
      normals.push(cos * 0.86, 0.5, sin * 0.86);
      colours.push(...colour, 1);
      lies.push(100, 0.5);
    }
    const [a, b] = [first + i * 2, first + ((i + 1) % sides) * 2];
    indices.push(a, a + 1, b + 1, a, b + 1, b);
  }
  if (top === 0) return;
  positions.push(x + lean, y + tall, z + lean * 0.4);
  normals.push(0, 1, 0);
  colours.push(...colour, 1);
  lies.push(100, 0.5);
  const middle = first + sides * 2;
  for (let i = 0; i < sides; i++) indices.push(middle, first + ((i + 1) % sides) * 2 + 1, first + i * 2 + 1);
};

/** One of the shapes that a great thing is made of, with flat faces and sharp edges. */
const facet = ({ positions, normals, colours, lies, indices }: Shapes, [x, y, z]: Point, { wide, tall, top, lean, leanZ = lean * 0.4, turn = 0, tint = [0.6, 0.6, 0.6], sides = SIDES }: Prop): void => {
  const across = sides === 4 ? wide * Math.SQRT2 : wide;
  const corner = (i: number, end: number): Point => {
    const angle = ((i + (sides === 4 ? 0.5 : 0)) / sides) * Math.PI * 2 + turn;
    const r = across * (end ? top : 1);
    return [x + Math.cos(angle) * r + lean * end, y + tall * end, z + Math.sin(angle) * r + leanZ * end];
  };
  const face = (points: Point[], normal: Point, light: number): void => {
    const first = positions.length / 3;
    for (const p of points) {
      positions.push(...p);
      normals.push(...normal);
      colours.push(tint[0] * light, tint[1] * light, tint[2] * light, 1);
      lies.push(100, 0.5);
    }
    for (let i = 2; i < points.length; i++) indices.push(first, first + i - 1, first + i);
  };
  // Which way a side faces depends on how much it narrows and leans.
  for (let i = 0; i < sides; i++) {
    const [a, b, c, d] = [corner(i, 0), corner(i + 1, 0), corner(i + 1, 1), corner(i, 1)];
    const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [(c[0] + d[0] - a[0] - b[0]) / 2, tall, (c[2] + d[2] - a[2] - b[2]) / 2]] as [Point, Point];
    const n: Point = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]];
    const long = Math.hypot(...n) || 1;
    face(top > 0 ? [a, b, c, d] : [a, b, c], [n[0] / long, n[1] / long, n[2] / long], 1);
  }
  if (top > 0) face(Array.from({ length: sides }, (_, i) => corner(i, 1)), [0, 1, 0], 1.06);
  face(Array.from({ length: sides }, (_, i) => corner(i, 0)), [0, -1, 0], 0.8);
};
