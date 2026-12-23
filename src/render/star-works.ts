import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { StarDef } from '../sim/system';
import { paint } from './models';
import { Kit } from './station';

/** What people have built onto their star. Calls the result with the time to move it, in seconds. */
export const buildStarWorks = (scene: Scene, { look, radius: r }: Pick<StarDef, 'look' | 'radius'>, root: TransformNode): ((time: number) => void) | null => {
  /** Lit from inside by the star itself, and never quite dark. */
  const metal = (name: string, colour: string, own: number): ReturnType<typeof paint> => {
    const material = paint(scene, name, colour, 0.3);
    material.emissiveColor = material.diffuseColor.scale(own);
    return material;
  };
  const cylinder = (height: number, top: number, bottom: number, y: number, sides = 48) => {
    const mesh = CreateCylinder('part', { height: height * r, diameterTop: top * r * 2, diameterBottom: bottom * r * 2, tessellation: sides }, scene);
    mesh.position.y = y * r;
    return mesh;
  };

  if (look === 'lamp') {
    // The cap of a light bulb, with its thread, and a flex that goes off to nowhere.
    const kit = new Kit(scene, root);
    const [steel, dark] = [metal('cap', '#aab4bc', 0.2), metal('cap-dark', '#3a4148', 0.3)];
    kit.add(steel, cylinder(0.34, 0.66, 0.86, 1.02));
    kit.add(steel, cylinder(0.62, 0.62, 0.62, 1.48));
    for (let i = 0; i < 4; i++) {
      const thread = CreateTorus('thread', { diameter: r * 1.26, thickness: r * 0.1, tessellation: 48 }, scene);
      thread.position.y = r * (1.27 + i * 0.14);
      thread.rotation.z = 0.06;
      kit.add(steel, thread);
    }
    kit.add(dark, cylinder(0.2, 0.2, 0.56, 1.89));
    kit.add(dark, cylinder(4, 0.07, 0.07, 3.95, 12));
    kit.finish();
    return null;
  }

  if (look !== 'clockwork') return null;
  const [brass, copper] = [metal('brass', '#d9a441', 0.24), metal('copper', '#b5623a', 0.24)];
  /** A flat ring with teeth, lying round the star. */
  const gear = (material: typeof brass, across: number, teeth: number, wide: number): TransformNode => {
    const node = new TransformNode('gear', scene);
    node.parent = root;
    const kit = new Kit(scene, node);
    const band = CreateTorus('band', { diameter: r * 2 * across, thickness: r * wide, tessellation: 72 }, scene);
    band.scaling.y = 0.55;
    kit.add(material, band);
    for (let i = 0; i < teeth; i++) {
      const angle = (i / teeth) * Math.PI * 2;
      const tooth = CreateCylinder('tooth', { height: r * wide * 0.5, diameterTop: r * wide * 1.1, diameterBottom: r * wide * 1.1, tessellation: 4 }, scene);
      tooth.position.set(Math.cos(angle) * r * (across + wide * 0.55), 0, Math.sin(angle) * r * (across + wide * 0.55));
      tooth.rotation.y = Math.PI / 4 - angle;
      kit.add(material, tooth);
    }
    kit.finish();
    return node;
  };
  const wheels = [gear(brass, 1.34, 36, 0.13), gear(copper, 1.68, 48, 0.11), gear(brass, 2.02, 60, 0.12)];
  wheels[1]!.rotation.z = 0.5;
  wheels[2]!.rotation.x = -0.42;

  const key = new TransformNode('key', scene);
  key.parent = root;
  const kit = new Kit(scene, key);
  kit.add(brass, cylinder(1.1, 0.1, 0.1, 1.5, 20));
  kit.add(copper, cylinder(0.16, 0.2, 0.2, 1.06, 20));
  for (const side of [1, -1]) {
    const loop = CreateTorus('loop', { diameter: r * 0.78, thickness: r * 0.17, tessellation: 36 }, scene);
    loop.rotation.x = Math.PI / 2;
    loop.position.set(side * r * 0.42, r * 2.32, 0);
    kit.add(brass, loop);
  }
  kit.finish();
  /** Moves in steps, as clockwork does: still for most of each second, then on by one tooth. */
  const ticking = (time: number): number => Math.floor(time) + Math.min(1, (time % 1) * 5) ** 2;
  return (time) => {
    wheels[0]!.rotation.y = (ticking(time) * Math.PI * 2) / 36;
    wheels[1]!.rotation.y = -(ticking(time * 0.5) * Math.PI * 2) / 48;
    wheels[2]!.rotation.y = (ticking(time * 0.25) * Math.PI * 2) / 60;
    key.rotation.y = -time * 0.12;
  };
};
