import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Derelict } from '../sim/derelicts';
import { DERELICT, DERELICT_CORE } from '../sim/hulls';
import { vec } from '../sim/math';
import { createRng } from '../sim/rng';
import type { Frame } from './frame';
import { GunModels } from './guns';
import { glow, paint } from './models';
import { buildHull } from './station';
import type { Gloom, Surface } from './surface';

const CORE_COLOUR = '#58e6c4';

const GLOOM: Gloom = {
  rooms: DERELICT.rooms!,
  lights: [
    { at: DERELICT_CORE.at, colour: vec(0.3, 1.1, 0.9), reach: 190, flicker: 0.12 },
    { at: vec(-70, 50, 46), colour: vec(0.95, 0.16, 0.1), reach: 75, flicker: 0.9 },
    { at: vec(80, 90, -286), colour: vec(0.95, 0.16, 0.1), reach: 75, flicker: 0.9 },
    { at: vec(470, -130, 640), colour: vec(1, 0.62, 0.28), reach: 80, flicker: 0.3 },
  ],
};

/** A giant wreck, dark inside but for its dying reactor and whatever the ship's lamp falls on. */
export class DerelictModel {
  readonly surfaces: Surface[];
  private readonly root: TransformNode;
  private readonly guns: GunModels;
  private readonly core: StandardMaterial;
  private readonly beacon: StandardMaterial;

  constructor(scene: Scene, private readonly derelict: Derelict, noise: BaseTexture) {
    const name = derelict.place.id;
    this.root = new TransformNode(name, scene);
    const { x, y, z, w } = derelict.place.orientation;
    this.root.rotationQuaternion = new Quaternion(x, y, z, w);
    const { kit, surfaces } = buildHull(scene, this.root, { ...DERELICT, balls: [] }, '#8d857c', noise, GLOOM);
    this.surfaces = surfaces;

    this.core = glow(scene, `${name}-core`, CORE_COLOUR);
    this.beacon = glow(scene, `${name}-beacon`, '#ff3a24');
    const red = glow(scene, `${name}-red`, '#d8301e');
    const amber = glow(scene, `${name}-amber`, '#ffb060');
    const scrap = paint(scene, `${name}-scrap`, '#5a5048', 0.2);
    const { at, radius } = DERELICT_CORE;
    const ball = CreateTorus('core', { diameter: radius * 1.3, thickness: radius * 0.62, tessellation: 32 }, scene);
    ball.position.set(at.x, at.y, at.z);
    kit.add(this.core, ball);
    for (const lift of [-34, 0, 34]) {
      const cage = CreateTorus('cage', { diameter: 2 * Math.sqrt(radius ** 2 - (lift * 0.7) ** 2), thickness: 7, tessellation: 40 }, scene);
      cage.position.set(at.x, at.y + lift, at.z);
      kit.add(scrap, cage);
    }
    // Emergency lamps over the doorways, one still lit in the captain's quarters, and a beacon nobody answered.
    kit.box(red, [-70, 58, 50.5], [70, 3, 2]);
    kit.box(red, [80, 98, -290.5], [70, 3, 2]);
    kit.box(amber, [470, -108, 640], [40, 2, 8]);
    kit.box(this.beacon, [38, 334, -840], [6, 8, 6]);
    kit.box(this.beacon, [470, -58, 580], [6, 6, 6]);

    // Pieces of her still hanging where she broke. Too small to matter to a ship.
    const roll = createRng(derelict.place.id.length * 7 + 5);
    for (let i = 0; i < 46; i++) {
      const size = 2 + roll() ** 3 * 13;
      const piece = CreateBox('piece', { width: size * 2, height: size * 0.3, depth: size * (0.6 + roll()) }, scene);
      piece.position.set(-150 + roll() * 640, -260 + roll() * 420, 610 + roll() * 330);
      piece.rotation.set(roll() * 6, roll() * 6, roll() * 6);
      kit.add(scrap, piece);
    }
    kit.finish();

    const metal = paint(scene, `${name}-gun`, '#57504a', 0.35);
    metal.emissiveColor = metal.diffuseColor.scale(0.15);
    this.guns = new GunModels(scene, this.root, derelict, metal, red);
  }

  draw(frame: Frame, time: number): void {
    const at = frame.offsetTo(this.derelict.place.position);
    this.root.position.set(at.x, at.y, at.z);
    Color3.FromHexString(CORE_COLOUR).scaleToRef(0.75 + 0.25 * Math.sin(time * 1.7) * Math.sin(time * 0.6), this.core.emissiveColor);
    this.beacon.emissiveColor.set(1, 0.22, 0.14).scaleToRef(time % 2.4 < 0.25 ? 1 : 0.08, this.beacon.emissiveColor);
    this.guns.draw();
  }
}
