import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { type Vec3, vec } from '../../sim/math';
import { Kit, ORIGIN } from './kit';
import type { RacePaints } from './shaders';

const DARK = '#23242c';
const GLASS = '#10202c';

/** Where the engines are: to the side, up, and how big. */
const ENGINES: [number, number, number][] = [[1.95, 0.05, 0.62], [-1.95, 0.05, 0.62]];

/** One racer: two long prongs with the pilot between them, and a wing at the back. About 9 m long, nose towards +Z. */
export class RacerModel {
  readonly root: TransformNode;
  private readonly flames: Mesh;
  private readonly flame: ShaderMaterial;
  private readonly nozzle: ShaderMaterial;
  /** The painted panels, and everything else. */
  private readonly body: [Mesh, ShaderMaterial][];

  constructor(scene: Scene, paints: RacePaints, paint: ShaderMaterial, skin: ShaderMaterial, colour: string, trim: string) {
    this.root = new TransformNode('racer', scene);
    this.root.rotationQuaternion = Quaternion.Identity();
    const kit = new Kit();
    const shell = new Kit();
    for (const side of [-1, 1]) {
      // The prongs, with a stripe along each and a mouth for air.
      shell.loft(ORIGIN, side * 1.95, [[-3.9, 0.62, 0.42, 0.05], [-2.2, 0.86, 0.56, 0.08], [0.8, 0.74, 0.46, 0], [3.6, 0.42, 0.26, -0.12], [5.1, 0.1, 0.07, -0.2]], colour);
      kit.loft(ORIGIN, side * 1.95, [[-1.9, 0.3, 0.12, 0.6], [0.8, 0.26, 0.1, 0.44], [3.5, 0.12, 0.06, 0.14]], trim, 0.55);
      kit.loft(ORIGIN, side * 2.62, [[-2.6, 0.24, 0.3, 0.02], [0.4, 0.26, 0.28, -0.02], [1.1, 0.16, 0.18, -0.02]], DARK);
      // Arms to the body, and a fin on each side.
      kit.box(ORIGIN, [side * 1.05, -0.12, -0.9], [1.3, 0.22, 2.1], DARK);
      kit.box(ORIGIN, [side * 0.95, -0.1, 1.5], [1.4, 0.14, 0.5], DARK);
      shell.face([vec(side * 2.3, 0.4, -3.9), vec(side * 2.75, 1.75, -4.7), vec(side * 2.75, 1.75, -3.7), vec(side * 2.35, 0.5, -1.9)], colour);
      kit.face([vec(side * 2.72, 1.6, -4.72), vec(side * 2.8, 1.86, -4.86), vec(side * 2.8, 1.86, -3.62), vec(side * 2.72, 1.6, -3.5)], trim, 1);
      kit.loft(ORIGIN, side * 1.95, [[-4.35, 0.5, 0.36, 0.05], [-3.8, 0.66, 0.46, 0.05]], DARK);
    }
    // The body, the seat and the canopy.
    shell.loft(ORIGIN, 0, [[-3.5, 0.5, 0.3, 0.12], [-2, 0.78, 0.5, 0.16], [0.6, 0.72, 0.42, 0.1], [2.6, 0.4, 0.24, 0], [3.5, 0.1, 0.08, -0.08]], colour);
    kit.loft(ORIGIN, 0, [[-1.6, 0.34, 0.2, 0.72], [-0.6, 0.46, 0.32, 0.66], [0.7, 0.4, 0.26, 0.5], [1.7, 0.12, 0.08, 0.3]], GLASS);
    kit.loft(ORIGIN, 0, [[-3.4, 0.1, 0.34, 0.75], [-1.5, 0.12, 0.2, 0.86]], trim, 0.4);
    // The wing, with a light along the back.
    shell.box(ORIGIN, [0, 1.52, -4.25], [5.3, 0.1, 0.95], colour);
    kit.box(ORIGIN, [0, 1.5, -4.78], [5.3, 0.14, 0.12], trim, 1);
    kit.box(ORIGIN, [0, 0.42, -3.5], [0.16, 1.1, 0.8], DARK);
    this.body = ([[kit, paint], [shell, skin]] as const).map(([part, material]) => {
      const mesh = part.build('racer-body', scene);
      mesh.material = material;
      mesh.parent = this.root;
      return [mesh, material];
    });

    const fire = new Kit();
    const nozzles = new Kit();
    for (const [x, y, r] of ENGINES) {
      // Two crossed sheets look round from anywhere behind.
      for (const [a, b] of [[1, 0], [0, 1]] as const) {
        fire.face([vec(x - r * a, y - r * b, -4.3), vec(x + r * a, y + r * b, -4.3), vec(x + r * a * 0.4, y + r * b * 0.4, -10), vec(x - r * a * 0.4, y - r * b * 0.4, -10)], trim, 1, [-1, 0, 1, 0, 1, 1, -1, 1]);
      }
      const rim = (i: number, size: number): Vec3 => vec(x + Math.cos((i / 12) * Math.PI * 2) * r * size, y + Math.sin((i / 12) * Math.PI * 2) * r * size * 0.8, -4.4);
      for (let i = 0; i < 12; i++) nozzles.face([vec(x, y, -4.4), rim(i, 1.25), rim(i + 1, 1.25)], trim, 1, [0, 0, 1, 0, 1, 0]);
    }
    this.nozzle = paints.glow('trail');
    const mouths = nozzles.build('racer-nozzles', scene);
    mouths.hasVertexAlpha = true;
    mouths.material = this.nozzle;
    mouths.parent = this.root;
    this.flame = paints.glow('flame');
    this.flames = fire.build('racer-flames', scene);
    this.flames.hasVertexAlpha = true;
    this.flames.material = this.flame;
    this.flames.parent = this.root;
  }

  /** Hides it, all but its outline. Null brings it back. */
  hide(outline: ShaderMaterial | null): void {
    for (const [mesh, material] of this.body) mesh.material = outline ?? material;
    this.flames.setEnabled(!outline);
  }

  /** 0 is idle, 1 is full speed, and boosting goes up to 2. */
  setThrust(level: number, flicker: number): void {
    this.flame.setFloat('strength', 0.4 + level * 0.8);
    this.nozzle.setFloat('strength', 0.7 + level * 0.7);
    const long = 0.25 + level * (0.75 + flicker * 0.12);
    this.flames.scaling.z = long;
    // Grows from the nozzle, not from the middle of the racer.
    this.flames.position.z = -4.3 * (1 - long);
  }
}
