import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { RING, RING_HULL } from '../sim/hulls';
import type { Ring } from '../sim/rings';
import type { Frame } from './frame';
import { GunModels } from './guns';
import { glow, paint } from './models';
import { buildHull } from './station';
import type { Surface } from './surface';

const MOODS = { friendly: { hull: '#8d9aa0', light: '#5dffb0' }, hostile: { hull: '#6d5552', light: '#ff4a34' } };
const COLLARS = 12;
const LAMPS = 24;

/** A robot ring: a plated body with collars, eyes on both faces, and lights running round the hole. */
export class RingModel {
  readonly surfaces: Surface[];
  private readonly root: TransformNode;
  private readonly runner: TransformNode;
  private readonly light: StandardMaterial;
  private readonly lit: Color3;
  private readonly guns: GunModels;

  constructor(scene: Scene, private readonly ring: Ring, noise: BaseTexture) {
    const { place, friendly } = ring;
    const name = place.id;
    const look = MOODS[friendly ? 'friendly' : 'hostile'];
    this.root = new TransformNode(name, scene);
    const { x, y, z, w } = place.orientation;
    this.root.rotationQuaternion = new Quaternion(x, y, z, w);
    const { kit, surfaces } = buildHull(scene, this.root, RING_HULL, look.hull, noise);
    this.surfaces = surfaces;
    this.light = glow(scene, `${name}-light`, look.light);
    this.lit = this.light.emissiveColor.clone();
    const dark = paint(scene, `${name}-dark`, '#35322f', 0.35);
    dark.emissiveColor = dark.diffuseColor.scale(0.2);

    for (let i = 0; i < COLLARS; i++) {
      const angle = (i * Math.PI * 2) / COLLARS;
      const collar = CreateTorus('collar', { diameter: RING.tube * 2 + 3, thickness: 9, tessellation: 28 }, scene);
      // Wrapped round the tube, so its own axis runs along the ring.
      collar.rotation.z = angle;
      collar.position.set(Math.cos(angle) * RING.radius, Math.sin(angle) * RING.radius, 0);
      kit.add(dark, collar);
    }
    kit.finish();

    this.runner = new TransformNode(`${name}-runner`, scene);
    this.runner.parent = this.root;
    const lamps = Array.from({ length: LAMPS }, (_, i) => {
      const angle = (i * Math.PI * 2) / LAMPS;
      const inner = RING.radius - RING.tube - 1;
      // Every third one is long, so the turning shows.
      const lamp = CreateBox('lamp', { width: 3, height: i % 3 ? 12 : 34, depth: 5 }, scene);
      lamp.rotation.z = angle;
      lamp.position.set(Math.cos(angle) * inner, Math.sin(angle) * inner, 0);
      return lamp;
    });
    const band = Mesh.MergeMeshes(lamps, true)!;
    band.name = `${name}-lamps`;
    band.material = this.light;
    band.parent = this.runner;
    this.guns = new GunModels(scene, this.root, ring, dark, this.light);
  }

  draw(frame: Frame, time: number): void {
    const { place, guns, friendly, firing, quietFor } = this.ring;
    const at = frame.offsetTo(place.position);
    this.root.position.set(at.x, at.y, at.z);
    const awake = guns.some((g) => g.alive);
    const busy = friendly ? quietFor < 1 : firing;
    this.runner.rotation.z = awake ? time * (friendly ? 0.25 : -0.4) : 0;
    this.light.emissiveColor.copyFrom(this.lit).scaleInPlace(awake ? (busy ? 0.75 + 0.25 * Math.sin(time * 14) : 0.8) : 0.06);
    this.guns.draw();
  }
}
