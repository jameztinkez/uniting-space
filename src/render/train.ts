import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import { add, scale, sub } from '../sim/math';
import { type Train, alongTrack, carsOf } from '../sim/trains';
import type { Frame } from './frame';
import { glow, paint } from './models';
import { Kit } from './station';
import type { Surface } from './surface';

type Size = [number, number, number];
const SLEEPERS = 130;
const GAUGE = 34;

/** A wooden engine pulling painted trucks, and the track it runs on. */
export class TrainModel {
  readonly surfaces: Surface[] = [];
  private readonly track: TransformNode;
  private readonly cars: TransformNode[];
  private readonly puffs: Mesh[];

  constructor(private readonly scene: Scene, private readonly train: Train, _noise: BaseTexture) {
    const name = train.def.id;
    const colour = (key: string, hex: string, light = 0.38): StandardMaterial => {
      const material = paint(scene, `${name}-${key}`, hex, 0.25);
      material.emissiveColor = material.diffuseColor.scale(light);
      return material;
    };
    const [red, blue, yellow, green] = [colour('red', '#cf3226'), colour('blue', '#2a66bd'), colour('yellow', '#f0bc2c'), colour('green', '#2f9a4c')];
    const [wood, dark, steel, cream] = [colour('wood', '#c08d54'), colour('dark', '#33272a'), colour('steel', '#aab2ba', 0.38), colour('cream', '#efe6d0')];
    const lamp = glow(scene, `${name}-lamp`, '#fff0b0');

    this.track = new TransformNode(`${name}-track`, scene);
    // Laid as short straight pieces, like the sort that clips together.
    const pieces = Math.max(48, Math.round((Math.PI * 2 * train.def.radius) / 620));
    const long = (Math.PI * 2 * train.def.radius) / pieces;
    const rail = CreateBox(`${name}-rail`, { width: 9, height: 16, depth: long * 1.012 }, scene);
    const sleeper = CreateBox(`${name}-sleeper`, { width: 128, height: 11, depth: 34 }, scene);
    rail.material = steel;
    sleeper.material = wood;
    const lay = (mesh: Mesh, count: number, across: number, down: number): void => {
      mesh.parent = this.track;
      mesh.thinInstanceAdd(Array.from({ length: count }, (_, i) => {
        const { position, orientation: q } = alongTrack(train, (i / count) * Math.PI * 2);
        const out = scale(sub(position, train.centre), 1 / train.def.radius);
        const at = add(sub(position, train.centre), add(scale(out, across), scale(train.up, down)));
        return Matrix.Compose(Vector3.One(), new Quaternion(q.x, q.y, q.z, q.w), new Vector3(at.x, at.y, at.z));
      }));
      mesh.alwaysSelectAsActiveMesh = true;
    };
    lay(rail, pieces, GAUGE, -72);
    const other = rail.clone(`${name}-rail-2`);
    lay(other, pieces, -GAUGE, -72);
    lay(sleeper, Math.round((Math.PI * 2 * train.def.radius) / SLEEPERS), 0, -84);

    const wheels = (kit: Kit, of: StandardMaterial, spots: number[], across: number): void => {
      for (const z of spots) for (const x of [-46, 46]) {
        kit.add(of, this.post([x, -62 + across / 2, z], across, 11, 'x'));
        kit.add(cream, this.post([x + Math.sign(x) * 6, -62 + across / 2, z], across * 0.3, 4, 'x'));
      }
    };
    this.cars = Array.from({ length: train.def.trucks + 1 }, (_, i) => {
      const node = new TransformNode(`${name}-car-${i}`, scene);
      node.rotationQuaternion = Quaternion.Identity();
      const kit = new Kit(scene, node);
      if (i === 0) {
        kit.box(red, [0, -24, 0], [84, 26, 226]);
        kit.add(green, this.post([0, 22, 30], 74, 150, 'z'));
        kit.add(yellow, this.post([0, 22, 106], 78, 12, 'z'));
        for (const z of [-12, 34, 78]) kit.add(yellow, this.post([0, 22, z], 77, 6, 'z'));
        kit.add(dark, this.post([0, 74, 76], 22, 46, 'y'));
        kit.add(red, this.post([0, 102, 76], 40, 16, 'y'));
        kit.add(yellow, this.ball([0, 60, 26], 34));
        kit.box(red, [0, 34, -76], [88, 92, 66]);
        kit.box(blue, [0, 86, -76], [106, 14, 88]);
        for (const x of [-44.6, 44.6]) kit.box(lamp, [x, 48, -76], [1, 34, 34]);
        kit.box(lamp, [0, 48, -42.6], [40, 24, 1]);
        kit.add(lamp, this.ball([0, 22, 113], 26));
        kit.box(yellow, [0, -44, 118], [92, 14, 14]);
        wheels(kit, dark, [70, 10, -62], 54);
      } else {
        const body = [blue, yellow, red, green][(i - 1) % 4]!;
        kit.box(body, [0, -26, 0], [88, 22, 206]);
        for (const x of [-41, 41]) kit.box(body, [x, 2, 0], [8, 40, 206]);
        for (const z of [-99, 99]) kit.box(body, [0, 2, z], [88, 40, 8]);
        kit.box(dark, [0, -38, 118], [10, 10, 60]);
        wheels(kit, dark, [62, -62], 40);
        // A load of bricks, balls, one big parcel, or skittles.
        if (i % 4 === 1) for (const [x, y, z, m] of [[-18, 8, 50, red], [18, 8, 44, yellow], [0, 8, 0, green], [-16, 8, -52, yellow], [18, 8, -50, red], [0, 46, 44, blue], [2, 46, -50, green]] as const) kit.box(m, [x, y, z], [36, 38, 40]);
        else if (i % 4 === 2) for (const [x, y, z, m] of [[-16, 14, 60, red], [18, 14, 34, blue], [-14, 14, 0, green], [16, 14, -30, red], [-12, 14, -64, blue], [2, 42, 40, green], [4, 42, -34, yellow]] as const) kit.add(m, this.ball([x, y, z], 40));
        else if (i % 4 === 3) {
          kit.box(cream, [0, 26, 0], [70, 80, 130]);
          kit.box(green, [0, 26, 0], [72, 82, 16]);
          kit.box(green, [0, 26, 0], [16, 82, 132]);
          for (const x of [-14, 14]) kit.add(green, this.ball([x, 74, 0], 28));
        } else for (const z of [60, 20, -20, -60]) for (const x of [-18, 18]) {
          kit.add(cream, this.post([x, 26, z], 24, 72, 'y', 14));
          kit.add(red, this.ball([x, 66, z], 19));
        }
      }
      kit.finish();
      return node;
    });

    const smoke = paint(scene, `${name}-smoke`, '#f4f1ea', 0);
    smoke.emissiveColor = smoke.diffuseColor.scale(0.45);
    this.puffs = Array.from({ length: 7 }, (_, i) => {
      const puff = CreateSphere(`${name}-puff-${i}`, { diameter: 1, segments: 8 }, scene);
      puff.material = smoke;
      puff.parent = this.track;
      return puff;
    });
  }

  private ball(at: Size, across: number): Mesh {
    const mesh = CreateSphere('ball', { diameter: across, segments: 12 }, this.scene);
    mesh.position.set(...at);
    return mesh;
  }

  /** Turned on a lathe, lying along one axis. */
  private post(at: Size, across: number, tall: number, axis: 'x' | 'y' | 'z', top = across): Mesh {
    const mesh = CreateCylinder('post', { diameterTop: top, diameterBottom: across, height: tall, tessellation: 20 }, this.scene);
    if (axis === 'x') mesh.rotation.z = Math.PI / 2;
    if (axis === 'z') mesh.rotation.x = Math.PI / 2;
    mesh.position.set(...at);
    return mesh;
  }

  draw(frame: Frame, time: number): void {
    const { train } = this;
    const middle = frame.offsetTo(train.centre);
    this.track.position.set(middle.x, middle.y, middle.z);
    const angle = train.previousAngle + (train.angle - train.previousAngle) * frame.blend;
    carsOf(train, angle).forEach(({ position, orientation: q }, i) => {
      const at = frame.offsetTo(position);
      const car = this.cars[i]!;
      // It rattles a little, as wooden trains do.
      const bump = Math.sin(time * 9 + i * 2.1) * 0.9;
      car.position.set(at.x + train.up.x * bump, at.y + train.up.y * bump, at.z + train.up.z * bump);
      car.rotationQuaternion!.set(q.x, q.y, q.z, q.w);
    });
    // Puffs of cotton wool that hang where they were left.
    this.puffs.forEach((puff, i) => {
      const age = (time * 0.7 + i / this.puffs.length * 2.8) % 2.8;
      const { position, way } = alongTrack(train, angle - (age * 105) / train.def.radius);
      const from = add(sub(position, train.centre), add(scale(way, 76), scale(train.up, 112 + age * 34)));
      puff.position.set(from.x, from.y, from.z);
      puff.scaling.setAll(Math.max(0.01, 26 + age * 24) * (age > 2.3 ? (2.8 - age) * 2 : 1));
    });
  }
}
