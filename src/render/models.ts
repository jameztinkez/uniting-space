import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Scene } from '@babylonjs/core/scene';
import type { Theme } from '../sim/themes';
import { TOOTH } from '../sim/world';
import { createNoise, layered } from './noise';
import { STYLES } from './styles';

export type Point = [number, number, number];

export const paint = (scene: Scene, name: string, hex: string, shine = 0.15): StandardMaterial => {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = Color3.FromHexString(hex);
  material.specularColor = new Color3(shine, shine, shine);
  material.useLogarithmicDepth = true;
  return material;
};

export const glow = (scene: Scene, name: string, hex: string): StandardMaterial => {
  const material = new StandardMaterial(name, scene);
  material.emissiveColor = Color3.FromHexString(hex);
  material.disableLighting = true;
  material.useLogarithmicDepth = true;
  return material;
};

/** Flat-shaded convex solid. Each face is a loop of point indices; normals always face outwards. */
const solid = (scene: Scene, name: string, points: Point[], faces: number[][]): Mesh => {
  const at = points.map((p) => new Vector3(...p));
  const centre = at.reduce((sum, p) => sum.add(p), Vector3.Zero()).scale(1 / at.length);
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (const face of faces) {
    const [a, b, c] = [at[face[0]!]!, at[face[1]!]!, at[face[2]!]!];
    const normal = Vector3.Cross(b.subtract(a), c.subtract(a)).normalize();
    if (Vector3.Dot(normal, a.subtract(centre)) < 0) normal.scaleInPlace(-1);
    const start = positions.length / 3;
    for (const i of face) {
      positions.push(...points[i]!);
      normals.push(normal.x, normal.y, normal.z);
    }
    for (let i = 1; i < face.length - 1; i++) indices.push(start, start + i, start + i + 1);
  }
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.indices = indices;
  data.applyToMesh(mesh);
  return mesh;
};

/** Hexagonal hull through a series of cross-sections, given as [z, half width, half height, y]. */
export const hull = (scene: Scene, name: string, sections: [number, number, number, number][]): Mesh => {
  const pieces: Mesh[] = [];
  const outline = ([z, w, h, y]: [number, number, number, number]): Point[] => [
    [w, y, z], [w * 0.55, y + h, z], [-w * 0.55, y + h, z], [-w, y, z], [-w * 0.6, y - h, z], [w * 0.6, y - h, z],
  ];
  for (let s = 0; s < sections.length - 1; s++) {
    const points = [...outline(sections[s]!), ...outline(sections[s + 1]!)];
    const sides = [0, 1, 2, 3, 4, 5].map((i) => [i, (i + 1) % 6, ((i + 1) % 6) + 6, i + 6]);
    const caps = [];
    if (s === 0) caps.push([0, 1, 2, 3, 4, 5]);
    if (s === sections.length - 2) caps.push([6, 7, 8, 9, 10, 11]);
    pieces.push(solid(scene, name, points, [...sides, ...caps]));
  }
  return Mesh.MergeMeshes(pieces, true)!;
};

/** Six-sided block from two four-point ends. */
export const block = (scene: Scene, name: string, near: Point[], far: Point[]): Mesh =>
  solid(scene, name, [...near, ...far], [
    [0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7],
  ]);

export interface ShipModel {
  root: TransformNode;
  /** 0 is idle, 1 is full throttle; the thruster and warp go beyond 1. */
  setThrust(level: number, flicker: number): void;
}

export interface RaiderPaint {
  hull: StandardMaterial;
  /** The second colour of the theme, for ships that have patches. */
  patch: StandardMaterial;
  trim: StandardMaterial;
  flame: StandardMaterial;
}

/** Outlaws fly dark ships with red trim. Everybody else shows the colour of their faction. */
export const raiderPaint = (scene: Scene, colour: string | null = null, theme?: Theme): RaiderPaint => {
  const hullPaint = paint(scene, 'raider-hull', !colour ? '#5b4f55' : theme ? STYLES[theme].hull : '#a8adb4', 0.2);
  // A little of its own light, so raiders stay readable on the dark side of a planet.
  hullPaint.emissiveColor = theme === 'cats' ? new Color3(0.26, 0.26, 0.27) : theme === 'lions' ? new Color3(0.3, 0.21, 0.09) : theme === 'hindu' ? new Color3(0.03, 0.16, 0.2) : new Color3(0.05, 0.03, 0.035);
  const trim = glow(scene, 'raider-trim', colour ?? '#e0402c');
  const flame = glow(scene, 'raider-flame', colour ?? '#ff5a3c');
  flame.alphaMode = Constants.ALPHA_ADD;
  flame.alpha = 0.6;
  const patch = paint(scene, 'raider-patch', theme ? STYLES[theme].paint : '#3a3236', 0.2);
  patch.emissiveColor = theme === 'lions' ? new Color3(0.17, 0.08, 0.03) : theme === 'hindu' ? new Color3(0.2, 0.1, 0.02) : new Color3(0.03, 0.03, 0.034);
  for (const m of [hullPaint, patch, trim, flame]) m.backFaceCulling = false;
  return { hull: hullPaint, patch, trim, flame };
};

export const buildStation = (scene: Scene, name: string, theme?: Theme): TransformNode => {
  const style = theme && STYLES[theme];
  const root = new TransformNode(name, scene);
  const shell = paint(scene, `${name}-shell`, style?.plates ?? '#a9a69e', 0.25);
  const dark = paint(scene, `${name}-dark`, '#50535c', 0.3);
  const lamp = glow(scene, `${name}-lamp`, style?.lamp ?? '#ffcf8a');
  const attach = (mesh: Mesh, material: StandardMaterial): Mesh => {
    mesh.material = material;
    mesh.parent = root;
    return mesh;
  };

  attach(CreateTorus('ring', { diameter: 230, thickness: 24, tessellation: 48 }, scene), shell);
  attach(CreateTorus('ring-lights', { diameter: 253, thickness: 3, tessellation: 48 }, scene), lamp);
  attach(CreateCylinder('core', { height: 190, diameter: 46, tessellation: 16 }, scene), dark);
  attach(CreateCylinder('hub', { height: 54, diameter: 78, tessellation: 16 }, scene), shell);
  attach(CreateCylinder('hub-lights', { height: 5, diameter: 79.5, tessellation: 16 }, scene), lamp);
  attach(CreateCylinder('crown', { height: 26, diameterTop: 20, diameterBottom: 62, tessellation: 16 }, scene), shell).position.y = 96;
  attach(CreateSphere('beacon', { diameter: 7, segments: 8 }, scene), lamp).position.y = 126;
  attach(CreateCylinder('mast', { height: 40, diameter: 3, tessellation: 6 }, scene), dark).position.y = 112;
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2;
    const spoke = attach(CreateBox('spoke', { width: 84, height: 11, depth: 13 }, scene), dark);
    spoke.position.set(Math.cos(angle) * 72, 0, Math.sin(angle) * 72);
    spoke.rotation.y = -angle;
    const module = attach(CreateBox('module', { width: 26, height: 34, depth: 38 }, scene), shell);
    module.position.set(Math.cos(angle + 0.785) * 116, 0, Math.sin(angle + 0.785) * 116);
    module.rotation.y = -angle - 0.785;
  }
  return root;
};

/** A cargo canister, about 7 m long. */
export const buildCrate = (scene: Scene): Mesh => {
  const box = (width: number, height: number, depth: number, z = 0): Mesh => {
    const mesh = CreateBox('crate', { width, height, depth }, scene);
    mesh.position.z = z;
    return mesh;
  };
  const crate = Mesh.MergeMeshes([box(4, 4, 6), box(4.7, 4.7, 0.7, -2.3), box(4.7, 4.7, 0.7, 0), box(4.7, 4.7, 0.7, 2.3)], true)!;
  const material = paint(scene, 'crate', '#d9a45c', 0.2);
  material.emissiveColor = Color3.FromHexString('#4a3014');
  crate.material = material;
  return crate;
};

/** A ball with prongs, about 7 m across. */
export const buildMine = (scene: Scene, name: string, colour: string): Mesh => {
  const prong = (x: number, z: number): Mesh => {
    const mesh = CreateCylinder(name, { height: 7.4, diameter: 0.7, tessellation: 6 }, scene);
    mesh.rotation.set(x, 0, z);
    return mesh;
  };
  const mine = Mesh.MergeMeshes([
    CreateSphere(name, { diameter: 4.4, segments: 6 }, scene), prong(0, 0), prong(Math.PI / 2, 0), prong(0, Math.PI / 2),
  ], true)!;
  const material = paint(scene, name, '#5b5f69', 0.3);
  material.emissiveColor = Color3.FromHexString(colour);
  mine.material = material;
  return mine;
};

/** A piece of broken ship or station of about radius 1. Each variant is a different kind of wreckage. */
export const buildWreckage = (scene: Scene, name: string, variant: number): Mesh => {
  const box = (width: number, height: number, depth: number, at: Point, turn = 0): Mesh => {
    const mesh = CreateBox(name, { width, height, depth }, scene);
    mesh.position.set(...at);
    mesh.rotation.z = turn;
    return mesh;
  };
  const pieces = [
    // A torn hull plate with its ribs showing.
    () => [
      block(scene, name, [[-0.9, 0, -0.6], [0.75, 0.1, -0.8], [0.75, 0.18, -0.8], [-0.9, 0.08, -0.6]], [[-0.5, 0.05, 0.75], [0.35, 0.2, 0.5], [0.35, 0.28, 0.5], [-0.5, 0.13, 0.75]]),
      box(1.3, 0.1, 0.07, [-0.05, -0.02, -0.3], 0.06), box(1.0, 0.1, 0.07, [-0.05, 0.02, 0.15], 0.06),
    ],
    // A length of girder.
    () => [
      ...[[-0.14, -0.14], [0.14, -0.14], [0.14, 0.14], [-0.14, 0.14]].map(([y, z]) => box(1.9, 0.05, 0.05, [0, y!, z!])),
      ...[-0.8, -0.4, 0, 0.4, 0.8].map((x, i) => box(0.05, 0.42, 0.3, [x, 0, 0], i % 2 ? 0.7 : -0.7)),
    ],
    // A burst fuel tank.
    () => {
      const tank = CreateCylinder(name, { height: 1.2, diameterTop: 0.62, diameterBottom: 0.8, tessellation: 9, cap: Mesh.CAP_START }, scene);
      const pipe = CreateCylinder(name, { height: 0.9, diameter: 0.09, tessellation: 6 }, scene);
      pipe.position.set(0.42, 0.45, 0);
      pipe.rotation.z = 0.5;
      return [tank, pipe, box(0.9, 0.08, 0.95, [0, -0.35, 0])];
    },
    // The end of a wing.
    () => [
      block(scene, name, [[-0.8, -0.09, -0.5], [-0.8, 0.09, -0.5], [-0.8, 0.09, 0.55], [-0.8, -0.09, 0.55]], [[0.85, -0.03, -0.55], [0.85, 0.03, -0.55], [0.85, 0.03, -0.1], [0.85, -0.03, -0.1]]),
      box(0.5, 0.26, 0.6, [-0.65, 0, 0.05]),
    ],
  ][variant]!();
  // Only pieces that carry the same data can be merged, and the hull plates have no texture coordinates.
  for (const piece of pieces) if (piece.isVerticesDataPresent(VertexBuffer.UVKind)) piece.removeVerticesData(VertexBuffer.UVKind);
  const wreck = Mesh.MergeMeshes(pieces, true)!;
  wreck.convertToFlatShadedMesh();
  return wreck;
};

/** Lumpy rock of about radius 1, faceted so light catches its edges. */
export const buildRock = (scene: Scene, seed: number, detail = 3): Mesh => {
  const rock = CreateIcoSphere(`rock-${seed}`, { radius: 1, subdivisions: detail, flat: true, updatable: true }, scene);
  const noise = createNoise(seed);
  const positions = rock.getVerticesData(VertexBuffer.PositionKind)!;
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = [positions[i]!, positions[i + 1]!, positions[i + 2]!];
    const r = 0.55 + layered(noise, 3, x * 1.4 + 9, y * 1.4 + 9, z * 1.4 + 9) * 0.85;
    positions[i] = x * r * 1.1;
    positions[i + 1] = y * r * 0.85;
    positions[i + 2] = z * r;
  }
  rock.updateVerticesData(VertexBuffer.PositionKind, positions);
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, rock.getIndices()!, normals);
  rock.setVerticesData(VertexBuffer.NormalKind, normals);
  return rock;
};

/** A quarter of a dead warship: bow, two lengths of hull, or stern. Each is 1.8 long, about 1.2 wide, and points along +Z. */
export const buildTooth = (scene: Scene, name: string, variant: number): Mesh => {
  // Turned on a lathe, from the gum to the tip, and cut where one piece meets the next.
  const outline: [along: number, wide: number][][] = [
    [[-0.9, 0.62], [-0.55, 0.86], [-0.1, 0.96], [0.35, 0.95], [0.62, 0.9]],
    [[0.62, 0.9], [1, 0.84], [1.35, 0.75], [1.68, 0.65]],
    [[1.68, 0.65], [2, 0.54], [2.3, 0.42], [2.56, 0.32]],
    [[2.56, 0.32], [2.8, 0.23], [3.02, 0.14], [3.14, 0.06], [3.17, 0]],
  ];
  const { wide, at } = TOOTH[variant]!;
  const tooth = CreateLathe(name, { shape: [...outline[variant]!].reverse().map(([along, r]) => new Vector3(r / wide, (along - at) / wide, 0)), tessellation: 18, sideOrientation: Mesh.DOUBLESIDE }, scene);
  tooth.rotation.x = Math.PI / 2;
  // Broader than it is deep.
  tooth.scaling.set(1, 1, 0.8);
  tooth.bakeCurrentTransformIntoVertices();
  tooth.removeVerticesData(VertexBuffer.UVKind);
  return tooth;
};

export const buildHulk = (scene: Scene, name: string, variant: number): Mesh => {
  const box = (width: number, height: number, depth: number, at: Point): Mesh => {
    const mesh = CreateBox(name, { width, height, depth }, scene);
    mesh.position.set(...at);
    return mesh;
  };
  /** A length of hull with sloping sides. */
  const hull = (z1: number, w1: number, h1: number, z2: number, w2: number, h2: number): Mesh => block(scene, name,
    [[-w1, -h1 * 0.5, z1], [-w1 * 0.7, h1, z1], [w1 * 0.7, h1, z1], [w1, -h1 * 0.5, z1]], [[-w2, -h2 * 0.5, z2], [-w2 * 0.7, h2, z2], [w2 * 0.7, h2, z2], [w2, -h2 * 0.5, z2]]);
  const gun = (y: number, z: number): Mesh[] => [box(0.34, 0.16, 0.34, [0, y, z]), box(0.05, 0.05, 0.5, [0.09, y + 0.02, z + 0.36]), box(0.05, 0.05, 0.5, [-0.09, y + 0.02, z + 0.3])];
  const pieces = [
    () => [hull(-0.92, 0.6, 0.5, 0.9, 0.12, 0.2), box(0.1, 0.12, 1.5, [0, -0.3, 0.1]), ...gun(0.5, -0.45)],
    () => [hull(-0.92, 0.66, 0.52, 0.92, 0.6, 0.5), box(1.44, 0.1, 1.3, [0, 0.02, 0]), box(0.5, 0.14, 0.9, [0, 0.58, -0.3]), ...gun(0.6, 0.45), box(0.12, 0.3, 0.4, [0.62, -0.1, 0.2]), box(0.12, 0.3, 0.4, [-0.62, -0.1, 0.2])],
    () => [hull(-0.92, 0.62, 0.52, 0.92, 0.66, 0.52), box(0.5, 0.42, 0.8, [0, 0.66, 0.1]), box(0.7, 0.12, 0.3, [0, 0.9, 0.2]), box(0.04, 0.7, 0.04, [0.14, 1.15, 0]), box(0.04, 0.5, 0.04, [-0.12, 1.05, -0.1]), box(1.5, 0.12, 0.6, [0, -0.1, -0.4])],
    () => [hull(-0.7, 0.5, 0.44, 0.92, 0.62, 0.52), box(0.12, 0.62, 0.7, [0, 0.62, -0.35]), box(1.5, 0.08, 0.55, [0, 0.1, -0.4]),
      ...[-0.3, 0.3].flatMap((x) => [-0.02, 0.28].map((y) => {
        const bell = CreateCylinder(name, { height: 0.34, diameterTop: 0.2, diameterBottom: 0.3, tessellation: 8 }, scene);
        bell.rotation.x = Math.PI / 2;
        bell.position.set(x, y - 0.06, -0.85);
        return bell;
      }))],
  ][variant]!();
  for (const piece of pieces) if (piece.isVerticesDataPresent(VertexBuffer.UVKind)) piece.removeVerticesData(VertexBuffer.UVKind);
  const hulk = Mesh.MergeMeshes(pieces, true)!;
  hulk.convertToFlatShadedMesh();
  return hulk;
};
