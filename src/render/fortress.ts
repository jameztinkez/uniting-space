import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { FUSE, type Fortress, GREAT_EYE, GREAT_GUN, greatEye } from '../sim/fortress';
import type { Armed } from '../sim/guns';
import { CORE_CAGE, FORTRESS, MAST } from '../sim/hulls';
import { clamp, lookRotation, vec } from '../sim/math';
import type { Frame } from './frame';
import { GunModels } from './guns';
import { buildRock, glow, paint } from './models';
import { Kit } from './station';
import { type Gloom, Surface } from './surface';

const { radius: R, trench, shaft, chamber } = FORTRESS;
const FLOOR = R - trench.depth;
const RED = '#ff4a2a';
/** Where the shaft comes out into the chamber. */
const THROAT = Math.sqrt(chamber ** 2 - shaft ** 2);
const LAMPS = Array.from({ length: 9 }, (_, i) => THROAT + 160 + (i * (FLOOR - THROAT - 260)) / 8);

const GLOOM: Gloom = {
  rooms: [
    { at: vec(0, 0, 0), half: vec(chamber + 4, chamber + 4, chamber + 4) },
    { at: vec(0, 0, (FLOOR + THROAT) / 2), half: vec(shaft + 4, shaft + 4, (FLOOR - THROAT) / 2 - 2) },
  ],
  lights: [
    { at: vec(0, 0, 0), colour: vec(1.5, 0.5, 0.2), reach: 420, flicker: 0.1 },
    ...[0, 4, 8].map((i) => ({ at: vec(0, 0, LAMPS[i]!), colour: vec(0.9, 0.22, 0.12), reach: 190, flicker: 0 })),
  ],
};

const light = (scene: Scene, name: string, hex: string): StandardMaterial => {
  const material = glow(scene, name, hex);
  material.alphaMode = Constants.ALPHA_ADD;
  material.alpha = 0.99;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  return material;
};

/**
 * Walls show only from the side ships fly on. The camera follows some way behind the ship, so it is often on
 * the far side of one. `way` tells which side that is, at any point of the mesh.
 */
const faceTowards = (mesh: Mesh, way: (at: Vector3) => Vector3): void => {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const normals = mesh.getVerticesData(VertexBuffer.NormalKind)!;
  const indices = [...mesh.getIndices()!];
  const middle = Math.floor(indices.length / 6) * 3;
  const [a, b, c] = [0, 1, 2].map((i) => Vector3.FromArray(positions, indices[middle + i]! * 3)) as [Vector3, Vector3, Vector3];
  const towards = way(a);
  // Seen from its front, a triangle runs clockwise.
  if (Vector3.Dot(Vector3.Cross(b.subtract(a), c.subtract(a)), towards) > 0) {
    for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2]!, indices[i + 1]!];
    mesh.setIndices(indices);
  }
  if (Vector3.Dot(Vector3.FromArray(normals, indices[middle]! * 3), towards) < 0) mesh.setVerticesData(VertexBuffer.NormalKind, normals.map((n) => -n));
};

/** An enemy station the size of a small moon, and what is left of it. */
export class FortressModel {
  readonly surfaces: Surface[] = [];
  private readonly root: TransformNode;
  private readonly whole: TransformNode;
  private readonly wreck: TransformNode;
  private readonly turrets: GunModels;
  private readonly turretsOf: Armed;
  private readonly masts: { node: TransformNode; index: number }[] = [];
  private readonly field: Mesh;
  private readonly core: TransformNode;
  private readonly coreGlow: StandardMaterial;
  private readonly eye: Mesh;
  private readonly beam: Mesh;
  private readonly beamCore: Mesh;
  private readonly blast: Mesh;
  private readonly blastEdge = new FresnelParameters({ bias: 0.05, power: 2.2, leftColor: new Color3(1, 0.62, 0.36), rightColor: Color3.White() });
  private readonly ripple: Mesh;
  private blastAge = Infinity;
  private stage: Fortress['stage'];

  constructor(scene: Scene, private readonly fortress: Fortress, private readonly noise: BaseTexture) {
    const name = fortress.place.id;
    this.stage = fortress.stage;
    this.root = new TransformNode(name, scene);
    const { x, y, z, w } = fortress.place.orientation;
    this.root.rotationQuaternion = new Quaternion(x, y, z, w);
    this.whole = new TransformNode(`${name}-whole`, scene);
    this.wreck = new TransformNode(`${name}-wreck`, scene);
    this.core = new TransformNode(`${name}-core`, scene);
    for (const node of [this.whole, this.wreck]) node.parent = this.root;
    this.core.parent = this.whole;

    const door = [{ axis: vec(0, 0, 1), radius: shaft }];
    const plates = this.metal(scene, 'plates', '#5a4640', 0.05);
    const walls = this.metal(scene, 'walls', '#4c4442', 0.1);
    const inside = this.metal(scene, 'inside', '#8a8580', 0.04);
    this.surfaces.push(
      new Surface(plates, 'hull', noise), new Surface(walls, 'panel', noise, door), new Surface(inside, 'panel', noise, door, GLOOM),
    );

    // Two caps, the walls of the trench and its floor, each turned round the poles like clay on a wheel.
    const turned = (material: StandardMaterial, profile: Vector3[], towards: (at: Vector3) => Vector3): void => {
      const mesh = CreateLathe('part', { shape: profile, tessellation: 256, closed: true }, scene);
      faceTowards(mesh, towards);
      mesh.material = material;
      mesh.parent = this.whole;
    };
    const lip = Math.asin(trench.half / R);
    for (const side of [1, -1]) {
      turned(plates, Array.from({ length: 73 }, (_, i) => {
        const up = lip + (i / 72) * (Math.PI / 2 - lip);
        return new Vector3(Math.max(0.01, Math.cos(up) * R), side * Math.sin(up) * R, 0);
      }), (at) => at);
      turned(walls, [new Vector3(FLOOR, side * trench.half, 0), new Vector3(Math.cos(lip) * R, side * trench.half, 0)], () => new Vector3(0, -side, 0));
    }
    turned(walls, [new Vector3(FLOOR, -trench.half, 0), new Vector3(FLOOR, trench.half, 0)], (at) => at);

    const tube = CreateCylinder('shaft', { diameter: shaft * 2, height: FLOOR - THROAT, tessellation: 48, cap: Mesh.NO_CAP, sideOrientation: Mesh.BACKSIDE }, scene);
    tube.rotation.x = Math.PI / 2;
    tube.position.z = (FLOOR + THROAT) / 2;
    tube.bakeCurrentTransformIntoVertices();
    // The opening is cut out of the floor and the chamber, not the shaft itself, which is a touch wider.
    tube.scaling.set(1.004, 1.004, 1);
    tube.bakeCurrentTransformIntoVertices();
    const heart = CreateSphere('chamber', { diameter: chamber * 2, segments: 40, sideOrientation: Mesh.BACKSIDE }, scene);
    for (const mesh of [tube, heart]) {
      mesh.material = inside;
      mesh.parent = this.whole;
    }

    const kit = new Kit(scene, this.whole);
    const amber = glow(scene, `${name}-amber`, '#ffb45e');
    const red = glow(scene, `${name}-red`, RED);
    const white = glow(scene, `${name}-white`, '#dfe8ff');
    for (const lamp of LAMPS) {
      const band = CreateTorus('band', { diameter: shaft * 2 - 2, thickness: 5, tessellation: 48 }, scene);
      band.rotation.x = Math.PI / 2;
      band.position.z = lamp;
      kit.add(red, band);
    }
    // Lamps along the floor of the trench, closer together the nearer they are to the shaft.
    for (let i = 0; i < 96; i++) {
      const round = (i % 2 ? 1 : -1) * (0.055 + ((i / 96) ** 1.6) * (Math.PI - 0.06));
      for (const across of [-110, 110]) {
        const lamp = CreateBox('lamp', { width: 60, height: 5, depth: 5 }, scene);
        lamp.position.set(Math.sin(round) * (FLOOR + 2), across, Math.cos(round) * (FLOOR + 2));
        lamp.rotation.y = round;
        kit.add(Math.abs(round) < 0.7 ? amber : white, lamp);
      }
    }
    const rim = CreateTorus('rim', { diameter: shaft * 2 + 10, thickness: 10, tessellation: 64 }, scene);
    rim.rotation.x = Math.PI / 2;
    rim.position.z = FLOOR + 1;
    kit.add(red, rim);
    kit.finish();

    this.field = CreateDisc('field', { radius: shaft + 2, tessellation: 48 }, scene);
    this.field.position.z = FLOOR - 14;
    this.field.material = light(scene, `${name}-field`, RED);
    this.field.parent = this.whole;

    this.coreGlow = glow(scene, `${name}-core`, '#ffb070');
    const ball = CreateSphere('core', { diameter: CORE_CAGE * 1.25, segments: 24 }, scene);
    ball.material = this.coreGlow;
    ball.parent = this.core;
    const cage = this.metal(scene, 'cage', '#4a4540', 0.02);
    for (let i = 0; i < 5; i++) {
      const hoop = CreateTorus('hoop', { diameter: CORE_CAGE * 1.86, thickness: 16, tessellation: 56 }, scene);
      hoop.rotation.set((i * Math.PI) / 5, i * 0.9, 0);
      hoop.material = cage;
      hoop.parent = this.core;
    }

    this.buildMasts(scene, plates, red);
    this.turretsOf = { ...fortress, guns: fortress.guns.filter((g) => g.part === 'turret') };
    const gunMetal = paint(scene, `${name}-gun`, '#50525a', 0.35);
    gunMetal.emissiveColor = gunMetal.diffuseColor.scale(0.2);
    this.turrets = new GunModels(scene, this.whole, this.turretsOf, gunMetal, red);

    // The great eye: a ring of armour with a dark iris, and light that gathers in it before it fires.
    const socket = new TransformNode(`${name}-socket`, scene);
    socket.parent = this.whole;
    socket.position.set(GREAT_EYE.x * R, GREAT_EYE.y * R, GREAT_EYE.z * R);
    const face = lookRotation(GREAT_EYE);
    socket.rotationQuaternion = new Quaternion(face.x, face.y, face.z, face.w);
    const iris = paint(scene, `${name}-iris`, '#15161b', 0.6);
    for (const [size, thick, material] of [[1240, 90, plates], [860, 46, cage], [470, 30, cage], [640, 9, red]] as const) {
      const hoop = CreateTorus('socket', { diameter: size, thickness: thick, tessellation: 96 }, scene);
      hoop.rotation.x = Math.PI / 2;
      // Follows the curve of the ball down.
      hoop.position.z = Math.sqrt(R * R - (size / 2) ** 2) - R;
      hoop.material = material;
      hoop.parent = socket;
    }
    const pupil = CreateSphere('iris', { diameter: 300, segments: 24 }, scene);
    pupil.scaling.z = 0.25;
    pupil.material = iris;
    pupil.parent = socket;
    this.eye = CreateSphere('eye', { diameter: 2, segments: 20 }, scene);
    this.eye.position.z = 30;
    this.eye.material = light(scene, `${name}-eye`, '#ff7a4a');
    this.eye.parent = socket;

    this.beam = CreateCylinder('great-beam', { diameter: 1, height: 1, tessellation: 20, cap: Mesh.NO_CAP }, scene);
    this.beam.rotation.x = Math.PI / 2;
    this.beam.position.z = 0.5;
    this.beam.bakeCurrentTransformIntoVertices();
    this.beam.position.setAll(0);
    this.beam.material = light(scene, `${name}-beam`, '#ff9a6a');
    // Seen from inside, the glow round it would fill the whole screen. Only the core shows from there.
    this.beam.material.backFaceCulling = true;
    this.beamCore = this.beam.clone('great-beam-core', this.beam);
    this.beamCore.scaling.set(0.3, 0.3, 1);
    this.beamCore.alwaysSelectAsActiveMesh = true;
    this.beam.rotationQuaternion = Quaternion.Identity();
    this.beam.alwaysSelectAsActiveMesh = true;

    this.blast = CreateSphere('blast', { diameter: 2, segments: 32 }, scene);
    const fire = light(scene, `${name}-blast`, '#ffffff');
    fire.emissiveFresnelParameters = this.blastEdge;
    // Once the fire has swept past the ship it is behind it, not all over the screen.
    fire.backFaceCulling = true;
    this.blast.material = fire;
    this.ripple = CreateTorus('ripple', { diameter: 2, thickness: 0.05, tessellation: 128 }, scene);
    this.ripple.rotation.set(0.5, 0, 0.3);
    this.ripple.material = light(scene, `${name}-ripple`, '#9fc4ff');
    for (const mesh of [this.blast, this.ripple]) mesh.parent = this.root;
    this.buildWreck(scene);
  }

  private metal(scene: Scene, part: string, colour: string, own: number): StandardMaterial {
    const material = paint(scene, `${this.fortress.place.id}-${part}`, colour, 0.2);
    material.emissiveColor = Color3.FromHexString(colour).scale(own);
    return material;
  }

  /** Each has a lattice of legs and a column of light over it, so it can be found from far away. */
  private buildMasts(scene: Scene, metal: StandardMaterial, red: StandardMaterial): void {
    const shine = light(scene, `${this.fortress.place.id}-column`, '#ff5a3a');
    shine.alpha = 0.3;
    this.fortress.guns.forEach(({ part, up }, index) => {
      if (part !== 'mast') return;
      const node = new TransformNode(`mast-${index}`, scene);
      node.parent = this.whole;
      node.position.set(up.x * R, up.y * R, up.z * R);
      node.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.Up(), new Vector3(up.x, up.y, up.z), new Quaternion());
      const put = (mesh: Mesh, material: StandardMaterial, height: number, x = 0, z = 0): void => {
        mesh.position.set(x, height, z);
        mesh.material = material;
        mesh.parent = node;
      };
      put(CreateCylinder('foot', { diameterTop: 90, diameterBottom: 170, height: 46, tessellation: 8 }, scene), metal, 16);
      put(CreateCylinder('stem', { diameterTop: 22, diameterBottom: 44, height: MAST.rise, tessellation: 8 }, scene), metal, MAST.rise / 2);
      put(CreateSphere('head', { diameter: MAST.radius * 1.5, segments: 20 }, scene), red, MAST.rise);
      for (const lift of [-22, 0, 22]) put(CreateTorus('coil', { diameter: MAST.radius * 1.9 - Math.abs(lift), thickness: 9, tessellation: 40 }, scene), metal, MAST.rise + lift);
      put(CreateCylinder('column', { diameterTop: 0, diameterBottom: 26, height: 1500, tessellation: 12 }, scene), shine, MAST.rise + 780);
      this.masts.push({ node, index });
    });
  }

  private buildWreck(scene: Scene): void {
    const name = `${this.fortress.place.id}-shard`;
    const burnt = this.metal(scene, 'burnt', '#5c5852', 0.05);
    const embers = glow(scene, `${name}-embers`, '#ff6a2a');
    this.surfaces.push(new Surface(burnt, 'wreck', this.noise));
    FORTRESS.wreck.balls.forEach(({ at, radius }, i) => {
      const shard = buildRock(scene, 900 + i, 2);
      shard.scaling.setAll(radius * 1.02);
      shard.rotation.set(i * 1.3, i * 2.1, i * 0.7);
      shard.bakeCurrentTransformIntoVertices();
      shard.name = `${name}-${i}`;
      shard.position.set(at.x, at.y, at.z);
      shard.material = burnt;
      shard.parent = this.wreck;
      // Still burning on the side that faced the core.
      const ember = CreateSphere(`${name}-ember`, { diameter: radius * 0.75, segments: 10 }, scene);
      const inwards = new Vector3(-at.x, -at.y, -at.z).normalize().scale(radius * 0.42);
      ember.position.set(at.x + inwards.x, at.y + inwards.y, at.z + inwards.z);
      ember.material = embers;
      ember.parent = this.wreck;
    });
  }

  draw(frame: Frame, time: number, seconds: number): void {
    const { fortress } = this;
    const { stage, great, guns } = fortress;
    const at = frame.offsetTo(fortress.place.position);
    this.root.position.set(at.x, at.y, at.z);
    if (stage === 'gone' && this.stage !== 'gone') this.blastAge = 0;
    this.stage = stage;
    this.blastAge += seconds;
    // It is hidden by its own fire at the moment it falls to pieces.
    this.whole.setEnabled(stage !== 'gone' || this.blastAge < 0.25);
    this.wreck.setEnabled(stage === 'gone' && this.blastAge >= 0.25);
    this.drawBlast();
    if (stage === 'gone') {
      this.beam.isVisible = this.beamCore.isVisible = false;
      return;
    }

    for (const { node, index } of this.masts) node.setEnabled(guns[index]!.alive);
    this.turrets.draw();
    this.field.isVisible = stage === 'shut';
    this.field.visibility = 0.65 + 0.2 * Math.sin(time * 5) + 0.1 * Math.sin(time * 23);
    this.core.rotation.set(time * 0.13, time * 0.31, 0);
    const unrest = stage === 'breaking' ? 1 - fortress.left / FUSE : 0;
    const beat = 0.8 + 0.2 * Math.sin(time * (2.2 + unrest * 16));
    this.coreGlow.emissiveColor.set(1.7, 1.05 + unrest * 0.5, 0.6 + unrest * 0.8).scaleToRef(beat * (1 + unrest), this.coreGlow.emissiveColor);

    const charge = great.phase === 'charging' ? 1 - great.left / GREAT_GUN.charge : great.phase === 'firing' ? 1 : 0;
    this.eye.isVisible = charge > 0 && stage !== 'breaking';
    this.eye.scaling.setAll(20 + charge ** 2 * 190 * (1 + 0.06 * Math.sin(time * 60)));
    this.eye.visibility = clamp(charge * 1.2, 0, 1);
    // A thin line shows where it points before it fires.
    const firing = great.phase === 'firing';
    this.beam.isVisible = stage !== 'breaking' && great.phase !== 'cooling';
    this.beamCore.isVisible = this.beam.isVisible && firing;
    if (!this.beam.isVisible) return;
    const from = frame.offsetTo(greatEye(fortress));
    this.beam.position.set(from.x, from.y, from.z);
    const way = lookRotation(great.way);
    this.beam.rotationQuaternion!.set(way.x, way.y, way.z, way.w);
    const fade = firing ? great.left / GREAT_GUN.firing : 0;
    const width = firing ? GREAT_GUN.width * 1.5 * Math.sqrt(fade) : 2.5;
    this.beam.scaling.set(width, width, GREAT_GUN.reach * 1.6);
    this.beam.visibility = firing ? 0.45 : 0.15 + 0.35 * charge;
    this.beamCore.visibility = 0.8;
  }

  private drawBlast(): void {
    const t = this.blastAge;
    this.blast.isVisible = t < 4;
    this.ripple.isVisible = t < 6;
    if (t < 4) {
      this.blast.scaling.setAll(900 + 6200 * (1 - Math.exp(-t * 1.3)));
      this.blast.visibility = Math.max(0, 1 - t / 4) ** 1.6;
      // The middle burns out first, which leaves a thinning shell with the wreckage inside it.
      this.blastEdge.rightColor.set(1, 0.8, 0.6).scaleToRef(Math.exp(-t * 2.4), this.blastEdge.rightColor);
    }
    if (t < 6) {
      this.ripple.scaling.setAll(1500 + 3600 * t);
      this.ripple.visibility = Math.max(0, 1 - t / 6) ** 2 * 0.8;
    }
  }
}
