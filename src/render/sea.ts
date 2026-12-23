import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { CreatePolyhedron } from '@babylonjs/core/Meshes/Builders/polyhedronBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { type Vec3, add, distance, length, lookRotation, normalize, scale, sub, vec } from '../sim/math';
import { createRng } from '../sim/rng';
import { WHALE, whaleAt } from '../sim/seas';
import type { CloudDef } from '../sim/system';
import type { World } from '../sim/world';
import type { Frame } from './frame';
import { paint } from './models';

/** How thick a whale is from nose to tail, as shares of its length and of its greatest thickness. */
const OUTLINE = [[0, 0.04], [0.025, 0.42], [0.08, 0.74], [0.17, 0.94], [0.3, 1], [0.45, 0.94], [0.6, 0.72], [0.74, 0.46], [0.87, 0.24], [0.96, 0.13], [1, 0.05]] as const;
/** Where the body bends. */
const JOINTS = [0, 0.3, 0.52, 0.72, 0.88, 1];
/** Nothing can be seen through more water than this. */
const SEEN_FROM = 5000;

const SHOALS = 4;
const FISH = 70;
/** Shoals keep within this far of the ship, or there would never be one about. */
const ROOM = 1500;

/** A whale, in pieces that swing one after another. */
class WhaleModel {
  readonly root: TransformNode;
  private readonly joints: TransformNode[] = [];
  private readonly fins: TransformNode[] = [];

  constructor(scene: Scene, private readonly sea: CloudDef, private readonly index: number) {
    const name = `whale-${sea.id}-${index}`;
    this.root = new TransformNode(name, scene);
    this.root.rotationQuaternion = Quaternion.Identity();
    const lit = (id: string, colour: string, glow: number): StandardMaterial => {
      const material = paint(scene, `${name}-${id}`, colour, 0.25);
      material.emissiveColor = material.diffuseColor.scale(glow);
      return material;
    };
    const [back, belly, dark] = [lit('back', '#34506a', 0.28), lit('belly', '#c4d2d4', 0.3), lit('eye', '#0c1118', 0)];
    const { long, thick } = WHALE;
    const blob = (parent: TransformNode, material: StandardMaterial, at: [number, number, number], size: [number, number, number]): Mesh => {
      const mesh = CreateSphere('whale', { diameter: 1, segments: 14 }, scene);
      mesh.material = material;
      mesh.parent = parent;
      mesh.position.set(...at);
      mesh.scaling.set(...size);
      return mesh;
    };
    let parent = this.root;
    for (let j = 0; j < JOINTS.length - 1; j++) {
      const [from, to] = [JOINTS[j]!, JOINTS[j + 1]!];
      const joint = new TransformNode(`${name}-joint-${j}`, scene);
      joint.parent = parent;
      // The nose is ahead of the middle, and every joint hangs behind the one before.
      joint.position.z = j === 0 ? long * 0.45 : -(JOINTS[j]! - JOINTS[j - 1]!) * long;
      const steps = 8;
      const shape = Array.from({ length: steps + 1 }, (_, i) => {
        const t = from + ((to - from) * i) / steps;
        return new Vector3(girth(t) * thick, (t - from) * long, 0);
      });
      const skin = CreateLathe('whale', { shape, tessellation: 26 }, scene);
      skin.rotation.x = -Math.PI / 2;
      skin.scaling.set(1.05, 1, 0.86);
      skin.material = back;
      back.backFaceCulling = false;
      skin.parent = joint;
      if (j > 0) blob(joint, back, [0, 0, 0], [girth(from) * thick * 2.1, girth(from) * thick * 1.72, girth(from) * thick * 1.1]);
      this.joints.push(joint);
      parent = joint;
    }
    const [head, chest] = this.joints;
    blob(head!, belly, [0, -thick * 0.3, -long * 0.2], [thick * 1.62, thick * 1.24, long * 0.38]);
    for (const side of [1, -1]) {
      blob(head!, dark, [side * thick * 0.93, -thick * 0.1, -long * 0.135], [15, 18, 20]);
      const fin = new TransformNode(`${name}-fin`, scene);
      fin.parent = chest!;
      fin.position.set(side * thick * 0.85, -thick * 0.35, long * 0.02);
      const blade = blob(fin, back, [side * 95, 0, -26], [220, 16, 74]);
      blade.rotation.y = side * 0.42;
      this.fins.push(fin);
    }
    const tail = this.joints.at(-1)!;
    for (const side of [1, -1]) blob(tail, back, [side * 78, 0, -long * 0.12 - 22], [190, 13, 76]).rotation.y = side * 0.5;
    blob(this.joints[3]!, back, [0, thick * 0.4, -26], [9, 46, 62]);
  }

  draw(frame: Frame, time: number): void {
    const { sea, index } = this;
    const at = whaleAt(sea, index, time);
    const near = distance(at, frame.position) < SEEN_FROM;
    this.root.setEnabled(near);
    if (!near) return;
    this.root.position.set(at.x - frame.position.x, at.y - frame.position.y, at.z - frame.position.z);
    const q = lookRotation(normalize(sub(whaleAt(sea, index, time + 0.5), at)));
    this.root.rotationQuaternion!.set(q.x, q.y, q.z, q.w);
    const beat = time * 0.75 + index * 1.7;
    this.joints.forEach((joint, j) => { joint.rotation.x = Math.sin(beat - j * 0.75) * (0.02 + j * 0.035); });
    this.fins.forEach((fin, i) => { fin.rotation.z = (i ? 1 : -1) * (0.3 + 0.22 * Math.sin(beat * 0.8 + 1)); });
  }
}

const girth = (t: number): number => {
  const i = Math.max(1, OUTLINE.findIndex(([at]) => at >= t));
  const [[a, from], [b, to]] = [OUTLINE[i - 1]!, OUTLINE[i]!];
  const share = (t - a) / (b - a);
  return from + (to - from) * share;
};

/** Everything that swims in the seas of a system. */
export class SeaLife {
  private readonly whales: WhaleModel[];
  private readonly fish: Mesh | null = null;
  private readonly matrices = new Float32Array(SHOALS * FISH * 16);
  private readonly centres: Vec3[] = [];
  private readonly swimmers: { angle: number; out: number; up: number; pace: number }[] = [];

  constructor(scene: Scene, world: World) {
    const seas = world.def.clouds.filter((c) => c.made === 'water');
    this.whales = seas.flatMap((sea) => Array.from({ length: sea.whales }, (_, i) => new WhaleModel(scene, sea, i)));
    if (seas.length === 0) return;
    const roll = createRng(77);
    for (let i = 0; i < SHOALS; i++) this.centres.push(vec((roll() - 0.5) * ROOM * 2, (roll() - 0.5) * ROOM, (roll() - 0.5) * ROOM * 2));
    for (let i = 0; i < SHOALS * FISH; i++) this.swimmers.push({ angle: roll() * Math.PI * 2, out: 45 + roll() * 110, up: (roll() - 0.5) * 95, pace: 0.8 + roll() * 0.4 });
    this.fish = CreatePolyhedron('fish', { type: 1, size: 1 }, scene);
    const silver = paint(scene, 'fish', '#ffcf7a', 0.8);
    silver.emissiveColor = silver.diffuseColor.scale(0.35);
    this.fish.material = silver;
    this.fish.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.fish.alwaysSelectAsActiveMesh = true;
    this.fish.setEnabled(false);
  }

  draw(frame: Frame, time: number, seconds: number): void {
    const { world, position } = frame;
    for (const whale of this.whales) whale.draw(frame, time);
    if (!this.fish) return;
    const sea = world.cloud?.water ? world.cloud : null;
    this.fish.setEnabled(sea !== null);
    if (!sea) return;
    this.centres.forEach((centre, s) => {
      // A shoal that is left behind turns up again on the other side.
      const wrap = (at: number, by: number, room: number): number => at - Math.round((at - by) / (room * 2)) * room * 2;
      let at = vec(wrap(centre.x, position.x, ROOM), wrap(centre.y, position.y, ROOM * 0.6), wrap(centre.z, position.z, ROOM));
      const away = sub(at, position);
      const range = length(away);
      const heading = s * 1.7 + Math.sin(time * 0.1 + s) * 0.8;
      at = add(at, scale(vec(Math.cos(heading), 0.1 * Math.sin(time * 0.3 + s), Math.sin(heading)), 34 * seconds));
      // They scatter in front of a ship.
      const fright = Math.max(0, 1 - range / 420);
      if (fright > 0) at = add(at, scale(normalize(away), fright * 460 * seconds));
      this.centres[s] = at;
      const dry = distance(at, sea.position) > sea.radius - 260;
      for (let i = 0; i < FISH; i++) {
        const { angle, out, up, pace } = this.swimmers[s * FISH + i]!;
        const a = angle + time * pace * 0.45;
        const wide = out * (1 + fright * 0.8);
        scratch.at.set(
          at.x - position.x + Math.cos(a) * wide, at.y - position.y + up + Math.sin(time * 1.3 + angle * 3) * 9, at.z - position.z + Math.sin(a) * wide,
        );
        Quaternion.RotationYawPitchRollToRef(-a + Math.sin(time * 9 + angle * 7) * 0.22, 0, 0, scratch.turn);
        scratch.size.set(1.1, dry ? 0 : 2.3, 4.4);
        Matrix.ComposeToRef(scratch.size, scratch.turn, scratch.at, scratch.matrix);
        scratch.matrix.copyToArray(this.matrices, (s * FISH + i) * 16);
      }
    });
    this.fish.thinInstanceBufferUpdated('matrix');
  }
}
const scratch = { at: new Vector3(), size: new Vector3(), turn: new Quaternion(), matrix: new Matrix() };
