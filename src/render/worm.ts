import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { approach, lerp, lookRotation, normalize, sub } from '../sim/math';
import { WORM, type Worm } from '../sim/worms';
import type { Frame } from './frame';
import { type Point, block, paint } from './models';
import { Kit } from './station';
import { Surface } from './surface';

const PETALS = 5;
const RIM = 88;
/** How far each jaw leans in when the mouth is shut, and out when it is wide open. */
const [SHUT, WIDE] = [0.66, -0.85];
const GAPE: Record<Worm['mode'], number> = { prowling: 0.08, hunting: 0.3, winding: 1, lunging: 0.9, passing: 0.25, holding: 0.12, leaving: 0 };

/** Armoured rings, one behind the other, hollow all the way down so that a ship can be inside. */
export class WormModel {
  readonly surfaces: Surface[];
  private readonly links: TransformNode[] = [];
  private readonly jaws: TransformNode[] = [];
  private readonly flesh: StandardMaterial;
  private gape = 0;

  constructor(private readonly scene: Scene, private readonly worm: Worm, noise: BaseTexture) {
    const name = worm.id;
    const hide = paint(scene, `${name}-hide`, '#7d5a48', 0.2);
    hide.emissiveColor = Color3.FromHexString('#7d5a48').scale(0.14);
    hide.backFaceCulling = false;
    const bone = paint(scene, `${name}-bone`, '#a8987a', 0.15);
    bone.emissiveColor = Color3.FromHexString('#a8987a').scale(0.12);
    this.flesh = paint(scene, `${name}-flesh`, '#8a2a18', 0.3);
    this.flesh.backFaceCulling = false;
    const rib = paint(scene, `${name}-rib`, '#4a120a', 0.5);
    rib.emissiveColor = Color3.FromHexString('#2a0a06');
    this.surfaces = [new Surface(hide, 'rock', noise)];

    const first = new TransformNode(`${name}-link`, scene);
    const kit = new Kit(scene, first);
    kit.add(hide, this.tube([[72, -36], [80, -30], [WORM.thick, 16], [WORM.thick - 3, 27], [74, 30], [66, 24]]));
    kit.add(this.flesh, this.tube([[WORM.throat + 6, -34], [WORM.throat, -8], [WORM.throat + 5, 12], [WORM.throat + 2, 30]]));
    const ring = CreateTorus('rib', { diameter: WORM.throat * 2, thickness: 9, tessellation: 28 }, scene);
    ring.rotation.x = Math.PI / 2;
    ring.position.z = -8;
    kit.add(rib, ring);
    for (const [angle, long] of [[-0.5, 34], [0, 58], [0.5, 34], [Math.PI, 24]] as const) kit.add(bone, this.spike([0, 0, 10], angle, WORM.thick - 6, long, 15, -0.75));
    kit.finish();
    this.links.push(first);
    for (let i = 1; i < WORM.links; i++) {
      const link = new TransformNode(`${name}-link-${i}`, scene);
      for (const child of first.getChildMeshes()) (child as Mesh).clone(`${child.name}-${i}`, link);
      this.links.push(link);
    }
    for (const link of this.links) link.rotationQuaternion = Quaternion.Identity();
    // Only the head has jaws, and rings of teeth down its throat.
    const throat = new Kit(scene, first);
    for (const [z, count, turned] of [[22, 16, 0], [-4, 14, 0.2], [-28, 12, 0.1]] as const) {
      for (let i = 0; i < count; i++) throat.add(bone, this.spike([0, 0, z], (i / count) * Math.PI * 2 + turned, WORM.throat + 4, -24, 9, 0.5));
    }
    throat.finish();
    for (let i = 0; i < PETALS; i++) {
      const spoke = new TransformNode(`${name}-spoke-${i}`, scene);
      spoke.parent = first;
      spoke.rotation.z = (i / PETALS) * Math.PI * 2;
      const jaw = new TransformNode(`${name}-jaw-${i}`, scene);
      jaw.parent = spoke;
      jaw.position.set(0, RIM, 22);
      this.jaws.push(jaw);
      const petal = new Kit(scene, jaw);
      const slab = (z: number, w: number, top: number, bottom: number): Point[] => [[-w, bottom, z], [w, bottom, z], [w * 0.8, top, z], [-w * 0.8, top, z]];
      petal.add(hide, block(scene, 'jaw', slab(-4, 62, 8, -8), slab(78, 46, 16, -5)));
      petal.add(hide, block(scene, 'jaw', slab(78, 46, 16, -5), slab(148, 6, 3, -4)));
      petal.add(this.flesh, block(scene, 'gum', slab(0, 54, -7, -13), slab(130, 14, -4, -8)));
      for (let row = 0; row < 5; row++) {
        const z = 18 + row * 27;
        const wide = 46 - row * 9;
        for (const x of row === 4 ? [0] : [-wide, -wide * 0.35, wide * 0.35, wide]) {
          const tooth = CreateCylinder('tooth', { height: 26 - row * 2, diameterTop: 0, diameterBottom: 9, tessellation: 6 }, scene);
          tooth.position.set(x, -20 + row, z);
          tooth.rotation.x = Math.PI - 0.35;
          petal.add(bone, tooth);
        }
      }
      petal.finish();
    }
  }

  /** A ring turned from an outline of [radius, distance along]. */
  private tube(outline: [number, number][]): Mesh {
    const mesh = CreateLathe('tube', { shape: outline.map(([r, y]) => new Vector3(r, y, 0)), tessellation: 28, closed: true, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    mesh.rotation.x = Math.PI / 2;
    return mesh;
  }

  /** Stands on a circle round the middle. Negative lengths point inwards; `lean` tips it forwards. */
  private spike(at: Point, angle: number, out: number, long: number, wide: number, lean: number): Mesh {
    const mesh = CreateCylinder('spike', { height: Math.abs(long), diameterTop: 0, diameterBottom: wide, tessellation: 6 }, this.scene);
    mesh.rotation.x = long < 0 ? Math.PI + lean : lean;
    mesh.position.y = long * 0.45;
    mesh.bakeCurrentTransformIntoVertices();
    mesh.position.y = out;
    mesh.bakeCurrentTransformIntoVertices();
    mesh.position.set(...at);
    mesh.rotation.z = angle;
    return mesh;
  }

  draw(frame: Frame, time: number, seconds: number): void {
    const { worm } = this;
    const points = worm.spine.map((p, i) => lerp(worm.previousSpine[i]!, p, frame.blend));
    this.links.forEach((link, i) => {
      const at = frame.offsetTo(points[i]!);
      link.position.set(at.x, at.y, at.z);
      const ahead = i === 0 ? worm.heading : normalize(sub(points[i - 1]!, points[i]!));
      const { x, y, z, w } = lookRotation(ahead);
      link.rotationQuaternion!.set(x, y, z, w);
      // Thins out towards the tail, and ripples as it goes.
      const along = i / (WORM.links - 1);
      const girth = (1 - Math.max(0, along - 0.45) ** 1.6 * 2.3) * (1 + 0.04 * Math.sin(time * 3 - i * 0.6));
      link.scaling.set(girth, girth, 1);
    });
    const wanted = worm.stunnedFor > 0 ? 0.4 : GAPE[worm.mode];
    this.gape = approach(this.gape, wanted, 0.25, seconds);
    const chew = worm.hunting ? 0.06 * Math.sin(time * 7) : 0.02 * Math.sin(time * 1.5);
    for (const jaw of this.jaws) jaw.rotation.x = SHUT + (WIDE - SHUT) * (this.gape + chew);
    const heat = 0.45 + 0.12 * Math.sin(time * 2.2);
    this.flesh.emissiveColor.set(heat, heat * 0.27, heat * 0.12);
  }
}
