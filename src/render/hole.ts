import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { normalize, vec } from '../sim/math';
import type { HoleDef } from '../sim/system';
import type { Place } from '../sim/world';
import type { Frame } from './frame';
import { holeMaterial } from './shaders';

/** Light is bent inside a ball of this many radii. */
const LENS = 8;

/** A black hole: the light from everything near it is followed round it, disc of hot gas and all. */
export class HoleModel {
  private readonly ball: Mesh;
  private readonly material: ShaderMaterial;

  constructor(scene: Scene, private readonly place: Place, def: HoleDef, noise: BaseTexture, sky: BaseTexture, private readonly calm: boolean) {
    this.material = holeMaterial(def.id, scene, noise, sky);
    const up = normalize(vec(...def.tilt));
    this.material.setVector3('up', new Vector3(up.x, up.y, up.z));
    this.material.setColor3('colour', Color3.FromHexString(def.colour));
    this.material.setFloat('radius', place.radius);
    this.material.setFloat('lens', LENS);
    // Only the far side is drawn, so it looks the same from outside and from within.
    this.material.cullBackFaces = false;
    this.ball = CreateIcoSphere(def.id, { radius: place.radius * LENS * 1.03, subdivisions: 5 }, scene);
    this.ball.material = this.material;
  }

  draw(frame: Frame, time: number, eye: Vector3): void {
    const at = frame.offsetTo(this.place.position);
    this.ball.position.set(at.x, at.y, at.z);
    this.material.setVector3('eye', eye);
    this.material.setVector3('centre', this.ball.position);
    this.material.setFloat('time', this.calm ? 0 : time);
  }
}
