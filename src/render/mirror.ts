import { Constants } from '@babylonjs/core/Engines/constants';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { Material } from '@babylonjs/core/Materials/material';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Loadout } from '../sim/parts';
import { type Quat, type Vec3, conjugate, lookRotation, mul, rotate, sub } from '../sim/math';
import type { MirrorDef } from '../sim/system';
import { toVec } from '../sim/system';
import { glow, paint } from './models';
import { type PlayerShip, buildShip } from './ship-model';

/** From further away than this, nobody could tell whether they were in it. */
const SEEN_FROM = 5000;

/**
 * A sheet of glass with a frame. Drawing the whole scene again for each one would be far too slow, so the glass is clear
 * and a second ship flies behind it, always just where the reflection would be.
 */
export class MirrorModel {
  readonly root: TransformNode;
  readonly position: Vec3;
  private readonly facing: Quat;
  private readonly back: TransformNode;
  private readonly half: { x: number; y: number };
  private readonly light: PointLight;
  private ship: PlayerShip | null = null;

  constructor(private readonly scene: Scene, { id, position, towards, width, height }: MirrorDef, private readonly sun: PointLight, star: Vec3) {
    this.position = toVec(position);
    this.facing = lookRotation(toVec(towards));
    this.half = { x: width / 2, y: height / 2 };
    this.root = new TransformNode(id, scene);
    const { x, y, z, w } = this.facing;
    this.root.rotationQuaternion = new Quaternion(x, y, z, w);
    const silver = paint(scene, `${id}-frame`, '#d9dde6', 0.6);
    const thick = Math.max(16, Math.min(width, height) * 0.035);
    for (const [dx, dy, wide, tall] of [[0, height / 2, width + thick * 2, thick], [0, -height / 2, width + thick * 2, thick], [width / 2, 0, thick, height], [-width / 2, 0, thick, height]] as const) {
      const bar = CreateBox(`${id}-frame`, { width: wide, height: tall, depth: thick }, scene);
      bar.position.set(dx + Math.sign(dx) * (thick / 2), dy + Math.sign(dy) * (thick / 2), 0);
      bar.material = silver;
      bar.parent = this.root;
    }
    const shine = glow(scene, `${id}-glass`, '#26313f');
    shine.alpha = 0.5;
    shine.alphaMode = Constants.ALPHA_ADD;
    shine.backFaceCulling = false;
    shine.disableDepthWrite = true;
    shine.transparencyMode = Material.MATERIAL_ALPHABLEND;
    const glass = CreatePlane(`${id}-glass`, { width, height }, scene);
    glass.material = shine;
    glass.parent = this.root;
    // Everything in here is back to front.
    this.back = new TransformNode(`${id}-back`, scene);
    this.back.scaling.z = -1;
    this.back.parent = this.root;
    this.back.setEnabled(false);
    // The sun is reflected too, so the ship in the glass is lit on the side that shows.
    const { x: sx, y: sy, z: sz } = rotate(conjugate(this.facing), sub(star, this.position));
    this.light = new PointLight(`${id}-light`, new Vector3(sx, sy, sz), scene);
    this.light.parent = this.back;
    this.light.diffuse = sun.diffuse;
  }

  /** The ship has been given new parts, so the one in the glass needs them too. */
  refit(): void {
    const old = new Set<unknown>(this.ship?.root.getChildMeshes());
    this.sun.excludedMeshes = this.sun.excludedMeshes.filter((m) => !old.has(m));
    this.ship?.dispose();
    this.ship = null;
  }

  /** `eye` is where the camera is, and `shown` is false while there is no ship to see. */
  update(ship: Vec3, turned: Quat, eye: Vector3, loadout: Loadout, shown: boolean): void {
    const away = conjugate(this.facing);
    const at = rotate(away, sub(ship, this.position));
    // The camera flies with the ship, and is measured from it.
    const from = rotate(away, { x: eye.x - (this.position.x - ship.x), y: eye.y - (this.position.y - ship.y), z: eye.z - (this.position.z - ship.z) });
    const share = from.z / (from.z + at.z);
    const [x, y] = [from.x + (at.x - from.x) * share, from.y + (at.y - from.y) * share];
    const inView = shown && from.z * at.z > 0 && Math.abs(at.z) < SEEN_FROM && Math.abs(x) < this.half.x && Math.abs(y) < this.half.y;
    this.back.setEnabled(inView);
    if (!inView) return;
    if (!this.ship) {
      this.ship = buildShip(this.scene, loadout);
      this.ship.root.parent = this.back;
      this.ship.root.rotationQuaternion = Quaternion.Identity();
      // In front of the sky, with everything else that is solid.
      const meshes = this.ship.root.getChildMeshes();
      for (const mesh of meshes) mesh.renderingGroupId = 1;
      this.light.includedOnlyMeshes = meshes;
      this.sun.excludedMeshes = [...this.sun.excludedMeshes, ...meshes];
    }
    this.light.intensity = this.sun.intensity;
    this.ship.root.position.set(at.x, at.y, at.z);
    const q = mul(away, turned);
    this.ship.root.rotationQuaternion!.set(q.x, q.y, q.z, q.w);
  }
}
