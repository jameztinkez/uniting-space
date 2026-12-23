import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { type Armed, GUN_HEIGHT } from '../sim/guns';
import { unturn } from '../sim/hulls';
import { lookRotation, mul } from '../sim/math';

/** Turrets on something bigger, each following its target until it is shot away. */
export class GunModels {
  private readonly heads: TransformNode[];

  constructor(scene: Scene, root: TransformNode, private readonly armed: Armed, metal: StandardMaterial, light: StandardMaterial) {
    const attach = (mesh: Mesh, material: StandardMaterial, parent: TransformNode): void => {
      mesh.material = material;
      mesh.parent = parent;
    };
    this.heads = armed.guns.map(({ id, mount, up, part }) => {
      const upwards = new Vector3(up.x, up.y, up.z);
      const foot = new Vector3(mount.x, mount.y, mount.z);
      const base = CreateCylinder(`${root.name}-gun-base`, { diameter: 20, height: 5, tessellation: 16 }, scene);
      base.position.copyFrom(foot.add(upwards.scale(2)));
      base.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.Up(), upwards, new Quaternion());
      attach(base, metal, root);
      const head = new TransformNode(id, scene);
      head.parent = root;
      head.position.copyFrom(foot.add(upwards.scale(GUN_HEIGHT)));
      head.rotationQuaternion = Quaternion.Identity();
      attach(CreateSphere(`${root.name}-gun-head`, { diameter: part === 'eye' ? 17 : 14, segments: 12 }, scene), metal, head);
      if (part === 'eye') {
        const pupil = CreateSphere(`${root.name}-pupil`, { diameter: 11, segments: 12 }, scene);
        pupil.position.z = 5;
        attach(pupil, light, head);
        return head;
      }
      for (const x of [-3, 3]) {
        const barrel = CreateBox(`${root.name}-barrel`, { width: 1.8, height: 1.8, depth: 18 }, scene);
        barrel.position.set(x, 0, 11);
        attach(barrel, metal, head);
      }
      const eye = CreateBox(`${root.name}-gun-eye`, { width: 3, height: 2, depth: 2 }, scene);
      eye.position.set(0, 4, 6);
      attach(eye, light, head);
      return head;
    });
  }

  draw(): void {
    const { place, guns } = this.armed;
    this.heads.forEach((head, i) => {
      const gun = guns[i]!;
      head.setEnabled(gun.alive);
      const turn = mul(unturn(place.orientation), lookRotation(gun.aim));
      head.rotationQuaternion!.set(turn.x, turn.y, turn.z, turn.w);
    });
  }
}
