import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreatePolyhedron } from '@babylonjs/core/Meshes/Builders/polyhedronBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Block } from '../sim/hulls';
import { type Vec3, approach, clamp, vec } from '../sim/math';
import { AWAKE_FOR, RUINS, type Ruin, type RuinDesign, STONE, awakeIn } from '../sim/ruins';
import type { Frame } from './frame';
import { glow, paint } from './models';
import { buildHull } from './station';
import { type Gloom, Surface } from './surface';

const LIGHT = '#74ffd6';
const COLOURS: Record<RuinDesign, string> = { temple: '#6b5f50', colossus: '#6a5a4c' };
/** Where the light rises from once it is open. */
const CROWN: Record<RuinDesign, number> = { temple: 770, colossus: 1490 };
const BEAM = 9000;
/** The writing is never quite dark, so there is something to be curious about. */
const ASLEEP = 0.07;

const gloomOf = (design: RuinDesign): Gloom => {
  const { rooms, chest } = RUINS[design];
  const glowAt = vec(chest.x, chest.y + 130, chest.z);
  return {
    rooms,
    lights: [
      { at: glowAt, colour: vec(0.5, 1.15, 0.95), reach: 230, flicker: 0 },
      ...(design === 'temple' ? [vec(0, 0, 380), vec(0, 0, -380), vec(0, 0, 640), vec(0, 0, -640)] : [vec(0, 780, 60)])
        .map((at) => ({ at, colour: vec(0.2, 0.5, 0.42), reach: 120, flicker: 0 })),
    ],
  };
};

/** An ancient ruin: its body, the stones standing round it, the doors, and whatever wakes up when they do. */
export class RuinModel {
  readonly surfaces: Surface[] = [];
  private readonly root: TransformNode;
  private readonly body: Surface;
  private readonly stones: { surface: Surface; cap: StandardMaterial; shown: number }[];
  private readonly doors: { mesh: Mesh; slide: Vec3 }[];
  private readonly heart: Mesh;
  private readonly beam: Mesh;
  private readonly eyes: StandardMaterial;
  private readonly light = Color3.FromHexString(LIGHT);
  private lit = 0;

  constructor(scene: Scene, private readonly ruin: Ruin, noise: BaseTexture) {
    const { place, def: { design } } = ruin;
    const plan = RUINS[design];
    const colour = COLOURS[design];
    const gloom = gloomOf(design);
    this.root = new TransformNode(place.id, scene);
    const { x, y, z, w } = place.orientation;
    this.root.rotationQuaternion = new Quaternion(x, y, z, w);

    const { kit, surfaces } = buildHull(scene, this.root, { blocks: plan.body, balls: [], berth: null }, colour, noise, gloom, 'stone');
    this.body = surfaces[0]!;
    this.eyes = glow(scene, `${place.id}-eyes`, LIGHT);
    if (design === 'colossus') {
      for (const side of [-1, 1]) kit.box(this.eyes, [side * 108, 1030, 181], [104, 26, 4]);
      kit.box(this.eyes, [0, 1275, 231], [90, 40, 4]);
    } else {
      for (const side of [-1, 1]) {
        for (const x of [-76, 76]) kit.box(this.eyes, [x, 0, side * 801], [5, 130, 4]);
        for (const y of [-66, 66]) kit.box(this.eyes, [0, y, side * 801], [156, 5, 4]);
        for (const y of [-153, 153]) kit.box(this.eyes, [0, y, side * 642], [1284, 3, 3]);
      }
    }
    kit.finish();

    this.stones = plan.stones.map((at, i) => {
      const material = paint(scene, `${place.id}-stone-${i}`, colour, 0.1);
      material.emissiveColor = Color3.FromHexString(colour).scale(0.16);
      this.solid(scene, `${place.id}-stone-${i}`, { at, half: STONE.half }, material);
      const cap = glow(scene, `${place.id}-cap-${i}`, LIGHT);
      // A slit down each face lights when the stone wakes.
      const slits = [0, 1, 2, 3].map((turn) => {
        const slit = CreateBox('slit', { width: turn % 2 ? 2 : 9, height: STONE.half.y * 1.7, depth: turn % 2 ? 9 : 2 }, scene);
        slit.position.set(at.x + (turn === 1 ? 1 : turn === 3 ? -1 : 0) * (STONE.half.x + 0.6), at.y, at.z + (turn === 0 ? 1 : turn === 2 ? -1 : 0) * (STONE.half.z + 0.6));
        return slit;
      });
      const merged = Mesh.MergeMeshes(slits, true)!;
      merged.name = `${place.id}-slits-${i}`;
      merged.material = cap;
      merged.parent = this.root;
      return { surface: new Surface(material, 'stone', noise), cap, shown: 0 };
    });

    const doorPaint = paint(scene, `${place.id}-door`, colour, 0.1);
    doorPaint.emissiveColor = Color3.FromHexString(colour).scale(0.2);
    this.doors = plan.doors.map(({ block, slide }, i) => ({ mesh: this.solid(scene, `${place.id}-door-${i}`, block, doorPaint), slide }));

    this.heart = CreatePolyhedron('heart', { type: 1, size: 16 }, scene);
    this.heart.name = `${place.id}-heart`;
    const heart = glow(scene, `${place.id}-heart`, LIGHT);
    heart.emissiveColor.scaleInPlace(0.8);
    this.heart.material = heart;
    this.heart.position.set(plan.chest.x, plan.chest.y + 130, plan.chest.z);
    this.heart.parent = this.root;

    const shine = glow(scene, `${place.id}-beam`, LIGHT);
    shine.alphaMode = Constants.ALPHA_ADD;
    shine.alpha = 0.99;
    shine.disableDepthWrite = true;
    this.beam = CreateCylinder(`${place.id}-beam`, { diameterTop: 90, diameterBottom: 26, height: BEAM, tessellation: 24, cap: Mesh.NO_CAP }, scene);
    this.beam.position.y = CROWN[design] + BEAM / 2;
    this.beam.material = shine;
    this.beam.parent = this.root;

    this.surfaces.push(this.body, ...this.stones.map((s) => s.surface), new Surface(doorPaint, 'stone', noise));
  }

  private solid(scene: Scene, name: string, { at, half }: Block, material: StandardMaterial): Mesh {
    // Built where it stands, so the pattern on every one is different.
    const mesh = CreateBox(name, { width: half.x * 2, height: half.y * 2, depth: half.z * 2 }, scene);
    mesh.position.set(at.x, at.y, at.z);
    mesh.bakeCurrentTransformIntoVertices();
    mesh.material = material;
    mesh.parent = this.root;
    return mesh;
  }

  draw(frame: Frame, time: number, seconds: number): void {
    const { place, stones, open } = this.ruin;
    const at = frame.offsetTo(place.position);
    this.root.position.set(at.x, at.y, at.z);
    this.lit = approach(this.lit, (awakeIn(this.ruin) / stones.length) * 0.35 + open * 0.65, 0.8, seconds);
    this.body.lit = ASLEEP + 0.02 * Math.sin(time * 0.7) + this.lit;
    this.light.scaleToRef(0.03 + this.lit * (0.85 + 0.15 * Math.sin(time * 1.3)), this.eyes.emissiveColor);
    this.stones.forEach((stone, i) => {
      const left = stones[i]!;
      // The last seconds flicker, as a warning.
      const failing = left > 0 && left < 8 ? 0.55 + 0.45 * Math.sin(time * 11) : 1;
      stone.shown = approach(stone.shown, left > 0 ? 1 : 0, 0.35, seconds);
      stone.surface.lit = ASLEEP + stone.shown;
      const bright = left === Infinity ? 1 : 0.35 + 0.65 * clamp(left / AWAKE_FOR, 0, 1);
      this.light.scaleToRef(0.02 + stone.shown * bright * failing, stone.cap.emissiveColor);
    });
    const ease = open * open * (3 - 2 * open);
    for (const { mesh, slide } of this.doors) mesh.position.set(slide.x * ease, slide.y * ease, slide.z * ease);
    this.heart.rotation.set(time * 0.3, time * 0.5, 0);
    this.beam.isVisible = open > 0;
    this.beam.visibility = ease * (0.2 + 0.03 * Math.sin(time * 0.9));
  }
}
