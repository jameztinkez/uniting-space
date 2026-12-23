import { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { COMA, type Comet, tailWidth } from '../sim/comets';
import { cross, lerp, lookRotation, normalize, vec } from '../sim/math';
import type { Frame } from './frame';
import { buildRock, paint } from './models';
import { cometMaterial } from './shaders';
import { Surface } from './surface';

/** The drawn tube is a little wider than the gas, because its flat sides cut inside the true circle. */
const OVERSIZE = 1.04;

/** A tumbling lump of ice, with the gas streaming off it. */
export class CometModel {
  readonly surfaces: Surface[];
  private readonly root: TransformNode;
  private readonly ice: Mesh;
  private readonly tube: Mesh;
  private readonly gas: ShaderMaterial;

  constructor(scene: Scene, private readonly comet: Comet, noise: BaseTexture, calm: boolean) {
    const { def } = comet;
    this.root = new TransformNode(def.id, scene);
    const colour = Color3.FromHexString(def.colour);
    const crust = paint(scene, `${def.id}-ice`, '#dcebf2', 0.35);
    // Lit by its own gas, or it would be a black hole in the glow when seen from the tail.
    crust.emissiveColor = Color3.White();
    const rim = new FresnelParameters();
    rim.leftColor = Color3.Lerp(colour, Color3.White(), 0.4).scale(0.85);
    rim.rightColor = colour.scale(0.13);
    rim.bias = 0.05;
    rim.power = 1.6;
    crust.emissiveFresnelParameters = rim;
    this.surfaces = [new Surface(crust, 'rock', noise)];
    this.ice = buildRock(scene, def.seed, 14);
    this.ice.name = `${def.id}-ice`;
    this.ice.material = crust;
    this.ice.scaling.setAll(def.radius);
    this.ice.parent = this.root;

    const widest = tailWidth(def, def.tail);
    const reach = Math.max(widest, COMA * 0.8);
    this.gas = cometMaterial(`${def.id}-gas`, scene, noise);
    this.gas.setColor3('colour', colour);
    this.gas.setFloat('radius', def.radius);
    this.gas.setFloat('tail', def.tail);
    this.gas.setFloat('coma', COMA);
    this.gas.setFloat('reach', reach);
    this.gas.setFloat('flow', calm ? 0.3 : 1);
    // Only the far side is drawn, so it looks the same from outside and from within.
    this.gas.cullBackFaces = false;
    this.tube = CreateCylinder(`${def.id}-gas`, { height: def.tail + COMA, diameter: reach * 2 * OVERSIZE, tessellation: 40 }, scene);
    // Lie it along +Z with the ice at the origin.
    this.tube.rotation.x = Math.PI / 2;
    this.tube.bakeCurrentTransformIntoVertices();
    this.tube.position.z = (def.tail - COMA) / 2;
    this.tube.bakeCurrentTransformIntoVertices();
    this.tube.material = this.gas;
    this.tube.parent = this.root;
  }

  draw(frame: Frame, time: number, eye: Vector3): void {
    const { comet } = this;
    const at = frame.offsetOf({ position: comet.place.position, previousPosition: comet.previousPosition });
    const axis = normalize(lerp(comet.previousTail, comet.tail, frame.blend));
    const turn = lookRotation(axis);
    this.root.position.set(at.x, at.y, at.z);
    this.ice.rotation.set(time * 0.05, time * 0.08, 0);
    this.tube.rotationQuaternion ??= this.tube.rotation.toQuaternion();
    this.tube.rotationQuaternion.set(turn.x, turn.y, turn.z, turn.w);
    const side = normalize(cross(axis, Math.abs(axis.y) < 0.9 ? vec(0, 1, 0) : vec(1, 0, 0)));
    this.gas.setVector3('eye', eye);
    this.gas.setVector3('head', this.root.position);
    this.gas.setVector3('axis', new Vector3(axis.x, axis.y, axis.z));
    this.gas.setVector3('side', new Vector3(side.x, side.y, side.z));
    this.gas.setFloat('time', time);
  }
}
