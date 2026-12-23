import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { GATE, GATE_RING } from '../sim/hulls';
import type { Place } from '../sim/world';
import type { Frame } from './frame';
import { paint } from './models';
import { buildHull } from './station';
import { Surface } from './surface';

/** The writing still glows faintly on a gate that is shut. */
const ASLEEP = 0.08;

/** The stone round an ancient gate. Its wormhole is drawn like any other. */
export class GateModel {
  readonly surfaces: Surface[];
  private readonly root: TransformNode;

  constructor(scene: Scene, private readonly place: Place, noise: BaseTexture) {
    this.root = new TransformNode(place.id, scene);
    const { x, y, z, w } = place.orientation;
    this.root.rotationQuaternion = new Quaternion(x, y, z, w);
    const { kit, surfaces } = buildHull(scene, this.root, GATE, '#5f564c', noise, null, 'stone');
    // Clamps on the slant between the great blocks. They hug the ring, so nothing sticks out to catch a ship.
    const dark = paint(scene, `${place.id}-clamps`, '#463e36', 0.05);
    dark.emissiveColor = dark.diffuseColor.scale(0.12);
    for (let i = 0; i < 16; i++) {
      if (i % 4 === 0) continue;
      const angle = (i * Math.PI) / 8;
      const clamp = CreateBox('clamp', { width: GATE_RING.tube * 2 + 12, height: i % 2 ? 26 : 44, depth: GATE_RING.tube * 2 + 12 }, scene);
      clamp.rotation.z = angle;
      clamp.position.set(Math.cos(angle) * GATE_RING.radius, Math.sin(angle) * GATE_RING.radius, 0);
      kit.add(dark, clamp);
    }
    kit.finish();
    this.surfaces = [...surfaces, new Surface(dark, 'stone', noise)];
  }

  draw(frame: Frame, time: number): void {
    const { position, seal } = this.place;
    const at = frame.offsetTo(position);
    this.root.position.set(at.x, at.y, at.z);
    const open = seal ? seal.open : 1;
    for (const surface of this.surfaces) surface.lit = Math.max(ASLEEP + 0.03 * Math.sin(time * 0.9), Math.min(1, open * 1.6));
  }
}
