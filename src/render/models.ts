import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Scene } from '@babylonjs/core/scene';
import { createNoise, layered } from './noise';

type Point = [number, number, number];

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
const hull = (scene: Scene, name: string, sections: [number, number, number, number][]): Mesh => {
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
const block = (scene: Scene, name: string, near: Point[], far: Point[]): Mesh =>
  solid(scene, name, [...near, ...far], [
    [0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7],
  ]);

const mirrored = (points: Point[]): Point[] => points.map(([x, y, z]) => [-x, y, z]);

export interface ShipModel {
  root: TransformNode;
  /** 0 is idle, 1 is full throttle; the thruster and warp go beyond 1. */
  setThrust(level: number, flicker: number): void;
}

export const buildShip = (scene: Scene): ShipModel => {
  const root = new TransformNode('ship', scene);
  const bone = paint(scene, 'ship-bone', '#b9b3a6', 0.08);
  const amber = paint(scene, 'ship-amber', '#d9812e', 0.3);
  const steel = paint(scene, 'ship-steel', '#4a4d55', 0.4);
  const glass = paint(scene, 'ship-glass', '#10202c', 0.9);
  const flame = glow(scene, 'ship-flame', '#ffa658');
  flame.alphaMode = Constants.ALPHA_ADD;
  flame.alpha = 0.55;
  for (const m of [bone, amber, steel, flame]) m.backFaceCulling = false;

  const attach = (mesh: Mesh, material: StandardMaterial): Mesh => {
    mesh.material = material;
    mesh.parent = root;
    return mesh;
  };

  attach(hull(scene, 'body', [
    [10, 0.25, 0.15, -0.35], [6.5, 1.0, 0.55, -0.2], [2, 1.75, 1.0, 0], [-4, 1.9, 1.15, 0], [-7, 1.2, 0.8, 0.05],
  ]), bone);
  attach(hull(scene, 'spine', [[1.4, 0.35, 0.25, 1.0], [-1.5, 0.6, 0.45, 1.2], [-6.6, 0.4, 0.3, 0.9]]), amber);
  const canopy = attach(CreateSphere('canopy', { segments: 12, diameter: 1 }, scene), glass);
  canopy.scaling.set(1.5, 1.25, 4.2);
  canopy.position.set(0, 0.72, 3.1);

  const flames: Mesh[] = [];
  for (const side of [1, -1]) {
    const flip = (p: Point[]): Point[] => (side === 1 ? p : mirrored(p));
    const wing = (x: number, front: number, back: number, y: number, thick: number): Point[] =>
      flip([[x, y + thick, front], [x, y + thick, back], [x, y - thick, back], [x, y - thick, front]]);
    attach(block(scene, 'wing', wing(1.4, 2.2, -5, -0.1, 0.28), wing(6.6, -2.8, -6, -0.75, 0.1)), bone);
    attach(block(scene, 'wing-tip', wing(6.6, -2.8, -6, -0.75, 0.13), wing(8.2, -4.4, -6.8, -0.95, 0.06)), amber);
    attach(block(
      scene, 'fin',
      flip([[1.5, 0.6, -3.4], [1.8, 0.6, -3.4], [1.8, 0.6, -6.8], [1.5, 0.6, -6.8]]),
      flip([[2.6, 2.9, -6.0], [2.7, 2.9, -6.0], [2.7, 2.9, -7.8], [2.6, 2.9, -7.8]]),
    ), bone);

    const pod = attach(CreateCylinder('engine', { height: 5.4, diameterTop: 1.3, diameterBottom: 1.75, tessellation: 12 }, scene), steel);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(side * 2.5, -0.15, -5);
    const throat = attach(CreateCylinder('throat', { height: 0.1, diameter: 1.35, tessellation: 16 }, scene), glow(scene, 'throat-glow', '#ffd9a8'));
    throat.rotation.x = Math.PI / 2;
    throat.position.set(side * 2.5, -0.15, -7.72);
    // The base sits on the origin so scaling lengthens the flame backwards only.
    const plume = CreateCylinder('plume', { height: 1, diameterTop: 0, diameterBottom: 1.2, tessellation: 12 }, scene);
    plume.rotation.x = -Math.PI / 2;
    plume.position.z = -0.5;
    plume.bakeCurrentTransformIntoVertices();
    attach(plume, flame).position.set(side * 2.5, -0.15, -7.7);
    flames.push(plume);
  }

  return {
    root,
    setThrust(level, flicker) {
      const length = 0.6 + level * 5.5 * (1 + flicker * 0.12);
      for (const f of flames) f.scaling.set(1 + level * 0.12, 1 + level * 0.12, length);
    },
  };
};

export interface RaiderPaint {
  hull: StandardMaterial;
  trim: StandardMaterial;
  flame: StandardMaterial;
}

export const raiderPaint = (scene: Scene): RaiderPaint => {
  const hullPaint = paint(scene, 'raider-hull', '#5b4f55', 0.2);
  // A little of its own light, so raiders stay readable on the dark side of a planet.
  hullPaint.emissiveColor = new Color3(0.05, 0.03, 0.035);
  const trim = glow(scene, 'raider-trim', '#e0402c');
  const flame = glow(scene, 'raider-flame', '#ff5a3c');
  flame.alphaMode = Constants.ALPHA_ADD;
  flame.alpha = 0.6;
  for (const m of [hullPaint, trim, flame]) m.backFaceCulling = false;
  return { hull: hullPaint, trim, flame };
};

/** Forward-swept and narrow, so it never looks like the player's ship at a glance. */
export const buildRaider = (scene: Scene, name: string, colours: RaiderPaint): ShipModel => {
  const root = new TransformNode(name, scene);
  const attach = (mesh: Mesh, material: StandardMaterial): Mesh => {
    mesh.material = material;
    mesh.parent = root;
    return mesh;
  };
  attach(hull(scene, 'raider-body', [
    [8, 0.2, 0.2, 0], [3, 0.9, 0.9, 0.1], [-3, 1.3, 1.1, 0.2], [-6.5, 0.8, 0.8, 0.1],
  ]), colours.hull);
  attach(hull(scene, 'raider-eye', [[4.6, 0.2, 0.12, 0.95], [1.6, 0.45, 0.2, 1.15]]), colours.trim);
  for (const side of [1, -1]) {
    const flip = (p: Point[]): Point[] => (side === 1 ? p : mirrored(p));
    const slab = (x: number, front: number, back: number, y: number, thick: number): Point[] =>
      flip([[x, y + thick, front], [x, y + thick, back], [x, y - thick, back], [x, y - thick, front]]);
    attach(block(scene, 'raider-wing', slab(1, -1, -5.5, 0.1, 0.3), slab(5.6, 3.6, 0.4, 1.3, 0.12)), colours.hull);
    attach(block(scene, 'raider-blade', slab(5.6, 6.6, 0.2, 1.3, 0.14), slab(5.9, 6.4, 0.4, 1.35, 0.05)), colours.trim);
    attach(block(scene, 'raider-keel', slab(0.8, -2.5, -6, -0.6, 0.2), slab(2.8, -5, -7.5, -2.6, 0.08)), colours.hull);
  }
  const plume = CreateCylinder('raider-plume', { height: 1, diameterTop: 0, diameterBottom: 1.5, tessellation: 12 }, scene);
  plume.rotation.x = -Math.PI / 2;
  plume.position.z = -0.5;
  plume.bakeCurrentTransformIntoVertices();
  attach(plume, colours.flame).position.set(0, 0.1, -6.4);
  return {
    root,
    setThrust: (level, flicker) => plume.scaling.set(1, 1, 1 + level * 6 * (1 + flicker * 0.12)),
  };
};

export const buildStation = (scene: Scene, name: string): TransformNode => {
  const root = new TransformNode(name, scene);
  const shell = paint(scene, `${name}-shell`, '#a9a69e', 0.25);
  const dark = paint(scene, `${name}-dark`, '#50535c', 0.3);
  const lamp = glow(scene, `${name}-lamp`, '#ffcf8a');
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
export const buildRock = (scene: Scene, seed: number): Mesh => {
  const rock = CreateIcoSphere(`rock-${seed}`, { radius: 1, subdivisions: 3, flat: true, updatable: true }, scene);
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
