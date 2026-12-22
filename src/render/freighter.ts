import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Freighter } from '../sim/freighters';
import { DOOR_TRAVEL, FREIGHTER_BODY, FREIGHTER_DOOR, unturn } from '../sim/hulls';
import { clamp, lookRotation, mul, slerp } from '../sim/math';
import type { Frame } from './frame';
import { glow, paint } from './models';
import { buildHull } from './station';
import { Surface } from './surface';

/** Seconds the cargo doors take to slide apart. */
const DOOR_TIME = 3;

/** A raider cargo ship: hull, sliding doors, engines and turrets that follow their target. */
export class FreighterModel {
  readonly surfaces: Surface[];
  private readonly root: TransformNode;
  private readonly doors: { mesh: Mesh; side: 1 | -1 }[];
  private readonly guns: TransformNode[];
  private readonly plumes: Mesh[];

  constructor(scene: Scene, private readonly freighter: Freighter, noise: BaseTexture) {
    const name = freighter.place.id;
    this.root = new TransformNode(name, scene);
    this.root.rotationQuaternion = Quaternion.Identity();
    const attach = (mesh: Mesh, material: StandardMaterial, parent = this.root): Mesh => {
      mesh.material = material;
      mesh.parent = parent;
      return mesh;
    };

    const { kit, surfaces } = buildHull(scene, this.root, { blocks: FREIGHTER_BODY, balls: [], berth: null }, '#8a6a58', noise);
    this.surfaces = surfaces;
    const red = glow(scene, `${name}-red`, '#ff4a34');
    const white = glow(scene, `${name}-white`, '#ffe6c4');
    const rust = paint(scene, `${name}-rust`, '#a8442c', 0.2);
    rust.emissiveColor = rust.diffuseColor.scale(0.14);
    // Lamps along the hold, a lit frame round the way in, and the raiders' colours outside.
    for (const x of [-50, 50]) for (let z = -230; z <= 40; z += 54) kit.box(white, [x, 57.4, z], [22, 1.2, 6]);
    for (const x of [-30, 30]) kit.box(white, [x, -57.6, -100], [2, 0.8, 300]);
    for (const y of [-56, 56]) kit.box(red, [0, y, -259], [174, 2.5, 2.5]);
    for (const x of [-86, 86]) kit.box(red, [x, 0, -259], [2.5, 112, 2.5]);
    for (const x of [-101, 101]) kit.box(rust, [x, 26, -20], [3, 22, 150]);
    kit.box(rust, [0, 70.6, 40], [150, 1.6, 26]);
    kit.box(white, [0, 122, 143.6], [84, 5, 1]);
    for (const x of [-46.6, 46.6]) kit.box(red, [x, 122, 124], [1.4, 5, 30]);
    kit.finish();

    const { at, half } = FREIGHTER_DOOR;
    const plated = paint(scene, `${name}-doors`, '#a8442c', 0.2);
    plated.emissiveColor = plated.diffuseColor.scale(0.2);
    this.surfaces.push(new Surface(plated, 'panel', noise));
    this.doors = ([1, -1] as const).map((side) => {
      const mesh = CreateBox(`${name}-door`, { width: half.x * 2 - 0.6, height: half.y * 2, depth: half.z * 2 }, scene);
      mesh.position.set(side * at.x, at.y, at.z);
      return { mesh: attach(mesh, plated), side };
    });

    const flame = glow(scene, `${name}-flame`, '#ff7a4c');
    flame.alphaMode = Constants.ALPHA_ADD;
    flame.alpha = 0.32;
    flame.backFaceCulling = false;
    this.plumes = [-130, 130].map((x) => {
      const plume = CreateCylinder(`${name}-plume`, { height: 1, diameterTop: 0, diameterBottom: 46, tessellation: 20 }, scene);
      plume.rotation.x = -Math.PI / 2;
      plume.position.z = -0.5;
      plume.bakeCurrentTransformIntoVertices();
      plume.position.set(x, 0, -266);
      return attach(plume, flame);
    });

    const metal = paint(scene, `${name}-gun`, '#4a4644', 0.35);
    metal.emissiveColor = metal.diffuseColor.scale(0.2);
    this.guns = freighter.guns.map(({ id, mount, up }) => {
      const base = CreateCylinder(`${name}-gun-base`, { diameter: 20, height: 5, tessellation: 16 }, scene);
      base.position.set(mount.x, mount.y + up * 2, mount.z);
      attach(base, metal);
      const head = new TransformNode(id, scene);
      head.parent = this.root;
      head.position.set(mount.x, mount.y + up * 9, mount.z);
      head.rotationQuaternion = Quaternion.Identity();
      attach(CreateSphere(`${name}-gun-head`, { diameter: 14, segments: 12 }, scene), metal, head);
      for (const x of [-3, 3]) {
        const barrel = CreateBox(`${name}-barrel`, { width: 1.8, height: 1.8, depth: 18 }, scene);
        barrel.position.set(x, 0, 11);
        attach(barrel, metal, head);
      }
      const eye = CreateBox(`${name}-gun-eye`, { width: 3, height: 2, depth: 2 }, scene);
      eye.position.set(0, 4, 6);
      attach(eye, red, head);
      return head;
    });
  }

  draw(frame: Frame, time: number): void {
    const { place, previousPosition, previousOrientation, openFor, speed, guns } = this.freighter;
    const at = frame.offsetOf({ position: place.position, previousPosition });
    this.root.position.set(at.x, at.y, at.z);
    const q = slerp(previousOrientation, place.orientation, frame.blend);
    this.root.rotationQuaternion!.set(q.x, q.y, q.z, q.w);
    const slide = clamp(openFor / DOOR_TIME, 0, 1) * DOOR_TRAVEL;
    for (const { mesh, side } of this.doors) mesh.position.x = side * (FREIGHTER_DOOR.at.x + slide);
    this.plumes.forEach((plume, i) => {
      plume.setEnabled(speed > 1);
      plume.scaling.set(1, 1, speed * (2.4 + 0.2 * Math.sin(time * 37 + i)));
    });
    this.guns.forEach((head, i) => {
      const gun = guns[i]!;
      head.setEnabled(gun.alive);
      const turn = mul(unturn(place.orientation), lookRotation(gun.aim));
      head.rotationQuaternion!.set(turn.x, turn.y, turn.z, turn.w);
    });
  }
}
