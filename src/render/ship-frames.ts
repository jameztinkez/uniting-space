import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { FineryId, GearId, Loadout, ShipShape } from '../sim/parts';
import { type Point, glow, hull } from './models';

/** The ships in the showroom. Each is about as long as the standard one, nose towards +Z, and takes all of the same parts. */

export interface Nozzle {
  x: number;
  y: number;
  /** Middle of the engine pod. */
  z: number;
  length: number;
  radius: number;
}

/** A wing as chords from root to tip: [x, front z, back z, y, half thickness]. */
export type Chord = [number, number, number, number, number];

/** What a frame is given to build with. */
export interface Kit {
  scene: Scene;
  add(mesh: Mesh, material: StandardMaterial, x?: number, y?: number, z?: number): Mesh;
  coats: Record<'hull' | 'wings' | 'hold' | 'engine' | 'shield' | 'lasers', StandardMaterial>;
  steel: StandardMaterial;
  glass: StandardMaterial;
  parts: Loadout['parts'];
}

export interface Frame {
  engines: Nozzle[];
  /** Another in the middle, for the biggest engine. */
  spare: Nozzle;
  /** Where decorations for wings go. The wings themselves are part of the frame. */
  chords: Chord[];
  /** On both sides. */
  guns: Point[];
  /** Where a bigger hold hangs: how wide, how long, and where its middle is. */
  hold: { wide: number; long: number; y: number; z: number };
  /** Half its width in the middle, and how rings go round it there: wider or narrower than round the standard ship, and flatter. */
  waist: number;
  ring: { wide: number; high: number; y: number };
  /** Where a scarf goes: how wide and high it is there, and where. It lies flat round the ones with no neck. */
  neck: { wide: number; high: number; at: Point; flat?: boolean };
  /** Guns that move with the wings when they are swept back. */
  gunsOnWings?: boolean;
  /** The bump that makes the shield. */
  emitter: { at: Point; size: Point };
  build(kit: Kit): void;
}

const ROUND = 28;
/** A smooth skin through a series of rounded sections, from the nose back: [z, half width, height above, depth below, y]. */
export const curvy = (scene: Scene, name: string, keys: number[][], square = 0.8): Mesh => {
  const rows: number[][] = [];
  for (let i = 0; i < keys.length - 1; i++) for (let s = 0; s < 6 || (i === keys.length - 2 && s === 6); s++) {
    const [a, b, c, d] = [keys[Math.max(0, i - 1)]!, keys[i]!, keys[i + 1]!, keys[Math.min(keys.length - 1, i + 2)]!];
    const t = s / 6;
    rows.push(b.map((_, k) => 0.5 * (2 * b[k]! + (c[k]! - a[k]!) * t + (2 * a[k]! - 5 * b[k]! + 4 * c[k]! - d[k]!) * t * t + (3 * b[k]! - a[k]! - 3 * c[k]! + d[k]!) * t ** 3)));
  }
  // Below 1 it is flatter than a circle on top, and rounder at the shoulders.
  const bend = (n: number): number => Math.sign(n) * Math.abs(n) ** square;
  return skin(scene, name, rows.map(([z, wide, up, down, y]) => Array.from({ length: ROUND + 1 }, (_, i): Point => {
    const turn = (i / ROUND) * Math.PI * 2;
    return [bend(Math.cos(turn)) * Math.max(0.02, wide!), y! + bend(Math.sin(turn)) * Math.max(0.02, Math.sin(turn) > 0 ? up! : down!), z!];
  })), ROUND / 4);
};

/** Joins loops of points into a smooth surface. `top` is the point of a loop that faces up. */
const skin = (scene: Scene, name: string, loops: Point[][], top: number): Mesh => {
  const around = loops[0]!.length - 1;
  const positions = loops.flat(2);
  const indices: number[] = [];
  const normals: number[] = [];
  for (let r = 0; r < loops.length - 1; r++) for (let i = 0; i < around; i++) {
    const [a, b] = [r * (around + 1) + i, (r + 1) * (around + 1) + i];
    indices.push(a, a + 1, b, a + 1, b + 1, b);
  }
  VertexData.ComputeNormals(positions, indices, normals);
  // Turned inside out if the light would fall on the wrong side.
  const middle = Math.min(18, loops.length >> 1);
  if (normals[(middle * (around + 1) + top) * 3 + 1]! < 0) {
    indices.reverse();
    VertexData.ComputeNormals(positions, indices, normals);
  }
  const data = Object.assign(new VertexData(), { positions, indices, normals });
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  return mesh;
};

/** How round a wing is from front to back: thickest a third of the way along, thin behind. */
const AIRFOIL = [0, 0.03, 0.12, 0.3, 0.5, 0.72, 0.9, 1];
const thickness = (t: number): number => 4.2 * (Math.sqrt(t) - t) * (1 - t * 0.25);
/** A smooth wing through its chords, on one side. `from` and `to` pick a stretch of it, 0 at the root. */
const loft = (scene: Scene, chords: Chord[], side: number, from = 0, to = 1): Mesh => {
  const at = (t: number): number[] => {
    const u = t * (chords.length - 1);
    const i = Math.min(chords.length - 2, Math.floor(u));
    const f = u - i;
    const [a, b, c, d] = [chords[Math.max(0, i - 1)]!, chords[i]!, chords[i + 1]!, chords[Math.min(chords.length - 1, i + 2)]!];
    return b.map((_, k) => 0.5 * (2 * b[k]! + (c[k]! - a[k]!) * f + (2 * a[k]! - 5 * b[k]! + 4 * c[k]! - d[k]!) * f * f + (3 * b[k]! - a[k]! - 3 * c[k]! + d[k]!) * f ** 3));
  };
  const many = Math.max(3, Math.round((to - from) * (chords.length - 1) * 5));
  const around = [...AIRFOIL.map((t) => [t, 1] as const), ...[...AIRFOIL].reverse().slice(1).map((t) => [t, -1] as const)];
  const loops = Array.from({ length: many + 1 }, (_, n) => {
    const [x, front, back, y, thick] = at(from + ((to - from) * n) / many) as Chord;
    return around.map(([t, up]): Point => [side * x, y + up * Math.max(0.01, thick) * thickness(t), front + (back - front) * t]);
  });
  // Closed at the tip.
  const end = loops.at(-1)!;
  const middle = end.reduce((sum, p) => sum.map((n, i) => n + p[i]! / end.length) as Point, [0, 0, 0] as Point);
  loops.push(end.map(() => middle));
  return skin(scene, 'wing', loops, 3);
};

const ball = (scene: Scene, size: Point, segments = 14): Mesh => {
  const mesh = CreateSphere('ball', { segments, diameter: 1 }, scene);
  mesh.scaling.set(...size);
  return mesh;
};
const hoop = (scene: Scene, across: number, thick: number, sides = 32): Mesh => CreateTorus('hoop', { diameter: across, thickness: thick, tessellation: sides }, scene);
const pole = (scene: Scene, long: number, front: number, back: number, sides = 10): Mesh => {
  const mesh = CreateCylinder('pole', { height: long, diameterTop: front, diameterBottom: back, tessellation: sides }, scene);
  mesh.rotation.x = Math.PI / 2;
  return mesh;
};
/** The same wing with the bigger or the swept-back parts fitted. */
const FIT: Record<string, [reach: number, sweep: number]> = { 'wings-broad': [1.16, 0.1], 'wings-swept': [0.92, -0.34] };
export const fitted = (chords: Chord[], wings: string): Chord[] => {
  const root = chords[0]![0];
  const [reach, sweep] = FIT[wings] ?? [1, 0];
  return chords.map(([x, front, back, y, thick]) => [root + (x - root) * reach, front + (x - root) * sweep, back + (x - root) * sweep, y, thick]);
};
/** Where the guns are, once the wings they hang from have moved. */
export const gunsOf = ({ guns, chords, gunsOnWings }: Frame, wings: string): Point[] => {
  const root = chords[0]![0];
  const [reach, sweep] = (gunsOnWings && FIT[wings]) || [1, 0];
  return guns.map(([x, y, z]) => [root + (x - root) * reach, y, z + (x - root) * sweep]);
};
/** Both wings, with the ends in the colour of the guns. */
const wings = ({ scene, add, coats, parts }: Kit, chords: Chord[], split = 0.72, of = coats.wings, ends = coats.lasers): void => {
  const all = fitted(chords, parts.wings);
  for (const side of [1, -1]) {
    add(loft(scene, all, side, 0, split), of);
    add(loft(scene, all, side, split, 1), ends);
  }
};

const ROCKET_FIN: Chord[] = [[1.5, -0.6, -5.4, 0, 0.3], [3, -3.2, -7.4, -0.05, 0.22], [4.4, -5.6, -9.2, -0.1, 0.14], [5, -7.6, -10, -0.1, 0.05]];
const CROSS_WING: Chord[] = [[1.2, -1.8, -6, 0.45, 0.3], [3.6, -0.6, -4.4, 1.6, 0.22], [6.2, 1.4, -1.8, 2.9, 0.15], [8.2, 3.6, 1.4, 3.9, 0.05]];
const MANTA_WING: Chord[] = [[1.5, 5.4, -4.6, 0.05, 0.72], [4, 3.9, -3.9, 0.25, 0.5], [7.2, 0.6, -3.8, 0.75, 0.26], [10.4, -4.6, -6, 1.9, 0.04]];
const HAWK_WING: Chord[] = [[1.2, 2.8, -4, 0.45, 0.6], [4, 4.4, -2.4, 1.75, 0.4], [7.4, 3.6, -2, 1.35, 0.22], [10.4, -0.4, -3.4, -1.3, 0.04]];
const BUG_WING: Chord[] = [[2.6, 0.4, -3.4, -0.1, 0.14], [5.2, -0.6, -5, 0.3, 0.1], [7.4, -2.8, -6.6, 0.7, 0.07], [8.4, -5, -7.4, 0.9, 0.03]];

export const FRAMES: Partial<Record<ShipShape, Frame>> = {
  /** The sort that everybody draws first: round, pointed, and standing on its fins if it ever lands. */
  rocket: {
    engines: [{ x: 0, y: 0, z: -7, length: 2.4, radius: 1.15 }],
    spare: { x: 2.3, y: -0.9, z: -4.6, length: 5, radius: 0.55 },
    chords: ROCKET_FIN, guns: [[2.15, -0.7, 2]], waist: 2.2, ring: { wide: 1.02, high: 1.02, y: 0 },
    hold: { wide: 1.5, long: 6, y: -2, z: -0.6 }, neck: { wide: 3.5, high: 3.5, at: [0, 0, 6] }, emitter: { at: [0, 2.12, -2.2], size: [1, 0.7, 1.4] },
    build: (kit) => {
      const { scene, add, coats, glass, steel } = kit;
      add(curvy(scene, 'body', [[9.6, 0.5, 0.5, 0.5, 0], [7.6, 1.24, 1.24, 1.24, 0], [4, 1.95, 1.95, 1.95, 0], [0, 2.2, 2.2, 2.2, 0], [-3.6, 1.9, 1.9, 1.9, 0], [-6.4, 1.2, 1.2, 1.2, 0]], 1), coats.hull);
      add(curvy(scene, 'cone', [[11.2, 0.03, 0.03, 0.03, 0], [10.6, 0.22, 0.22, 0.22, 0], [9.4, 0.64, 0.64, 0.64, 0], [7.7, 1.27, 1.27, 1.27, 0]], 1), coats.wings);
      for (const [z, across] of [[7.6, 2.5], [-3.6, 3.82]] as const) add(hoop(scene, across, 0.24), coats.hold, 0, 0, z).rotation.x = Math.PI / 2;
      // Round windows, along the top where the pilot can see them.
      for (const [z, y, tilt] of [[5.6, 1.62, 0.2], [2.9, 2.06, 0.1], [0.3, 2.19, 0]] as const) {
        add(ball(scene, [1, 0.24, 1]), glass, 0, y, z).rotation.x = tilt;
        add(hoop(scene, 1.14, 0.2, 20), steel, 0, y, z).rotation.x = tilt;
      }
      wings(kit, ROCKET_FIN, 0.7);
      for (const up of [1, -1]) {
        const [near, far] = [add(loft(scene, ROCKET_FIN, 1, 0, 0.7), coats.wings), add(loft(scene, ROCKET_FIN, 1, 0.7, 1), coats.lasers)];
        for (const fin of [near, far]) fin.rotation.z = (up * Math.PI) / 2;
      }
    },
  },
  /** A plate with a lid on it, and lights all the way round. */
  saucer: {
    engines: [{ x: 2.5, y: 0, z: -6.5, length: 2.4, radius: 0.72 }],
    spare: { x: 0, y: 0, z: -6.9, length: 2.6, radius: 0.9 },
    chords: [[1.8, 3.4, -3.4, 1.35, 0.1], [4.6, 3, -3, 0.95, 0.1], [7.6, 1, -1.4, 0.1, 0.1]], guns: [[3, -0.3, 6]],
    waist: 7.4, ring: { wide: 1.95, high: 0.62, y: 0.4 },
    hold: { wide: 2.8, long: 7, y: -1.35, z: 0 }, neck: { wide: 5, high: 5, at: [0, 1.95, 0], flat: true }, emitter: { at: [0, 3.25, 0], size: [0.9, 0.6, 0.9] },
    build: ({ scene, add, coats, glass, parts }) => {
      add(ball(scene, [15.4, 2.5, 15.4], 24), coats.hull);
      add(ball(scene, [9.4, 2.7, 9.4], 20), coats.wings, 0, 0.5);
      add(ball(scene, [4.9, 3.6, 4.9], 16), glass, 0, 1.4);
      add(hoop(scene, 15.2, 0.7, 48), coats.lasers);
      add(hoop(scene, 4.9, 0.3, 32), coats.hold, 0, 1.6);
      add(ball(scene, [6, 1.6, 6], 16), coats.shield, 0, -0.85);
      const lamp = glow(scene, 'ship-rim-lamp', '#ffe6a0');
      for (let i = 0; i < 18; i++) {
        const turn = (i / 18) * Math.PI * 2;
        add(ball(scene, [0.55, 0.34, 0.55], 6), lamp, Math.sin(turn) * 6.1, 0.76, Math.cos(turn) * 6.1);
      }
      if (parts.wings === 'wings-broad') add(hoop(scene, 17.6, 0.34, 48), coats.wings);
      if (parts.wings === 'wings-swept') for (const side of [1, -1]) {
        const fin = add(loft(scene, [[0, 2, -1.6, 0, 0.18], [1.4, 0.4, -2, 0, 0.12], [2.6, -1.4, -2.6, 0, 0.04]], 1), coats.wings, side * 4.6, 0.6, -4.2);
        fin.rotation.z = Math.PI / 2 - side * 0.35;
      }
    },
  },
  /** Four wings, crossed and leaning forwards, so that something is always pointing at you. */
  crosswind: {
    engines: [{ x: 1.75, y: 1, z: -5.4, length: 3.6, radius: 0.62 }, { x: 1.75, y: -0.9, z: -5.4, length: 3.6, radius: 0.62 }],
    spare: { x: 0, y: 0.05, z: -7, length: 1.8, radius: 0.85 },
    chords: CROSS_WING, guns: [[5.2, 2.2, 0.9], [5.2, -2.2, 0.9]], waist: 1.45, ring: { wide: 0.8, high: 0.66, y: 0.05 },
    hold: { wide: 1.1, long: 5, y: -1.15, z: -1.4 }, neck: { wide: 2.1, high: 1.5, at: [0, 0, 5] }, gunsOnWings: true, emitter: { at: [0, 1.5, -3.2], size: [1, 0.7, 1.6] },
    build: (kit) => {
      const { scene, add, coats, glass } = kit;
      add(hull(scene, 'body', [[11, 0.18, 0.12, -0.15], [7, 0.62, 0.4, -0.05], [3.4, 1.05, 0.75, 0.05], [0.8, 1.4, 1.05, 0.1], [-5, 1.4, 1.05, 0.1], [-6.8, 0.9, 0.75, 0.1]]), coats.hull);
      add(hull(scene, 'spine', [[0.2, 0.3, 0.2, 1], [-1, 0.62, 0.4, 1.15], [-5.6, 0.5, 0.34, 1.05], [-6.6, 0.3, 0.2, 0.9]]), coats.hold);
      add(ball(scene, [1.35, 1.2, 3.6]), glass, 0, 0.72, 2.6);
      for (const side of [1, -1]) add(hull(scene, 'cheek', [[6, 0.1, 0.08, 0], [3, 0.3, 0.3, 0], [0.4, 0.34, 0.4, 0]]), coats.hold, side * 1.05, -0.2);
      wings(kit, CROSS_WING, 0.74);
      wings(kit, CROSS_WING.map(([x, front, back, y, thick]) => [x, front, back, -y, thick]), 0.74);
    },
  },
  /** All wing, very flat, and in no hurry at all. */
  manta: {
    engines: [{ x: 1.35, y: 0.05, z: -4.8, length: 2.6, radius: 0.66 }],
    spare: { x: 2.9, y: 0.15, z: -4, length: 2.4, radius: 0.5 },
    chords: MANTA_WING, guns: [[3.3, -0.1, 4.4]], waist: 2.4, ring: { wide: 1.12, high: 0.44, y: 0.15 },
    hold: { wide: 1.7, long: 6.4, y: -0.5, z: 0 }, neck: { wide: 4.7, high: 1.5, at: [0, 0.15, 1.6] }, gunsOnWings: true, emitter: { at: [0, 1.02, -1.4], size: [1.7, 0.5, 2.4] },
    build: (kit) => {
      const { scene, add, coats, glass } = kit;
      add(curvy(scene, 'body', [[6.6, 1.5, 0.16, 0.14, 0], [5.6, 2.05, 0.5, 0.36, 0], [2.4, 2.3, 0.92, 0.56, 0.06], [-1.6, 1.95, 0.94, 0.52, 0.1], [-4.8, 1.1, 0.6, 0.36, 0.12], [-6.8, 0.34, 0.24, 0.2, 0.14]]), coats.hull);
      for (const side of [1, -1]) {
        // The two horns in front, which are how you know which end is which.
        const horn = add(loft(scene, [[0, 0.9, -0.9, 0, 0.26], [1.5, 0.6, -0.6, -0.1, 0.2], [3, 0.1, -0.3, -0.3, 0.06]], 1), coats.wings, side * 1.6, 0, 5.8);
        horn.rotation.y = -Math.PI / 2 + side * 0.22;
        add(ball(scene, [0.75, 0.42, 1.5]), glass, side * 1.5, 0.42, 4.6).rotation.y = side * 0.35;
      }
      add(ball(scene, [1.5, 0.7, 2.7]), glass, 0, 0.68, 2.9);
      add(hull(scene, 'spine', [[0.6, 0.12, 0.08, 1], [-2, 0.3, 0.16, 1], [-6, 0.12, 0.1, 0.42]]), coats.hold);
      add(pole(scene, 6.4, 0.34, 0.08), coats.hull, 0, 0.14, -9.8);
      add(ball(scene, [0.34, 0.34, 0.9], 8), coats.lasers, 0, 0.14, -13).name = 'tip';
      wings(kit, MANTA_WING, 0.78);
    },
  },
  /** A bird on its way down, and you are what it has seen. */
  hawk: {
    engines: [{ x: 0.95, y: -0.35, z: -4.9, length: 3, radius: 0.68 }],
    spare: { x: 0, y: 0.75, z: -4.6, length: 2.8, radius: 0.55 },
    chords: HAWK_WING, guns: [[4.6, 1.1, 3.4]], waist: 1.8, ring: { wide: 0.9, high: 0.62, y: 0.15 },
    hold: { wide: 1.2, long: 4.8, y: -0.95, z: -1 }, neck: { wide: 1.5, high: 1.25, at: [0, 0.3, 5] }, gunsOnWings: true, emitter: { at: [0, 1.38, -1], size: [1.2, 0.7, 1.8] },
    build: (kit) => {
      const { scene, add, coats, glass } = kit;
      add(curvy(scene, 'body', [[8.7, 0.4, 0.34, 0.3, 0.35], [7.9, 0.78, 0.68, 0.55, 0.42], [6.7, 0.86, 0.74, 0.6, 0.4], [5, 0.66, 0.54, 0.5, 0.26], [2.6, 1.15, 0.9, 0.78, 0.15], [-1, 1.8, 1.25, 1, 0.1], [-4, 1.4, 0.95, 0.75, 0.1], [-6.4, 0.7, 0.42, 0.34, 0.16]], 0.9), coats.hull);
      add(curvy(scene, 'beak', [[10.3, 0.05, 0.05, 0.05, -0.28], [9.9, 0.2, 0.2, 0.16, 0], [9.2, 0.36, 0.36, 0.26, 0.24], [8.4, 0.46, 0.4, 0.34, 0.36]], 1), coats.shield);
      add(ball(scene, [1.05, 0.72, 1.9]), glass, 0, 0.92, 6.5);
      const eye = glow(scene, 'ship-eye', '#ffcf4a');
      for (const side of [1, -1]) {
        add(ball(scene, [0.22, 0.3, 0.42], 8), eye, side * 0.68, 0.62, 7.9);
        // A brow, because birds like this always look cross.
        const brow = add(ball(scene, [0.3, 0.16, 1.1], 8), coats.wings, side * 0.66, 0.86, 7.9);
        brow.rotation.set(0.24, side * 0.2, 0);
        for (let i = 0; i < 6; i++) {
          const [x, y, z, long] = [3.2 + i * 1.12, 1.45 - Math.max(0, i - 2) ** 2 * 0.13, -2.1 - Math.max(0, i - 3) * 0.1, 3.4 - i * 0.24];
          const feather = add(loft(scene, [[0, 0.42, -0.42, 0, 0.1], [long * 0.6, 0.4, -0.4, 0, 0.07], [long, 0.1, -0.12, 0, 0.02]], 1), i % 2 ? coats.wings : coats.lasers, side * x, y, z);
          feather.rotation.y = Math.PI / 2 - side * (0.08 + i * 0.05);
        }
      }
      for (let i = -2; i <= 2; i++) {
        const feather = add(loft(scene, [[0, 0.3, -0.3, 0, 0.12], [2.8, 0.7, -0.7, 0, 0.09], [4.8, 0.36, -0.36, 0, 0.03]], 1), i % 2 ? coats.lasers : coats.wings, 0, 0.2 - Math.abs(i) * 0.05, -5.2);
        feather.rotation.y = Math.PI / 2 + i * 0.24;
      }
      wings(kit, HAWK_WING, 0.7);
    },
  },
  /** Round, shiny and very pleased with itself. */
  ladybird: {
    engines: [{ x: 1.15, y: -0.55, z: -5.4, length: 2, radius: 0.66 }],
    spare: { x: 0, y: 0.25, z: -5.8, length: 1.8, radius: 0.6 },
    chords: BUG_WING, guns: [[2.1, -0.8, 4.6]], waist: 3.6, ring: { wide: 1.62, high: 1.06, y: 0.35 },
    hold: { wide: 2, long: 6.4, y: -1.5, z: -0.6 }, neck: { wide: 4.4, high: 2.9, at: [0, 0, 3.9] }, emitter: { at: [0, 2.4, -1.4], size: [0.9, 0.5, 1.2] },
    build: (kit) => {
      const { scene, add, coats, glass } = kit;
      add(ball(scene, [7, 3.4, 11], 18), coats.wings, 0, -0.25, -0.6);
      const [half, at]: [Point, Point] = [[2.35, 2.05, 5.2], [1.35, 0.35, -1]];
      for (const side of [1, -1]) {
        add(ball(scene, half.map((n) => n * 2) as Point, 20), coats.hull, side * at[0], at[1], at[2]);
        for (const [dx, dz, big] of [[0.35, 3, 1.1], [1.15, 0.9, 1.4], [0.1, -0.9, 1.3], [1.25, -2.4, 1.1], [0.2, -3.7, 0.9]] as const) {
          // Flat against the shell, whichever way it curves there.
          const up = Math.sqrt(Math.max(0, 1 - (dx / half[0]) ** 2 - (dz / half[2]) ** 2)) * half[1];
          const out = new Vector3(dx / half[0] ** 2, up / half[1] ** 2, dz / half[2] ** 2).normalize();
          const spot = add(ball(scene, [big, 0.2, big], 10), coats.wings, side * (at[0] + dx), at[1] + up, at[2] + dz);
          spot.rotation.set(Math.asin(out.z), 0, -side * Math.atan2(out.x, out.y));
        }
        const eye = add(ball(scene, [0.95, 0.95, 0.7]), coats.lasers, side * 1.15, 0.62, 5.7);
        eye.rotation.y = side * 0.4;
        add(ball(scene, [0.42, 0.46, 0.4], 8), glass, side * 1.2, 0.64, 6.02);
        const feeler = add(CreateCylinder('feeler', { height: 2, diameter: 0.12, tessellation: 6 }, scene), coats.wings, side * 0.95, 1.75, 6.2);
        feeler.rotation.set(0.6, 0, -side * 0.42);
        add(ball(scene, [0.42, 0.42, 0.42], 8), coats.lasers, side * 1.36, 2.56, 6.75).name = 'tip';
        for (const z of [2.6, 0, -2.6]) add(ball(scene, [1.5, 0.45, 0.7], 8), coats.wings, side * 3.5, -1, z).rotation.z = -side * 0.5;
      }
      add(ball(scene, [4, 2.7, 3.2], 16), coats.wings, 0, 0, 4.9);
      add(ball(scene, [2.3, 1, 1.5]), glass, 0, 0.75, 5.5);
      wings(kit, BUG_WING, 0.6, coats.lasers);
    },
  },
};

/** The shape of a finished body, so that things can be put on it. */
export interface Skin {
  top(x: number, z: number): number | null;
  under(x: number, z: number): number | null;
  nose: number;
  tail: number;
}

/** How high a face is at a spot, if it is there at all. */
const heightOn = (f: number[], x: number, z: number): number[] => {
  const [ax, ay, az, bx, by, bz, cx, cy, cz] = f as [number, number, number, number, number, number, number, number, number];
  const area = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(area) < 1e-9) return [];
  const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / area;
  const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / area;
  return u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6 ? [] : [u * ay + v * by + (1 - u - v) * cy];
};

/** Works out where the surface of some meshes is. Their parent must not have moved yet. */
export const skinOf = (meshes: Mesh[]): Skin => {
  const faces: number[][] = [];
  let [nose, tail] = [-Infinity, Infinity];
  for (const mesh of meshes) {
    const [points, indices] = [mesh.getVerticesData(VertexBuffer.PositionKind)!, mesh.getIndices()!];
    const at = mesh.computeWorldMatrix(true);
    const moved = Array.from({ length: points.length / 3 }, (_, i) => Vector3.TransformCoordinates(Vector3.FromArray(points, i * 3), at));
    for (let i = 0; i < indices.length; i += 3) faces.push([0, 1, 2].flatMap((k) => moved[indices[i + k]!]!.asArray()));
    // Tails, feelers and the like are not the ends of a ship.
    if (/^(body|cone|beak|ball)/.test(mesh.name)) for (const p of moved) [nose, tail] = [Math.max(nose, p.z), Math.min(tail, p.z)];
  }
  // Asked about the same few spots over and over, and most faces are nowhere near any of them.
  const reach = faces.map((f) => [Math.min(f[0]!, f[3]!, f[6]!), Math.max(f[0]!, f[3]!, f[6]!), Math.min(f[2]!, f[5]!, f[8]!), Math.max(f[2]!, f[5]!, f[8]!)] as const);
  const asked = new Map<string, number[]>();
  const heights = (x: number, z: number): number[] => {
    const spot = `${x} ${z}`;
    const known = asked.get(spot);
    if (known) return known;
    const found = faces.flatMap((f, i) => (x < reach[i]![0] - 1e-6 || x > reach[i]![1] + 1e-6 || z < reach[i]![2] - 1e-6 || z > reach[i]![3] + 1e-6 ? [] : heightOn(f, x, z)));
    asked.set(spot, found);
    return found;
  };
  const pick = (all: number[], most: (...n: number[]) => number): number | null => (all.length === 0 ? null : most(...all));
  return { top: (x, z) => pick(heights(x, z), Math.max), under: (x, z) => pick(heights(x, z), Math.min), nose, tail };
};

/** Where each extra sits on the standard ship, which is what they were all made for. Others stand on top. */
const ENDS: Partial<Record<FineryId | GearId, 'nose' | 'tail' | 'under' | 'still'>> = {
  figurehead: 'nose', propeller: 'nose', 'milk-tooth': 'nose', tail: 'tail', balloon: 'tail', doormat: 'under', bell: 'under',
  'half-and-half-scarf': 'still', constellation: 'still', pennants: 'still', icicles: 'still', runes: 'still', 'lion-cub': 'still', cloak: 'still', 'rubber-ring': 'still', lamps: 'still', stripe: 'still', garland: 'still', claws: 'still',
};
/** Along the ship where each one stands. */
const STANDS: Partial<Record<FineryId | GearId, number>> = {
  turret: -1.8, flags: -3, crest: -1.6, 'peacock-feather': -0.6, antlers: 1.2, bugle: 0.6, plaster: -2.4, 'windup-key': -4.4, 'jar-of-daylight': -1.6, 'stopped-clock': -1.6, 'wing-mirrors': 1.4, halo: 0.6,
};
/** The top of the standard ship along its middle, and what hangs below it. */
const STANDARD: [number, number][] = [[7, 0.3], [3.1, 1.34], [1.4, 1.35], [-1.5, 1.65], [-6.6, 1.2]];
const standardTop = (z: number): number => {
  const i = Math.max(1, STANDARD.findIndex(([at]) => at <= z));
  const [[z1, y1], [z2, y2]] = [STANDARD[i - 1]!, STANDARD[i]!];
  return y1 + ((y2 - y1) * (z1 - z)) / (z1 - z2);
};

/** How far an extra made for the standard ship has to move to sit on this one: outwards, up and forwards. */
export const moveFor = (id: FineryId | GearId, frame: Frame, skin: Skin): Point => {
  const where = ENDS[id];
  if (where === 'still') return [0, 0, 0];
  if (where === 'nose') {
    const z = skin.nose - 0.35;
    return [0, ((skin.top(0, z) ?? 0) + (skin.under(0, z) ?? 0)) / 2 + (id === 'propeller' ? -0.1 : 0.35), skin.nose - 10];
  }
  if (where === 'tail') return [0, (skin.top(0, skin.tail + 0.4) ?? 0) - 0.6, skin.tail + 7];
  if (where === 'under') return [0, (skin.under(0, id === 'bell' ? 2.4 : 3.6) ?? -1) + (id === 'bell' ? 1.95 : 1.52), 0];
  const z = STANDS[id] ?? 0;
  const out = id === 'wing-mirrors' ? frame.waist - 1.75 : 0;
  const base = id === 'bugle' ? (skin.top(2.1, z) ?? skin.top(1, z) ?? 0) - 0.75 : id === 'wing-mirrors' ? (skin.top(frame.waist * 0.72, z) ?? 0) - 1.2 : (skin.top(0, z) ?? 0) - standardTop(z);
  return [out, base, 0];
};
