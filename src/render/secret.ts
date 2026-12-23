import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { distance } from '../sim/math';
import type { Secret } from '../sim/secrets';
import type { Frame } from './frame';
import { glow, paint } from './models';

/** A small thing drifting where nobody goes, with a lamp that blinks. */
export class SecretModel {
  private readonly root: TransformNode;
  private readonly lamp: Mesh;

  constructor(scene: Scene, private readonly secret: Secret) {
    const { id, look } = secret.def;
    this.root = new TransformNode(id, scene);
    const body = paint(scene, `${id}-body`, { pod: '#c9ced4', chest: '#8a6a3c', statue: '#a59f8f', buoy: '#c2482e', duck: '#ffd21f' }[look], 0.3);
    const light = glow(scene, `${id}-lamp`, '#ffe08a');
    const add = (mesh: Mesh, material = body, x = 0, y = 0, z = 0): Mesh => {
      mesh.material = material;
      mesh.parent = this.root;
      mesh.position.set(x, y, z);
      return mesh;
    };
    const box = (width: number, height: number, depth: number): Mesh => CreateBox(id, { width, height, depth }, scene);
    const tube = (height: number, diameterTop: number, diameterBottom = diameterTop, tessellation = 14): Mesh => CreateCylinder(id, { height, diameterTop, diameterBottom, tessellation }, scene);
    if (look === 'pod') {
      add(CreateSphere(id, { diameter: 26, segments: 12 }, scene)).scaling.z = 1.5;
      add(CreateTorus(id, { diameter: 27, thickness: 2.4, tessellation: 28 }, scene)).rotation.x = Math.PI / 2;
      for (const side of [1, -1]) add(box(30, 1, 12), undefined, side * 28);
    } else if (look === 'chest') {
      add(box(30, 16, 20));
      add(tube(30, 20)).rotation.z = Math.PI / 2;
      this.root.getChildMeshes()[1]!.position.y = 8;
      for (const x of [-10, 10]) add(box(2.5, 27, 21.5), undefined, x, 4);
    } else if (look === 'statue') {
      add(tube(8, 26, 30, 6), undefined, 0, -24);
      add(tube(30, 9, 18, 8), undefined, 0, -5);
      add(CreateSphere(id, { diameter: 12, segments: 8 }, scene), undefined, 0, 15);
      for (const side of [1, -1]) add(box(3.5, 24, 5), undefined, side * 11, 8).rotation.z = side * -0.7;
    } else if (look === 'duck') {
      // Nobody has ever said why it is the size of a house.
      const orange = paint(scene, `${id}-beak`, '#f07a1c', 0.4);
      const black = paint(scene, `${id}-eye`, '#14141a', 0.8);
      body.emissiveColor = body.diffuseColor.scale(0.1);
      const ball = (material: typeof body, at: [number, number, number], size: [number, number, number]): void => {
        add(CreateSphere(id, { diameter: 1, segments: 14 }, scene), material, ...at).scaling.set(...size);
      };
      ball(body, [0, 0, 0], [30, 23, 42]);
      ball(body, [0, 20, 12], [23, 22, 23]);
      ball(body, [0, 9, -20], [14, 12, 17]);
      ball(orange, [0, 18, 26], [12, 4.5, 12]);
      for (const side of [1, -1]) {
        ball(body, [side * 14, 2, -3], [7, 14, 25]);
        ball(black, [side * 7.5, 23.5, 20.5], [3.4, 4.4, 3.4]);
      }
    } else {
      add(tube(16, 26));
      add(tube(26, 4, 14), undefined, 0, 20);
      add(CreateTorus(id, { diameter: 30, thickness: 6, tessellation: 24 }, scene), undefined, 0, -4);
    }
    this.lamp = add(CreateSphere(id, { diameter: 5, segments: 8 }, scene), light, 0, look === 'buoy' ? 35 : look === 'statue' ? 24 : look === 'duck' ? 34 : 19);
  }

  draw({ position }: Frame, time: number): void {
    const { secret } = this;
    // Too small to see from far away, so why draw it.
    // The duck stays where it is, whoever finds it.
    const near = (!secret.found || secret.def.look === 'duck') && distance(secret.position, position) < 5000;
    this.root.setEnabled(near);
    if (!near) return;
    this.root.position.set(secret.position.x - position.x, secret.position.y - position.y, secret.position.z - position.z);
    this.root.rotation.set(Math.sin(time * 0.13) * 0.3, time * 0.12, Math.cos(time * 0.1) * 0.2);
    this.lamp.scaling.setAll(time % 2 < 0.35 ? 2.2 : 0.6);
  }
}
