import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { HollowPlace } from '../sim/shell';
import { glow, paint } from './models';
import { Surface } from './surface';

/** How far the frame of a door stands out from the shell. */
const LIP = 90;

/** A Dyson sphere: plated outside, farmland inside, and framed doors between the two. */
export const buildSphere = (
  scene: Scene, place: HollowPlace, colour: string, light: string, noise: BaseTexture,
): { root: TransformNode; surfaces: Surface[] } => {
  const { id, radius, shell } = place;
  const root = new TransformNode(id, scene);

  const hull = paint(scene, `${id}-hull`, colour, 0.18);
  const outside = CreateSphere(`${id}-hull`, { diameter: radius * 2, segments: 96 }, scene);
  outside.material = hull;
  outside.parent = root;

  const land = glow(scene, `${id}-land`, '#ffffff');
  land.emissiveColor = Color3.Lerp(Color3.FromHexString(light), Color3.White(), 0.55);
  const inside = CreateSphere(`${id}-land`, { diameter: shell.inner * 2, segments: 96, sideOrientation: Mesh.BACKSIDE }, scene);
  inside.material = land;
  inside.parent = root;

  const frame = paint(scene, `${id}-frame`, '#6d6a66', 0.3);
  frame.backFaceCulling = false;
  frame.twoSidedLighting = true;
  frame.emissiveColor = Color3.FromHexString(light).scale(0.1);
  const lamp = glow(scene, `${id}-lamp`, '#ffb45e');
  for (const door of shell.doors) {
    const axis = new Vector3(door.axis.x, door.axis.y, door.axis.z);
    const turn = Quaternion.FromUnitVectorsToRef(Vector3.Up(), axis, new Quaternion());
    // The shell curves away from the rim, so measure along the axis to where the hole meets each surface.
    const at = (r: number): number => Math.sqrt(r * r - door.radius ** 2);
    const [near, far] = [at(shell.inner) - LIP, at(radius) + LIP];
    const attach = (mesh: Mesh, material: typeof frame, along: number): void => {
      mesh.material = material;
      mesh.parent = root;
      mesh.rotationQuaternion = turn.clone();
      mesh.position.copyFrom(axis.scale(along));
    };
    attach(CreateCylinder('doorway', { height: far - near, diameter: door.radius * 2, tessellation: 72, cap: Mesh.NO_CAP }, scene), frame, (near + far) / 2);
    for (const along of [near, far]) {
      attach(CreateTorus('door-frame', { diameter: door.radius * 2 + 90, thickness: 150, tessellation: 72 }, scene), frame, along);
      attach(CreateTorus('door-lights', { diameter: door.radius * 2 - 62, thickness: 14, tessellation: 72 }, scene), lamp, along);
    }
    attach(CreateTorus('door-lights', { diameter: door.radius * 2 - 6, thickness: 14, tessellation: 72 }, scene), lamp, (near + far) / 2);
  }
  return { root, surfaces: [new Surface(hull, 'hull', noise, shell.doors), new Surface(land, 'land', noise, shell.doors)] };
};
