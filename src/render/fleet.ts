import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Theme } from '../sim/themes';
import { type Point, type RaiderPaint, type ShipModel, block, hull } from './models';

type Section = [z: number, wide: number, high: number, y: number];

/** Puts a ship together, nose towards +Z and about 16 m long. Each of its colours costs one draw. */
class Shipwright {
  private readonly parts = new Map<StandardMaterial, Mesh[]>();
  readonly plumes: Mesh[] = [];

  constructor(private readonly scene: Scene, private readonly root: TransformNode, readonly paint: RaiderPaint) {}

  private add(of: StandardMaterial, mesh: Mesh): Mesh {
    this.parts.set(of, [...(this.parts.get(of) ?? []), mesh]);
    return mesh;
  }

  body(sections: Section[], of = this.paint.hull): void {
    this.add(of, hull(this.scene, 'body', sections));
  }

  /** A flat blade from `near` to `far`, each given as [x, y, front, back, thickness], on both sides of the ship. */
  blades(near: Chord, far: Chord, of = this.paint.hull): void {
    for (const side of [1, -1]) this.add(of, block(this.scene, 'blade', edge(near, side), edge(far, side)));
  }

  /** A blade standing up along the middle of the ship. */
  fin(low: [y: number, front: number, back: number, thick: number], high: [y: number, front: number, back: number, thick: number], of = this.paint.hull): void {
    const end = ([y, front, back, t]: typeof low): Point[] => [[t, y, front], [t, y, back], [-t, y, back], [-t, y, front]];
    this.add(of, block(this.scene, 'fin', end(low), end(high)));
  }

  ball(at: Point, size: Point, of = this.paint.hull): void {
    const mesh = CreateSphere('ball', { diameter: 1, segments: 8 }, this.scene);
    mesh.scaling.set(...size);
    mesh.position.set(...at);
    this.add(of, mesh);
  }

  /** A pod lying along the ship. */
  pod(at: Point, long: number, front: number, back: number, of = this.paint.hull, sides = 10): void {
    const mesh = CreateCylinder('pod', { height: long, diameterTop: front, diameterBottom: back, tessellation: sides }, this.scene);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(...at);
    this.add(of, mesh);
  }

  /** A pole from one point to another. */
  pole(from: Point, to: Point, thick: number, of = this.paint.hull, sides = 6, tip = thick): void {
    const [dx, dy, dz] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const long = Math.hypot(dx, dy, dz);
    const mesh = CreateCylinder('pole', { height: long, diameterBottom: thick, diameterTop: tip, tessellation: sides }, this.scene);
    mesh.rotation.set(Math.atan2(dz, dy), 0, -Math.asin(dx / long));
    mesh.position.set((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2);
    this.add(of, mesh);
  }

  hoop(at: Point, across: number, thick: number, of = this.paint.trim, upright = false): void {
    const mesh = CreateTorus('hoop', { diameter: across, thickness: thick, tessellation: 20 }, this.scene);
    if (upright) mesh.rotation.x = Math.PI / 2;
    mesh.position.set(...at);
    this.add(of, mesh);
  }

  engine(at: Point, width: number): void {
    const plume = CreateCylinder('plume', { height: 1, diameterTop: 0, diameterBottom: width, tessellation: 10 }, this.scene);
    plume.rotation.x = -Math.PI / 2;
    plume.position.z = -0.5;
    plume.bakeCurrentTransformIntoVertices();
    plume.material = this.paint.flame;
    plume.parent = this.root;
    plume.position.set(...at);
    this.plumes.push(plume);
  }

  finish(): void {
    for (const [material, meshes] of this.parts) {
      // Only pieces that carry the same data can be merged, and flat pieces have no texture coordinates.
      for (const m of meshes) if (m.isVerticesDataPresent(VertexBuffer.UVKind)) m.removeVerticesData(VertexBuffer.UVKind);
      const merged = Mesh.MergeMeshes(meshes, true, true)!;
      merged.material = material;
      merged.parent = this.root;
    }
  }
}

type Chord = [x: number, y: number, front: number, back: number, thick: number];
const edge = ([x, y, front, back, t]: Chord, side: number): Point[] => [[side * x, y + t, front], [side * x, y + t, back], [side * x, y - t, back], [side * x, y - t, front]];

/** The ships that outlaws fly. No two gangs agree about what looks frightening. */
export const OUTLAW_SHIPS = ['plain', 'crab', 'hammerhead', 'moth', 'scrapper'] as const;
type OutlawShip = (typeof OUTLAW_SHIPS)[number];

const SHAPES: Record<Theme | OutlawShip, (w: Shipwright) => void> = {
  /** Low and wide, with two claws held out in front. */
  crab: (w) => {
    w.ball([0, 0, -1.4], [7.4, 2.6, 6.2]);
    w.ball([0, 0.7, -1.6], [5, 2.2, 4.4], w.paint.patch);
    for (const s of [1, -1]) {
      w.pole([s * 2.8, 0, 0.4], [s * 4.9, 0.2, 3], 1.1);
      w.blades([4.3, 0.2, 6.6, 2.4, 0.5], [5.8, 0.2, 7.8, 2.6, 0.24]);
      w.blades([3.3, 0.2, 6.8, 3.6, 0.26], [4.5, 0.2, 5.4, 2.4, 0.34], w.paint.trim);
      for (const [z, back] of [[-1, -2.2], [-2.4, -4.4], [-3.6, -6.4]] as const) w.pole([s * 3, -0.3, z], [s * 5.6, -1.3, back], 0.5, w.paint.hull, 6, 0.16);
      w.ball([s * 0.9, 1.3, 1], [0.8, 0.9, 0.9], w.paint.trim);
      w.engine([s * 1.3, 0, -4.3], 1.2);
    }
  },
  /** A long body behind a very wide head. */
  hammerhead: (w) => {
    w.body([[6.6, 0.8, 0.5, 0], [3, 1, 0.9, 0], [-3, 1.25, 1.15, 0.1], [-7, 0.5, 0.6, 0.1]]);
    w.blades([0, 0, 8, 5.4, 0.5], [4.4, 0, 7.2, 5.4, 0.3]);
    w.blades([4.4, 0, 7.4, 5.2, 0.42], [5.2, 0, 7, 5.6, 0.3], w.paint.trim);
    w.fin([0.9, 0.8, -2.8, 0.2], [3.6, -2.2, -3.8, 0.05]);
    w.blades([1, -0.3, 0.6, -2.4, 0.24], [4.6, -1.3, -2.8, -4.2, 0.06]);
    w.fin([0.4, -5.4, -7.4, 0.16], [2.6, -7.6, -8.8, 0.04], w.paint.trim);
    w.body([[4.4, 0.3, 0.14, 0.8], [2, 0.5, 0.24, 1]], w.paint.trim);
    w.engine([0, 0.1, -7], 1.3);
  },
  /** Four broad wings and a furry sort of middle. It only comes out for lamps. */
  moth: (w) => {
    w.ball([0, 0, 1.4], [2.3, 2, 3.6]);
    w.pod([0, 0, -2.6], 6, 1.9, 0.7, w.paint.patch);
    w.ball([0, 0.2, 3.5], [1.6, 1.5, 1.6], w.paint.patch);
    w.blades([0.8, 0.3, 2.8, -0.6, 0.18], [6.4, 1.3, 4.6, -1.4, 0.05]);
    w.blades([0.8, 0.1, -0.8, -3.2, 0.16], [4.8, 0.5, -1.8, -6.6, 0.04]);
    for (const s of [1, -1]) {
      w.pole([s * 4.2, 1.02, 1.4], [s * 4.2, 1.16, 1.4], 1.7, w.paint.trim, 14);
      w.pole([s * 3.2, 0.34, -3.6], [s * 3.2, 0.5, -3.6], 1.2, w.paint.trim, 14);
      w.pole([s * 0.4, 0.7, 4], [s * 1.8, 2, 6.2], 0.22, w.paint.trim);
      w.ball([s * 0.62, 0.3, 4.1], [0.5, 0.6, 0.5], w.paint.trim);
    }
    w.engine([0, 0, -5.6], 1.1);
  },
  /** Made of whatever was left over from the last ship, and somebody's shed. */
  scrapper: (w) => {
    w.body([[6.4, 0.7, 0.6, 0], [3.6, 1.5, 1.1, 0], [-4, 1.5, 1.2, 0], [-5.6, 1, 0.8, 0]]);
    w.pod([3.1, -0.1, -1.6], 7.5, 1.4, 2, w.paint.patch);
    w.pod([-2.9, 0.4, -2.6], 4.6, 1.8, 1.8);
    for (const z of [0.4, -3]) w.pole([1.2, 0, z], [3, 0, z], 0.6, w.paint.trim);
    w.pole([-1.2, 0.2, -2.6], [-2.8, 0.4, -2.6], 0.8);
    w.pole([-1.4, 0.4, 2.4], [-1.9, 0.5, 7.4], 0.6, w.paint.patch, 8);
    w.hoop([3.1, -0.1, 1.4], 1.6, 0.26, w.paint.trim, true);
    w.body([[4.4, 0.7, 0.4, 1.1], [2.2, 0.9, 0.6, 1.3]], w.paint.trim);
    w.fin([1, -2.4, -4.8, 0.14], [3.8, -4.2, -5.4, 0.08], w.paint.patch);
    w.blades([1.4, -0.7, 0, -2.4, 0.2], [4.8, -1.8, -2.4, -4, 0.1]);
    w.engine([3.1, -0.1, -5.3], 1.5);
    w.engine([-2.9, 0.4, -4.9], 1.2);
  },
  /** Forward-swept and narrow, so it never looks like the player's ship at a glance. */
  plain: (w) => {
    w.body([[8, 0.2, 0.2, 0], [3, 0.9, 0.9, 0.1], [-3, 1.3, 1.1, 0.2], [-6.5, 0.8, 0.8, 0.1]]);
    w.body([[4.6, 0.2, 0.12, 0.95], [1.6, 0.45, 0.2, 1.15]], w.paint.trim);
    w.blades([1, 0.1, -1, -5.5, 0.3], [5.6, 1.3, 3.6, 0.4, 0.12]);
    w.blades([5.6, 1.3, 6.6, 0.2, 0.14], [5.9, 1.35, 6.4, 0.4, 0.05], w.paint.trim);
    w.blades([0.8, -0.6, -2.5, -6, 0.2], [2.8, -2.6, -5, -7.5, 0.08]);
    w.engine([0, 0.1, -6.4], 1.5);
  },
  /** Splinters of ice, all pointing the same way. */
  ice: (w) => {
    w.body([[9.5, 0.1, 0.1, 0], [2, 1.1, 0.9, 0], [-5, 0.9, 0.9, 0], [-7, 0.4, 0.5, 0]]);
    for (const [x, y, z, long, thick] of [[2.1, 0.9, -1.5, 9, 0.95], [2.3, -0.8, -2.5, 7.5, 0.8], [4, 0.2, -3.5, 6, 0.6]] as const) {
      for (const s of [1, -1]) {
        w.pod([s * x, y, z], long, 0, thick * 2, w.paint.hull, 5);
        w.pod([s * x, y, z - long / 2 - 0.5], 1, thick * 2, 0, w.paint.hull, 5);
        w.pole([0, 0, z - 1.6], [s * x, y, z - 1.6], 0.5);
      }
    }
    w.fin([0.8, 0, -5, 0.3], [2.9, -4.5, -7, 0.06], w.paint.trim);
    w.body([[5, 0.1, 0.08, 0.7], [0.5, 0.45, 0.16, 1]], w.paint.trim);
    w.engine([0, 0, -7], 1.3);
  },
  /** A block of iron with two furnaces on the back. */
  fire: (w) => {
    w.body([[6, 1.1, 0.5, -0.2], [4.6, 1.9, 1.1, 0], [-3.5, 2.1, 1.4, 0.1], [-5, 1.4, 1, 0]]);
    for (const s of [1, -1]) {
      w.pod([s * 2.9, 0.1, -2.4], 7, 1.8, 2.5);
      w.hoop([s * 2.9, 0.1, -5.9], 2.1, 0.4, w.paint.trim, true);
      w.hoop([s * 2.9, 0.1, 0.4], 2, 0.24, w.paint.trim, true);
      w.engine([s * 2.9, 0.1, -5.8], 1.9);
      w.pole([s * 1.3, 1.1, -2], [s * 1.6, 3.2, -4.4], 0.7);
    }
    w.blades([1.6, -0.6, 6, 2, 0.4], [3, -0.9, 8.6, 4.4, 0.14]);
    w.body([[4.8, 1.3, 0.12, 0.95], [3.4, 1.5, 0.16, 1.2]], w.paint.trim);
  },
  /** A small balloon with a cabin under it, and sails. */
  cloud: (w) => {
    w.ball([0, 1.5, -0.5], [5.2, 4.4, 12.5]);
    w.hoop([0, 1.5, 1.8], 4.6, 0.26, w.paint.trim, true);
    w.hoop([0, 1.5, -2.8], 4.6, 0.26, w.paint.trim, true);
    w.body([[4, 0.4, 0.3, -1.6], [2.5, 0.9, 0.6, -1.5], [-3, 0.9, 0.6, -1.5], [-4.6, 0.4, 0.4, -1.4]]);
    w.blades([2.3, 1.4, 0.5, -4.5, 0.1], [6.6, 2.3, -3.4, -6.6, 0.05], w.paint.trim);
    w.fin([3.2, -2.5, -5.5, 0.1], [6, -5.6, -7.6, 0.05], w.paint.trim);
    w.engine([0, -1.5, -4.6], 1);
    for (const s of [1, -1]) w.engine([s * 1.6, 1.3, -5.6], 0.8);
  },
  /** A winged seed: a round heart with long leaves. */
  forest: (w) => {
    w.ball([0, 0, -0.5], [2.8, 2.4, 7.5]);
    w.pod([0, 0, 5], 5, 0, 1.6);
    w.blades([1, 0.2, 2.2, -3.2, 0.2], [4.6, 1.1, 1.8, -5, 0.12]);
    w.blades([4.6, 1.1, 1.8, -5, 0.12], [8.2, 2.6, -3.8, -6.8, 0.04]);
    w.blades([1, 0.42, 0.2, -0.6, 0.12], [7.6, 2.5, -4.4, -5, 0.06], w.paint.trim);
    w.blades([0.6, -0.4, -2, -4.4, 0.14], [3, -1.9, -5.2, -7.4, 0.04]);
    w.ball([0, 1, 1.4], [1.1, 0.7, 2.2], w.paint.trim);
    w.engine([0, 0, -4], 1.5);
  },
  /** A lotus in flight, open at the front. */
  buddhist: (w) => {
    w.ball([0, 0, -1], [4.2, 2.4, 7]);
    w.ball([0, 1, 0.2], [2, 1.9, 2.6], w.paint.trim);
    w.pole([0, 1.7, 0.2], [0, 3.4, 0.2], 0.22, w.paint.trim);
    w.blades([0.2, -0.3, 4, 0, 0.16], [2, -0.1, 7.4, 4.4, 0.05]);
    w.blades([1.3, -0.3, 2.6, -1.4, 0.18], [5, 0.7, 5, 2.2, 0.05]);
    w.blades([1.7, -0.3, 0.6, -3, 0.18], [6.2, 1.2, 0.4, -2.2, 0.05]);
    w.blades([1.3, -0.3, -1.4, -4.2, 0.18], [4.6, 0.7, -4.2, -6.6, 0.05]);
    w.hoop([0, 0, -1], 5.4, 0.22);
    w.engine([0, 0, -4.4], 1.4);
  },
  /** A feathered serpent: a stepped head, and a fan of plumes behind. */
  maya: (w) => {
    w.body([[8, 0.5, 0.35, -0.2], [6, 1, 0.8, 0]]);
    w.body([[6, 1.3, 1, 0.1], [3.4, 1.4, 1.1, 0.15]]);
    w.body([[3.4, 1.7, 1.35, 0.2], [-0.5, 1.7, 1.35, 0.2]]);
    w.body([[-0.5, 1.2, 1, 0.2], [-5.5, 0.7, 0.6, 0.1]]);
    for (const s of [1, -1]) w.ball([s * 1.1, 0.8, 5], [0.6, 0.7, 0.8], w.paint.trim);
    for (const [angle, long] of [[0, 5.4], [0.5, 5.2], [1, 4.8], [1.5, 4.2]] as const) {
      const [x, y] = [Math.sin(angle), Math.cos(angle)];
      for (const s of angle === 0 ? [1] : [1, -1]) {
        w.pole([s * x * 0.6, y * 0.6 + 0.2, -3], [s * x * long, y * long + 0.2, -7], 0.5);
        w.ball([s * x * long, y * long + 0.2, -7], [0.8, 0.8, 1.9], w.paint.trim);
      }
    }
    w.blades([1.4, 0, 2.4, -0.8, 0.24], [4.4, -0.5, 1, -1.8, 0.1]);
    w.engine([0, 0.1, -5.5], 1.3);
  },
  /** A galley, with a ram at the front and a row of oars down each side. */
  roman: (w) => {
    w.body([[9, 0.12, 0.2, -0.9], [6, 0.7, 0.8, -0.4], [2, 1.5, 1.1, 0], [-4, 1.5, 1.1, 0], [-6.5, 0.9, 0.9, 0.5]]);
    w.pod([0, -0.9, 8.4], 3, 0, 0.8, w.paint.trim, 6);
    for (let i = 0; i < 5; i++) w.blades([1.4, -0.1, 2.6 - i * 1.5, 2 - i * 1.5, 0.1], [5.4, -1.4, 1.6 - i * 1.5, 1.1 - i * 1.5, 0.08], i % 2 ? w.paint.trim : w.paint.hull);
    // The curl at the stern, and a standard on the deck.
    w.pole([0, 0.8, -6], [0, 3, -7.6], 0.6);
    w.pole([0, 3, -7.6], [0, 4.2, -6.6], 0.5, w.paint.trim);
    w.pole([0, 1, 0], [0, 4, 0], 0.22);
    w.fin([2, 0.2, -2.6, 0.06], [3.8, 0.2, -2.6, 0.06], w.paint.trim);
    w.body([[5, 0.3, 0.12, 0.55], [2.6, 0.7, 0.2, 1.1]], w.paint.trim);
    w.engine([0, 0.4, -6.5], 1.5);
  },
  /** A steam engine that has left the rails. */
  frontier: (w) => {
    w.pod([0, 0.2, 1], 9.5, 2.6, 2.6, w.paint.hull, 12);
    for (const z of [4.6, 1.6, -1.4]) w.hoop([0, 0.2, z], 2.7, 0.26, w.paint.trim, true);
    w.ball([0, 0.2, 6], [1.5, 1.5, 0.9], w.paint.trim);
    // The chimney, the cab, and the plough at the front.
    w.pole([0, 1.2, 4], [0, 3.3, 4], 0.8, w.paint.hull, 10);
    w.pole([0, 3.2, 4], [0, 3.9, 4], 1.5, w.paint.hull, 10);
    w.body([[-3, 1.7, 1.6, 0.9], [-6.4, 1.7, 1.6, 0.9]]);
    w.body([[-2.6, 2.1, 0.16, 2.6], [-6.8, 2.1, 0.16, 2.6]], w.paint.trim);
    w.body([[8.6, 0.2, 0.15, -1.6], [5.6, 1.7, 0.7, -1]]);
    for (const s of [1, -1]) {
      for (const z of [3, 0, -3.4]) w.pole([s * 1.5, -1.1, z], [s * 2, -1.1, z], 2.1, w.paint.hull, 12);
      w.pole([s * 2.15, -1.1, 3.2], [s * 2.15, -1.1, -3.6], 0.3, w.paint.trim);
    }
    w.blades([1.4, 0.2, -0.5, -4.5, 0.18], [5, 0.6, -3.2, -5.6, 0.1]);
    w.engine([0, 0.6, -6.4], 1.8);
  },
  /** A fishing boat with two sails up and a lamp at the bow. */
  harbour: (w) => {
    w.body([[8, 0.15, 0.5, 0.4], [5, 1.1, 0.9, 0], [-3, 1.6, 1, -0.1], [-6.5, 1.2, 0.9, 0.2]]);
    w.body([[-2.4, 0.9, 0.7, 1.4], [-5.4, 0.9, 0.7, 1.4]]);
    w.pole([0, 0.6, 1.4], [0, 7.4, 0.6], 0.3);
    w.fin([1.6, 0.9, -4.6, 0.06], [7, 0.5, 0, 0.04], w.paint.trim);
    w.fin([1.2, 7, 1.7, 0.06], [6.6, 1.5, 1.1, 0.04], w.paint.trim);
    w.ball([0, 1.2, 7.4], [0.7, 0.8, 0.7], w.paint.trim);
    w.blades([1.3, -0.4, 1.5, -2.5, 0.16], [5, -1.2, -1.6, -3.8, 0.06]);
    for (const s of [1, -1]) w.engine([s * 0.7, 0.1, -6.4], 1);
  },
  /** A boat of the sun: both ends curl up, and it carries a gold disc between two wings. */
  egyptian: (w) => {
    w.body([[9, 0.12, 0.25, 3.2], [7.4, 0.35, 0.4, 1.3], [4.5, 0.9, 0.7, 0.1], [0, 1.4, 0.9, -0.3], [-4, 1.1, 0.8, 0], [-6.6, 0.4, 0.45, 1.4], [-7.8, 0.14, 0.3, 3.4]]);
    w.pole([0, 2.7, -0.3], [0, 2.7, 0.3], 3.4, w.paint.trim, 20);
    w.pole([0, 0.4, 0], [0, 1.4, 0], 0.5);
    for (let i = 0; i < 3; i++) w.blades([1.1, 0.2 + i * 0.1, 2.2 - i * 1.6, 0.8 - i * 1.6, 0.1], [7.2 - i * 1.5, 1.7 - i * 0.2, -0.2 - i * 1.8, -1.6 - i * 1.6, 0.05], i % 2 ? w.paint.trim : w.paint.hull);
    w.body([[-1.5, 0.7, 0.6, 0.9], [-4, 0.7, 0.6, 0.9]]);
    w.engine([0, 0, -5.6], 1.5);
  },
  /** A racer, all points, with its engines out on the ends of its arms. */
  neon: (w) => {
    w.body([[9, 0.1, 0.1, -0.3], [3, 0.8, 0.4, -0.1], [-3, 1.2, 0.8, 0.1], [-6, 0.6, 0.5, 0.2]]);
    w.body([[3.6, 0.15, 0.1, 0.4], [0.4, 0.5, 0.3, 0.8], [-2.6, 0.3, 0.2, 0.9]], w.paint.trim);
    for (const s of [1, -1]) {
      w.pod([s * 3.7, 0, -3], 6.5, 0.7, 1.7);
      for (const z of [-0.6, -2.8, -5]) w.hoop([s * 3.7, 0, z], 1.9, 0.2, w.paint.trim, true);
      w.pole([s * 0.8, 0, -1.4], [s * 3.2, 0, -1.8], 0.4);
      w.pole([s * 0.8, 0.2, -4], [s * 3.2, 0, -4], 0.4);
      w.engine([s * 3.7, 0, -6.2], 1.5);
    }
    w.blades([0.5, -0.4, 7.4, 6.2, 0.08], [3, -0.6, 6.4, 5.4, 0.05], w.paint.trim);
    w.blades([0.2, 2.2, -4.8, -6.4, 0.08], [3.4, 2.4, -5.2, -6.8, 0.06], w.paint.trim);
    w.fin([0.6, -3.4, -6, 0.12], [2.2, -5, -6.6, 0.08]);
  },
  /** A hornbill: a very large beak, broad wings and a long tail. */
  safari: (w) => {
    w.ball([0, 0, -0.5], [2.7, 2.5, 7]);
    w.ball([0, 0.9, 3.6], [1.9, 1.9, 2.4]);
    w.body([[9.4, 0.1, 0.12, -0.5], [7, 0.4, 0.5, 0.4], [4.4, 0.6, 0.7, 0.8]], w.paint.trim);
    w.body([[7.2, 0.12, 0.15, 1.3], [5.4, 0.35, 0.4, 1.7], [4, 0.3, 0.3, 1.8]], w.paint.trim);
    w.blades([1, 0.3, 2, -2.6, 0.2], [4.6, 1.3, 1.8, -3.2, 0.12]);
    for (let i = 0; i < 4; i++) w.blades([4.4, 1.25, 1.7 - i * 1.25, 0.7 - i * 1.25, 0.1], [8 - i * 0.7, 1.4 - i * 0.1, 0.4 - i * 1.5, -0.3 - i * 1.5, 0.04], i % 2 ? w.paint.trim : w.paint.hull);
    w.blades([0.1, 0.1, -3.4, -7.8, 0.12], [1.6, 0.2, -5, -8.4, 0.05]);
    for (const s of [1, -1]) w.engine([s * 0.9, -0.5, -3.6], 1.1);
  },
  /** A perfect ball inside perfect rings, as drawn by somebody who has never met a pilot. */
  machine: (w) => {
    w.ball([0, 0, 0], [4.4, 4.4, 4.4]);
    w.hoop([0, 0, 0], 7.4, 0.5, w.paint.hull, true);
    w.hoop([0, 0, 0], 6.2, 0.22);
    w.pod([0, 0, 3.4], 3.4, 0.5, 1.1, w.paint.trim, 16);
    for (let i = 0; i < 4; i++) {
      const [x, y] = [Math.cos(i * 1.571 + 0.785) * 3.7, Math.sin(i * 1.571 + 0.785) * 3.7];
      w.pod([x, y, -1.6], 5, 0.9, 0.9, w.paint.hull, 16);
      w.pod([x, y, 1.2], 0.5, 1.1, 1.1, w.paint.trim, 16);
      w.engine([x, y, -4.1], 0.9);
    }
  },
  /** A wooden aeroplane, two wings high, with a propeller that does nothing at all. */
  toy: (w) => {
    w.pod([0, 0, 0], 11, 2.4, 1.1, w.paint.hull, 12);
    w.pod([0, 0, 5.8], 0.9, 2, 2.6, w.paint.trim, 12);
    for (const y of [-1.1, 2.3]) w.blades([0, y, 3.4, 0.8, 0.18], [6.6, y, 3.2, 1, 0.18], y > 0 ? w.paint.trim : w.paint.hull);
    for (const s of [1, -1]) for (const x of [2.6, 5.4]) w.pole([s * x, -1.1, 2.1], [s * x, 2.3, 2.1], 0.3);
    w.blades([0, 0.4, -4, -5.8, 0.16], [2.7, 0.4, -4.4, -5.8, 0.16], w.paint.trim);
    w.fin([0.4, -4, -5.8, 0.16], [2.9, -4.8, -5.9, 0.16], w.paint.trim);
    w.ball([0, 1.5, 0], [1.2, 1.5, 1.2], w.paint.trim);
    w.pole([0, -2, 6.6], [0, 2, 6.6], 0.4);
    w.ball([0, 0, 6.6], [0.8, 0.8, 0.8], w.paint.trim);
    for (const s of [1, -1]) { w.pole([s * 0.7, -1, 2.4], [s * 1.6, -2.6, 2.4], 0.26); w.pole([s * 1.4, -2.6, 2.4], [s * 1.8, -2.6, 2.4], 1.3, w.paint.trim, 14); }
    w.engine([0, 0, -5.6], 1.2);
  },
  /** A white cell: soft, round and covered in feelers, with something dark in the middle of it. */
  living: (w) => {
    w.ball([0, 0, 0.6], [7.6, 6.6, 8.6]);
    for (const [x, y, z, r] of [[2.6, 1.6, 2.2, 3.8], [-2.8, 1.1, 1.4, 4.2], [0.6, -2.1, 2.6, 4], [1.8, 1.9, -2.2, 4.2], [-1.6, -1.7, -2, 4.4], [-1, 2.3, 0, 3.4]] as const) w.ball([x, y, z], [r, r, r]);
    w.ball([0.5, 0.7, 3.6], [3.8, 3.4, 3.4], w.paint.trim);
    for (let i = 0; i < 16; i++) {
      const [turn, up] = [i * 2.4, 1 - (i + 0.5) / 8];
      const [r, lean] = [Math.sqrt(1 - up * up), 1 + (i % 3) * 0.16];
      const way = [Math.cos(turn) * r, up, Math.sin(turn) * r] as const;
      const tip = way.map((n) => n * 6.6 * lean) as [number, number, number];
      w.pole([way[0] * 3, way[1] * 2.8, way[2] * 3.4], tip, 0.3);
      w.ball(tip, [0.8, 0.8, 0.8], w.paint.trim);
    }
    w.engine([0, 0, -3.8], 1.5);
  },
  /** A striped shirt with a ball for a nose, and a goal on the back of it. */
  football: (w) => {
    w.ball([0, 0, 4.4], [3.6, 3.6, 3.6]);
    for (const [x, y, z] of [[0, 0, 6.15], [0, 1.6, 5.2], [1.55, -0.5, 5.2], [-1.55, -0.5, 5.2]] as const) w.ball([x, y, z], [1, 1, 0.8], w.paint.trim);
    // Hoops of the colours, all the way down.
    for (let i = 0; i < 7; i++) w.pod([0, 0, 2.4 - i * 1.15], 1.15, 2.7 - i * 0.12, 2.6 - i * 0.12, i % 2 ? w.paint.hull : w.paint.trim, 14);
    // Sleeves, held out like somebody who has just scored.
    w.blades([1.1, 0, 2, -2.2, 0.35], [5.4, 1.5, 0.2, -2.4, 0.2], w.paint.trim);
    w.blades([5.4, 1.5, 0.2, -2.4, 0.22], [6.4, 1.85, -0.3, -2.5, 0.16]);
    for (const s of [1, -1]) {
      w.pole([s * 3.4, -1, -5.2], [s * 3.4, 2.6, -5.2], 0.34, w.paint.hull, 8);
      w.pole([s * 3.4, 2.6, -5.2], [s * 3.1, -0.9, -7.2], 0.16);
      w.pole([s * 0.9, -0.2, -4.4], [s * 3.4, -0.6, -5.2], 0.3);
      w.engine([s * 1.3, -0.3, -5.8], 0.9);
    }
    w.pole([-3.5, 2.6, -5.2], [3.5, 2.6, -5.2], 0.34, w.paint.hull, 8);
    for (const x of [-2, -0.7, 0.7, 2]) w.pole([x, 2.6, -5.2], [x * 0.92, -0.9, -7.2], 0.08);
  },
  /** A cat with its ears back and its tail up, which is how you know. */
  cats: (w) => {
    const { hull: white, patch: black, trim } = w.paint;
    w.ball([0, 0.4, 3.6], [4, 3.5, 3.4], black);
    w.ball([0, -0.45, 4.75], [2.2, 1.5, 1.5], white);
    w.ball([0, -0.1, 5.5], [0.5, 0.36, 0.3], trim);
    w.ball([0, 0.1, -1.2], [3.2, 2.9, 7.6], black);
    w.ball([0, -0.55, -0.6], [2.7, 2.2, 6.4], white);
    for (const s of [1, -1]) {
      w.pole([s * 1.2, 1.5, 3.3], [s * 1.75, 3.5, 3], 1.7, black, 14, 0);
      w.pole([s * 1.2, 1.55, 3.62], [s * 1.66, 3.05, 3.3], 1, trim, 14, 0);
      w.ball([s * 0.85, 0.85, 4.95], [0.85, 0.75, 0.5], trim);
      w.ball([s * 0.85, 0.85, 5.18], [0.2, 0.62, 0.16], black);
      for (const up of [-1, 0, 1]) w.pole([s * 0.8, -0.4, 5.1], [s * 3, -0.3 + up * 0.5, 4.8], 0.07, white, 4);
      // Paws out in front, with a gun in each.
      w.pole([s * 1.3, -1.1, 0.6], [s * 1.6, -1.6, 5.4], 0.95, black, 10);
      w.ball([s * 1.6, -1.6, 5.6], [1.25, 1.05, 1.5], white);
      w.ball([s * 1.6, -0.7, -3.4], [1.7, 2.2, 3.2], black);
      w.engine([s * 1.6, -0.8, -4.9], 0.85);
    }
    const tail: Point[] = [[0, 0.5, -4.6], [0, 1.4, -6.2], [0, 3, -7], [0, 4.6, -6.7], [0, 5.6, -5.8]];
    for (let i = 0; i < 4; i++) w.pole(tail[i]!, tail[i + 1]!, 0.75 - i * 0.05, i === 3 ? white : black, 10);
    for (let i = 1; i < 5; i++) w.ball(tail[i]!, [0.72, 0.72, 0.72], i > 2 ? white : black);
  },
  /** All mane at the front, and a tuft at the back. */
  lions: (w) => {
    const { hull: gold, patch: mane, trim } = w.paint;
    // Two rows of mane, the back one longer.
    for (const [many, out, z, thick] of [[13, 3.5, 2.7, 1.5], [11, 2.7, 3.5, 1.2]] as const) for (let i = 0; i < many; i++) {
      const turn = (i / many) * Math.PI * 2;
      const way = [Math.sin(turn), Math.cos(turn)] as const;
      w.pole([way[0] * 1, 0.5 + way[1] * 1, z + 0.4], [way[0] * out, 0.5 + way[1] * out, z - 0.7], thick, mane, 7, 0.12);
    }
    w.ball([0, 0.5, 4], [3.3, 3.1, 3], gold);
    w.ball([0, -0.1, 5.3], [1.9, 1.4, 1.5], gold);
    w.ball([0, 0.35, 6], [0.8, 0.45, 0.4], mane);
    w.ball([0, 0, -1.4], [3, 2.7, 8], gold);
    for (const s of [1, -1]) {
      w.ball([s * 1.35, 2.1, 3.9], [0.95, 0.95, 0.5], gold);
      w.ball([s * 0.72, 0.95, 5.2], [0.55, 0.5, 0.4], trim);
      w.ball([s * 0.72, 0.95, 5.37], [0.22, 0.3, 0.16], mane);
      // Paws out in front, with a gun in each.
      w.pole([s * 1.3, -1, 0.4], [s * 1.7, -1.7, 4.8], 1.05, gold, 10);
      w.ball([s * 1.7, -1.7, 5], [1.4, 1.1, 1.7], gold);
      w.ball([s * 1.5, -0.7, -3.8], [1.8, 2.3, 3.4], gold);
      w.engine([s * 1.5, -0.8, -5.4], 0.95);
    }
    const tail: Point[] = [[0, 0.5, -5], [0, 1, -6.8], [0, 2.3, -8], [0, 3.8, -8.3]];
    for (let i = 0; i < 3; i++) w.pole(tail[i]!, tail[i + 1]!, 0.45, gold, 8);
    w.ball([0, 4.5, -8.2], [1.1, 1.9, 1.1], mane);
  },
  /** A peacock, with its tail up. */
  hindu: (w) => {
    const { hull: blue, patch: saffron, trim } = w.paint;
    w.ball([0, 0, -0.6], [2.8, 2.5, 7.4], blue);
    const neck: Point[] = [[0, 0.5, 2.2], [0, 1.6, 3.6], [0, 2.8, 4.3], [0, 3.6, 4.7]];
    for (let i = 0; i < 3; i++) w.pole(neck[i]!, neck[i + 1]!, 1.35 - i * 0.24, blue, 10, 1.15 - i * 0.24);
    w.ball([0, 3.8, 5], [1.05, 1, 1.4], blue);
    w.pole([0, 3.7, 5.6], [0, 3.5, 6.6], 0.42, saffron, 7, 0.05);
    for (const s of [1, -1]) {
      w.ball([s * 0.46, 3.95, 5.2], [0.18, 0.24, 0.24], trim);
      w.pole([s * 1, -1, 0.6], [s * 1.5, -1.3, 4], 0.4, saffron, 8);
      w.engine([s * 1.1, -0.5, -4.2], 0.85);
    }
    for (const i of [-1, 0, 1]) {
      w.pole([0, 4.2, 4.9], [i * 0.5, 5.2, 4.6], 0.09, blue);
      w.ball([i * 0.5, 5.3, 4.6], [0.26, 0.3, 0.26], trim);
    }
    w.blades([1.1, 0, 1.6, -2.6, 0.12], [4.6, -0.5, -1.2, -3.6, 0.04], saffron);
    // A fan of feathers, each with an eye at the end of it.
    for (let i = -5; i <= 5; i++) {
      const lean = i * 0.25;
      const [out, up, long] = [Math.sin(lean), Math.cos(lean), 6.4 - Math.abs(i) * 0.16];
      w.pole([out * 0.6, 0.4 + up * 0.6, -3.2], [out * long, 0.4 + up * long, -4.6], 0.5, blue, 6, 0.86);
      w.ball([out * long, 0.4 + up * long, -4.6], [1.35, 1.35, 0.36], saffron);
      w.ball([out * long, 0.4 + up * long, -4.45], [0.7, 0.7, 0.34], trim);
    }
    w.engine([0, -0.1, -4.4], 1.1);
  },
  /** Spires laid on their side, with pointed arches for wings. */
  gothic: (w) => {
    w.pod([0, 0, 5.6], 7, 0, 1.5, w.paint.hull, 6);
    w.body([[2.4, 0.7, 0.8, 0], [-5.5, 0.9, 1.1, 0], [-6.5, 0.6, 0.7, 0]]);
    for (const s of [1, -1]) {
      w.pod([s * 2.7, 0.2, 1.4], 5, 0, 0.9, w.paint.hull, 6);
      w.pod([s * 2.7, 0.2, -3.2], 4.4, 0.9, 0.9, w.paint.hull, 6);
      for (const z of [-1.6, -3.4, -5]) w.pole([s * 0.6, 0.9, z], [s * 2.7, 0.3, z], 0.26);
      w.pole([s * 2.9, 0.3, -2], [s * 5.4, 2.8, -4], 0.4);
      w.pole([s * 5.4, 2.8, -4], [s * 6.2, -0.8, -6.4], 0.34);
      w.engine([s * 2.7, 0.2, -5.4], 0.9);
    }
    w.blades([2.9, 0.2, -1.2, -4.4, 0.1], [6, -0.4, -4.6, -6.6, 0.05]);
    // A round window on each side, and a crest of points along the back.
    w.pole([-0.98, 0.1, -2], [0.98, 0.1, -2], 1.3, w.paint.trim, 12);
    for (const z of [0.4, -1.6, -3.6]) w.fin([0.8, z + 0.5, z - 0.5, 0.12], [2.3 - z * 0.1, z - 0.4, z - 0.5, 0.03], w.paint.trim);
    w.engine([0, 0, -6.4], 1.2);
  },
};

/** The ship that one outlaw flies, which is always the same one. */
export const outlawShip = (id: string): OutlawShip => OUTLAW_SHIPS[[...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7) % OUTLAW_SHIPS.length]!;

/** An armed ship of the sort that people of one theme fly, or one kind of outlaw. */
export const buildRaider = (scene: Scene, name: string, paint: RaiderPaint, theme?: Theme | OutlawShip): ShipModel => {
  const root = new TransformNode(name, scene);
  const wright = new Shipwright(scene, root, paint);
  SHAPES[theme ?? 'plain'](wright);
  wright.finish();
  return {
    root,
    setThrust: (level, flicker) => {
      for (const plume of wright.plumes) plume.scaling.z = 1 + level * 6 * (1 + flicker * 0.12);
    },
  };
};
