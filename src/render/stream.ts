import { Constants } from '@babylonjs/core/Engines/constants';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { type Vec3, length, lookRotation, sub } from '../sim/math';
import { STREAM } from '../sim/stars';
import { glow } from './models';

const BLOBS = 9;

/** The fire that a machine draws out of a star. Lies along +Z of its own node, from the middle of the star to the machine. */
export class StreamModel {
  readonly root: TransformNode;
  private readonly foot: TransformNode;
  private readonly blobs: TransformNode[];
  private readonly long: number;
  private readonly starRadius: number;
  private shown = 1;

  constructor(scene: Scene, from: Vec3, to: Vec3, starRadius: number, colour: string) {
    this.root = new TransformNode('stream', scene);
    const { x, y, z, w } = lookRotation(sub(to, from));
    this.root.rotationQuaternion = new Quaternion(x, y, z, w);
    this.long = length(sub(to, from)) - 235;
    this.starRadius = starRadius;
    const tint = Color3.FromHexString(colour);
    const air = (name: string, light: number) => {
      const material = glow(scene, `stream-${name}`, tint.scale(light).toHexString());
      material.alpha = 0.99;
      material.alphaMode = Constants.ALPHA_ADD;
      material.disableDepthWrite = true;
      return material;
    };
    const tube = (name: string, near: number, far: number, tall: number, material: ReturnType<typeof glow>): TransformNode => {
      const mesh = CreateCylinder(`stream-${name}`, { diameterTop: far * 2, diameterBottom: near * 2, height: tall, tessellation: 24, cap: 0 }, scene);
      // It stands on the star, and points away from it.
      mesh.rotation.x = Math.PI / 2;
      mesh.position.z = tall / 2;
      mesh.bakeCurrentTransformIntoVertices();
      mesh.material = material;
      mesh.parent = this.root;
      return mesh;
    };
    tube('core', STREAM.wide * 0.5, STREAM.wide * 0.42, this.long, glow(scene, 'stream-core', Color3.Lerp(tint, Color3.White(), 0.65).toHexString()));
    tube('haze', STREAM.wide * 1.3, STREAM.wide * 0.95, this.long, air('haze', 0.34));
    tube('glare', STREAM.wide * 2.6, STREAM.wide * 1.2, this.long, air('glare', 0.12));
    // Where it leaves, the surface of the star is pulled up into a peak.
    this.foot = new TransformNode('stream-foot', scene);
    this.foot.parent = this.root;
    for (const [wide, tall, light] of [[0.5, 0.26, 0.16], [0.38, 0.4, 0.16], [0.28, 0.58, 0.18], [0.19, 0.8, 0.2], [0.12, 1, 0.24]] as const) {
      tube('foot', starRadius * wide, STREAM.wide, starRadius * tall * 0.55, air(`foot-${tall}`, light)).parent = this.foot;
    }
    const bright = air('blob', 0.5);
    this.blobs = Array.from({ length: BLOBS }, () => {
      const blob = CreateSphere('stream-blob', { diameter: STREAM.wide * 2.1, segments: 12 }, scene);
      blob.material = bright;
      blob.parent = this.root;
      return blob;
    });
  }

  /** `left` is how much there is of the star. When the machine stops, the stream falls back over a few seconds. */
  draw(time: number, seconds: number, left: number, runs: boolean): void {
    this.shown = Math.max(0, Math.min(1, this.shown + (runs ? seconds : -seconds) / 5));
    this.root.setEnabled(this.shown > 0);
    if (this.shown <= 0) return;
    this.root.scaling.set(this.shown, this.shown, 1);
    const surface = this.starRadius * left;
    this.foot.position.z = surface * 0.955;
    this.foot.scaling.set(left, left, left);
    this.blobs.forEach((blob, i) => {
      const along = (time * 0.09 + i / BLOBS) % 1;
      blob.position.z = surface + (this.long - surface) * along;
      const beat = 0.8 + 0.25 * Math.sin(time * 2 + i * 1.7);
      blob.scaling.set(beat, beat, 3.4);
    });
  }
}
