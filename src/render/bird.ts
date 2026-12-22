import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { type Bird, NEST, NEST_HULL } from '../sim/birds';
import { type Vec3, approach, clamp, dot, fromRotationVector, lookRotation, mul, rotate, scale, sub, vec } from '../sim/math';
import { createRng } from '../sim/rng';
import type { Frame } from './frame';
import { type Point, block, glow, hull, paint } from './models';
import { Kit, buildHull } from './station';
import { Surface } from './surface';

/** How it holds itself: wings up or down, swept back, how hard they beat, and how far its claws reach out. */
interface Pose {
  raise: number;
  sweep: number;
  beat: number;
  rate: number;
  claws: number;
}
const POSES: Record<Bird['mode'], Pose> = {
  circling: { raise: 0.12, sweep: 0.08, beat: 0.16, rate: 1.1, claws: 0 },
  stalking: { raise: 0.1, sweep: 0.2, beat: 0.55, rate: 3.4, claws: 0.1 },
  winding: { raise: 0.95, sweep: -0.12, beat: 0.1, rate: 5, claws: 0.8 },
  striking: { raise: 0.25, sweep: 0.95, beat: 0.02, rate: 2, claws: 1 },
  climbing: { raise: 0.1, sweep: 0.1, beat: 0.7, rate: 4.2, claws: 0.2 },
  leaving: { raise: 0.1, sweep: 0.25, beat: 0.6, rate: 4, claws: 0 },
};

/** A giant bird, dark but for the embers at the ends of its feathers, and the nest it guards. */
export class BirdModel {
  readonly surfaces: Surface[];
  private readonly nest: TransformNode;
  private readonly root: TransformNode;
  private readonly wings: { side: number; joints: TransformNode[] }[] = [];
  private readonly legs: TransformNode[] = [];
  private readonly eggs: StandardMaterial;
  private readonly embers: StandardMaterial;
  private readonly pose: Pose = { ...POSES.circling };
  private phase = 0;
  private bank = 0;
  private heading = vec(0, 0, 1);

  constructor(private readonly scene: Scene, private readonly bird: Bird, noise: BaseTexture) {
    const name = bird.id;
    this.root = new TransformNode(name, scene);
    this.root.rotationQuaternion = Quaternion.Identity();
    const down = paint(scene, `${name}-down`, '#2b2f4c', 0.25);
    down.emissiveColor = Color3.FromHexString('#2b2f4c').scale(0.3);
    const quill = paint(scene, `${name}-quill`, '#171a30', 0.35);
    quill.emissiveColor = Color3.FromHexString('#1c2140').scale(0.35);
    const horn = paint(scene, `${name}-horn`, '#c9a86a', 0.4);
    horn.emissiveColor = Color3.FromHexString('#c9a86a').scale(0.2);
    this.embers = glow(scene, `${name}-embers`, '#ff9a4a');
    const eyes = glow(scene, `${name}-eyes`, '#ffe9b0');

    const body = new Kit(scene, this.root);
    // Tail, belly, chest, neck and head.
    body.add(down, hull(scene, 'body', [[-230, 16, 10, 0], [-120, 46, 34, 0], [40, 72, 60, -4], [150, 54, 48, 6], [230, 30, 28, 28], [290, 36, 34, 40], [350, 26, 22, 36]]));
    body.add(horn, hull(scene, 'beak', [[340, 22, 17, 36], [390, 14, 13, 30], [440, 4, 6, 14]]));
    for (const side of [-1, 1]) body.box(eyes, [side * 33, 52, 306], [9, 9, 20]);
    // A crest, and a long fan of a tail.
    for (let i = 0; i < 4; i++) this.feather(body, quill, [0, 66 + i * 4, 290 - i * 22], 120 + i * 26, 7, 0, 0.55 - i * 0.12);
    for (let i = -4; i <= 4; i++) this.feather(body, quill, [i * 5, 2, -200], 420 - Math.abs(i) * 34, 24, i * 0.115, -0.03);
    body.finish();

    for (const side of [-1, 1]) {
      const shoulder = this.joint(this.root, `${name}-shoulder-${side}`, [side * 46, 22, 95]);
      const elbow = this.joint(shoulder, `${name}-elbow-${side}`, [side * 270, 0, 0]);
      const wrist = this.joint(elbow, `${name}-wrist-${side}`, [side * 270, 0, 0]);
      this.wings.push({ side, joints: [shoulder, elbow, wrist] });
      this.arm(shoulder, down, quill, side, 270, [40, 34], [250, 310], 7, 0.02);
      this.arm(elbow, down, quill, side, 270, [34, 24], [310, 350], 7, 0.07);
      this.arm(wrist, down, quill, side, 150, [24, 10], [360, 400], 3, 0.2);
      // The longest feathers spread like fingers.
      const hand = new Kit(scene, wrist);
      for (let i = 0; i < 6; i++) this.feather(hand, quill, [side * (120 + i * 12), 0, 10 - i * 3], 430 - i * 16, 20, -side * (0.36 + i * 0.2), 0);
      hand.finish();

      const leg = this.joint(this.root, `${name}-leg-${side}`, [side * 36, -48, 20]);
      this.legs.push(leg);
      const kit = new Kit(scene, leg);
      kit.box(horn, [0, -58, 0], [13, 116, 13]);
      for (const [x, z, turn] of [[-15, 26, 0.35], [0, 32, 0], [15, 26, -0.35], [0, -22, Math.PI]] as const) {
        const claw = CreateBox('claw', { width: 8, height: 10, depth: 62 }, scene);
        claw.position.set(x, -118, z);
        claw.rotation.set(0.35, -turn, 0);
        kit.add(horn, claw);
      }
      kit.finish();
    }

    this.nest = new TransformNode(`${name}-nest`, scene);
    const { x, y, z, w } = bird.nest.orientation;
    this.nest.rotationQuaternion = new Quaternion(x, y, z, w);
    const { kit, surfaces } = buildHull(scene, this.nest, { blocks: NEST_HULL.blocks, balls: [], berth: null }, '#4d443c', noise, null, 'wreck');
    this.surfaces = [...surfaces, ...this.weave(kit, noise)];
    this.eggs = paint(scene, `${name}-egg`, '#e9dcc2', 0.3);
    for (const at of NEST.eggs) {
      const egg = CreateSphere('egg', { diameter: NEST.egg * 2, segments: 24 }, scene);
      egg.scaling.set(0.86, 0.86, 1.08);
      egg.position.set(at.x, at.y, at.z);
      kit.add(this.eggs, egg);
    }
    kit.finish();
  }

  private joint(parent: TransformNode, name: string, at: Point): TransformNode {
    const node = new TransformNode(name, this.scene);
    node.parent = parent;
    node.position.set(...at);
    return node;
  }

  /** A flat blade pointing backwards, turned by `turn` and tipped up by `lift`, with an ember at its end. */
  private feather(kit: Kit, material: StandardMaterial, at: Point, long: number, wide: number, turn: number, lift: number): void {
    const end = (z: number, w: number, t: number): Point[] => [[-w, -t, z], [w, -t, z], [w, t, z], [-w, t, z]];
    const [neck, tip] = [long * 0.8, long];
    for (const [paint_, mesh] of [
      [material, block(this.scene, 'feather', end(0, wide * 0.7, 3), end(-neck, wide, 1.6))],
      [this.embers, block(this.scene, 'ember', end(-neck, wide, 1.6), end(-tip, wide * 0.12, 0.6))],
    ] as [StandardMaterial, Mesh][]) {
      mesh.position.set(...at);
      mesh.rotation.set(lift, turn, 0);
      kit.add(paint_, mesh);
    }
  }

  /** One length of a wing: the bone and flesh of it, and the feathers that trail behind. */
  private arm(node: TransformNode, flesh: StandardMaterial, quill: StandardMaterial, side: number, long: number, thick: [number, number], feathers: [number, number], count: number, turn: number): void {
    const kit = new Kit(this.scene, node);
    const end = (x: number, t: number): Point[] => [[x, -t * 0.4, t * 1.5], [x, t * 0.5, t * 1.1], [x, t * 0.3, -t * 2.4], [x, -t * 0.3, -t * 2.4]];
    kit.add(flesh, block(this.scene, 'arm', end(0, thick[0]), end(side * (long + 6), thick[1])));
    for (let i = 0; i < count; i++) {
      const along = (i + 0.5) / count;
      this.feather(kit, quill, [side * along * long, -2 + (i % 2) * 4, -20], feathers[0] + (feathers[1] - feathers[0]) * along, (long / count) * 0.62, -side * (turn + along * 0.05), 0);
      // Shorter ones over the top hide where they grow from.
      this.feather(kit, flesh, [side * along * long, 9, 6], feathers[0] * 0.45, (long / count) * 0.6, -side * turn, 0.03);
    }
    kit.finish();
  }

  /** Beams and spars of ships that came too close, woven round and round. */
  private weave(kit: Kit, noise: BaseTexture): Surface[] {
    const roll = createRng(71);
    return ['#6a5a4a', '#565d66', '#7a4a38'].map((colour, shade) => {
      const spar = paint(this.scene, `${this.bird.id}-spar-${shade}`, colour, 0.2);
      spar.emissiveColor = Color3.FromHexString(colour).scale(0.14);
      for (let i = 0; i < 95; i++) {
        const angle = roll() * Math.PI * 2;
        const out = NEST.radius + (roll() - 0.5) * NEST.tube * 1.5;
        const up = (roll() - 0.5) * NEST.tube * 1.7;
        const thick = 7 + roll() ** 2 * 24;
        const mesh = CreateBox('spar', { width: 170 + roll() * 260, height: thick, depth: thick * (0.6 + roll()) }, this.scene);
        mesh.position.set(Math.cos(angle) * out, Math.sin(angle) * out, up);
        mesh.rotation.set((roll() - 0.5) * 0.4, (roll() - 0.5) * 0.55, angle + Math.PI / 2 + (roll() - 0.5) * 0.7);
        kit.add(spar, mesh);
      }
      return new Surface(spar, 'wreck', noise);
    });
  }

  draw(frame: Frame, time: number, seconds: number): void {
    const { bird } = this;
    const nest = frame.offsetTo(bird.nest.position);
    this.nest.position.set(nest.x, nest.y, nest.z);
    const warmth = 0.1 + 0.07 * Math.sin(time * 1.4);
    this.eggs.emissiveColor.set(warmth * 1.5, warmth * 1.05, warmth * 0.7);

    const at = frame.offsetOf(bird);
    this.root.position.set(at.x, at.y, at.z);
    const wanted = bird.stunnedFor > 0 ? { ...POSES.circling, beat: 0 } : POSES[bird.mode];
    for (const key of ['raise', 'sweep', 'beat', 'rate', 'claws'] as const) this.pose[key] = approach(this.pose[key], wanted[key], bird.mode === 'winding' ? 0.22 : 0.35, seconds);
    this.phase += this.pose.rate * seconds;
    this.lean(bird.heading, seconds);

    const { raise, sweep, beat, claws } = this.pose;
    for (const { side, joints } of this.wings) {
      joints.forEach((joint, i) => {
        // Each part of the wing follows a little after the one before it.
        const flap = raise * (i === 0 ? 1 : 0.35) + beat * (1 + i * 0.25) * Math.sin(this.phase - i * 0.75) - (i > 0 ? 0.13 : 0);
        joint.rotation.set(0, side * sweep * (i === 0 ? 0.75 : 0.45), side * flap);
      });
    }
    for (const leg of this.legs) leg.rotation.x = 1.15 - claws * 1.9;
    const fury = bird.hunting ? 1 : 0.6;
    this.embers.emissiveColor.set(1, 0.52, 0.22).scaleToRef(fury * (0.85 + 0.15 * Math.sin(time * 3.1)), this.embers.emissiveColor);
  }

  /** Points it the way it is going, and banks it into its turns. */
  private lean(heading: Vec3, seconds: number): void {
    const facing = lookRotation(heading);
    const right = rotate(facing, vec(1, 0, 0));
    const turning = seconds > 0 ? dot(scale(sub(heading, this.heading), 1 / seconds), right) : 0;
    this.heading = heading;
    this.bank = approach(this.bank, clamp(-turning * 1.6, -1.1, 1.1), 0.5, seconds);
    const { x, y, z, w } = mul(facing, fromRotationVector(vec(0, 0, this.bank)));
    this.root.rotationQuaternion!.set(x, y, z, w);
  }
}
