import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { COLUMNS, type Landmark, PASSAGE, ROOFS, SHARDS, STATION_HULLS, TIERS } from '../sim/hulls';
import { glow, paint } from './models';
import { Kit } from './station';
import { Surface, type SurfaceKind } from './surface';

type Size = [number, number, number];
interface Post { top: number; bottom: number; tall: number; sides?: number; turn?: Size }

/** What a landmark is put together with. Every material costs one draw, however much is made of it. */
class Mason {
  readonly surfaces: Surface[] = [];
  private readonly kit: Kit;

  constructor(private readonly scene: Scene, private readonly root: TransformNode, private readonly noise: BaseTexture) {
    this.kit = new Kit(scene, root);
  }

  /** Stuff to build with. It gives off a little light, to be seen by on the night side. */
  stuff(name: string, colour: string, kind: SurfaceKind | null = null, light = 0.16): StandardMaterial {
    const material = paint(this.scene, `${this.root.name}-${name}`, colour, 0.2);
    material.emissiveColor = material.diffuseColor.scale(light);
    if (kind) {
      const surface = new Surface(material, kind, this.noise);
      // Carved, but not alive like the writing on ancient ruins.
      surface.lit = 0;
      this.surfaces.push(surface);
    }
    return material;
  }

  lamp(name: string, colour: string): StandardMaterial {
    return glow(this.scene, `${this.root.name}-${name}`, colour);
  }

  box(of: StandardMaterial, at: Size, size: Size): void {
    this.kit.box(of, at, size);
  }

  /** A column, cone, roof or prism. Four sides make a square one, in line with everything else. */
  post(of: StandardMaterial, at: Size, { top, bottom, tall, sides = 16, turn = [0, 0, 0] }: Post): void {
    const square = sides === 4;
    const across = square ? Math.SQRT2 : 1;
    const mesh = CreateCylinder('post', { diameterTop: top * across, diameterBottom: bottom * across, height: tall, tessellation: sides }, this.scene);
    if (sides < 9) mesh.convertToFlatShadedMesh();
    if (square) {
      mesh.rotation.y = Math.PI / 4;
      mesh.bakeCurrentTransformIntoVertices();
    }
    mesh.rotation.set(...turn);
    mesh.position.set(...at);
    this.kit.add(of, mesh);
  }

  ball(of: StandardMaterial, at: Size, across: number, squash: Size = [1, 1, 1], segments = 14): void {
    const mesh = CreateSphere('ball', { diameter: across, segments }, this.scene);
    mesh.scaling.set(...squash);
    mesh.position.set(...at);
    this.kit.add(of, mesh);
  }

  /** Flat on the floor unless it is `upright`, facing the way in. */
  hoop(of: StandardMaterial, at: Size, across: number, thick: number, upright = false): void {
    const mesh = CreateTorus('hoop', { diameter: across, thickness: thick, tessellation: 40 }, this.scene);
    if (upright) mesh.rotation.x = Math.PI / 2;
    mesh.position.set(...at);
    this.kit.add(of, mesh);
  }

  /** The end of a roof, all the way through. `at` is the middle of its foot. */
  gable(of: StandardMaterial, [x, y, z]: Size, wide: number, tall: number, long: number): void {
    const mesh = CreateCylinder('gable', { diameter: 2, height: long, tessellation: 3 }, this.scene);
    mesh.convertToFlatShadedMesh();
    // Lies along the building, with a point upwards. A triangle in a circle of radius 1 is 1.5 tall and 1.73 wide.
    mesh.rotation.set(Math.PI / 2, 0, 0);
    mesh.bakeCurrentTransformIntoVertices();
    mesh.rotation.z = this.uprightTurn(mesh);
    mesh.bakeCurrentTransformIntoVertices();
    mesh.scaling.set(wide / Math.sqrt(3), tall / 1.5, 1);
    mesh.position.set(x, y + tall / 3, z);
    this.kit.add(of, mesh);
  }

  /** How far to turn a three-sided prism so that one edge is at the very top. */
  private uprightTurn(mesh: Mesh): number {
    const points = mesh.getVerticesData(VertexBuffer.PositionKind)!;
    const far = Array.from({ length: points.length / 3 }, (_, i) => [points[i * 3]!, points[i * 3 + 1]!] as const).find(([a, b]) => Math.hypot(a, b) > 0.9)!;
    return Math.PI / 2 - Math.atan2(far[1], far[0]);
  }

  finish(): void {
    this.kit.finish();
  }
}

const SIDES = [-1, 1] as const;
const CORNERS = SIDES.flatMap((x) => SIDES.map((z) => [x, z] as const));

const BUILD: Record<Landmark, (m: Mason) => void> = {
  crystal: (m) => {
    const ice = m.stuff('ice', '#9fd0ea', 'rock', 0.34);
    const snow = m.stuff('snow', '#e6f2f8', null, 0.3);
    const blue = m.lamp('blue', '#8fe4ff');
    const warm = m.lamp('warm', '#ffcf8a');
    m.box(snow, [0, -52, 0], [210, 16, 230]);
    for (const [x, z, w, low, high] of SHARDS) {
      const shoulder = low + (high - low) * 0.72;
      m.post(ice, [x, (low + 40 + shoulder) / 2, z], { top: w * 1.02, bottom: w * 1.1, tall: shoulder - low - 40, sides: 6 });
      m.post(ice, [x, (shoulder + high) / 2, z], { top: 0, bottom: w * 1.02, tall: high - shoulder, sides: 6 });
      m.post(ice, [x, low + 20, z], { top: w * 1.1, bottom: 0, tall: 40, sides: 6 });
      // Windows round each, warm behind the ice.
      for (let y = low + 70; y < shoulder - 12; y += 34) m.post(warm, [x, y, z], { top: w * 1.09, bottom: w * 1.09, tall: 2.6, sides: 6 });
    }
    m.box(warm, [0, -14, -76.5], [46, 44, 2]);
    for (const x of [-100, 100]) for (let z = -40; z <= 110; z += 25) m.box(blue, [x, -42, z], [4, 5, 4]);
    m.box(blue, [0, -43.4, 40], [70, 1, 70]);
    m.box(snow, [0, -43, 40], [60, 1, 60]);
  },

  furnace: (m) => {
    const iron = m.stuff('iron', '#57473f', 'wreck', 0.14);
    const steel = m.stuff('steel', '#7c6a60', 'panel');
    const molten = m.lamp('molten', '#ff7a26');
    const bright = m.lamp('bright', '#ffd08a');
    m.box(steel, [0, -92, 0], [330, 44, 330]);
    m.box(iron, [0, -130, 0], [220, 40, 220]);
    m.box(iron, [0, -30, -125], [192, 80, 40]);
    for (const [x, z] of CORNERS) {
      m.post(iron, [x * 125, 50, z * 125], { top: 44, bottom: 66, tall: 250, sides: 12 });
      for (const y of [-20, 60, 140]) m.post(steel, [x * 125, y, z * 125], { top: 60, bottom: 60, tall: 8, sides: 12 });
      m.post(molten, [x * 125, 176, z * 125], { top: 36, bottom: 40, tall: 4, sides: 12 });
      m.post(bright, [x * 125, 196, z * 125], { top: 0, bottom: 24, tall: 38, sides: 8 });
      // Molten metal running down from the crucible.
      m.box(molten, [x * 74, -69, z * 74], [5, 2, 60]);
      m.box(molten, [x * 74, -69, z * 74], [60, 2, 5]);
    }
    for (const s of SIDES) m.box(steel, [s * 125, 118, 0], [24, 24, 192]);
    m.box(steel, [0, 118, -125], [192, 24, 24]);
    m.ball(iron, [0, 96, 0], 156, [1, 1, 1], 20);
    for (const [y, across] of [[132, 142], [96, 159], [60, 142]] as const) m.hoop(y === 96 ? molten : steel, [0, y, 0], across, 6);
    m.post(molten, [0, 172, 0], { top: 40, bottom: 52, tall: 6 });
    m.post(bright, [0, -20, 0], { top: 6, bottom: 9, tall: 100, sides: 8 });
    m.post(molten, [0, -69, 0], { top: 46, bottom: 46, tall: 2 });
    for (const x of [-60, 0, 60]) m.box(bright, [x, -18, -104], [34, 26, 2]);
    for (let x = -140; x <= 140; x += 40) m.box(bright, [x, -84, 165.6], [22, 4, 1]);
  },

  balloon: (m) => {
    const silk = m.stuff('silk', '#f4eef0', null, 0.3);
    const rose = m.stuff('rose', '#e88fb0', null, 0.3);
    const wood = m.stuff('wood', '#b58a63', 'panel', 0.24);
    const rope = m.stuff('rope', '#8d7a6a');
    const lamp = m.lamp('lamp', '#ffe2a8');
    for (const [x, y, z, r] of [[0, 92, -40, 108], [-150, 40, -70, 62], [150, 40, -70, 62]] as const) {
      m.ball(silk, [x, y, z], r * 2, [1, 1, 1], 20);
      // Coloured bands, and a basket ring with ropes down to the deck.
      for (const up of [-0.45, 0, 0.45]) m.hoop(rose, [x, y + up * r, z], r * 2 * Math.sqrt(1 - up * up), r * 0.09);
      const foot = x === 0 ? -106 : -112;
      for (const [sx, sz] of CORNERS) {
        const [fx, fz] = [x === 0 ? sx * 52 : Math.sign(x) * 96 + sx * 20, x === 0 ? z + sz * 60 : -60 + sz * 30];
        const [tx, ty, tz] = [x + sx * r * 0.62, y - r * 0.45, z + sz * r * 0.62];
        const [dx, dy, dz] = [tx - fx, ty - foot, tz - fz];
        const tall = Math.hypot(dx, dy, dz);
        m.post(rope, [(fx + tx) / 2, (foot + ty) / 2, (fz + tz) / 2], { top: 2, bottom: 2, tall, sides: 5, turn: [Math.atan2(dz, dy), 0, -Math.asin(dx / tall)] });
      }
    }
    m.box(wood, [0, -118, 0], [130, 18, 330]);
    m.box(wood, [0, -146, -10], [84, 38, 240]);
    m.box(silk, [0, -88, -110], [96, 42, 90]);
    m.box(wood, [0, -58, -122], [60, 20, 50]);
    m.post(rose, [0, -61, -110], { top: 84, bottom: 108, tall: 12, sides: 4 });
    for (const s of SIDES) {
      m.box(wood, [s * 96, -118, -60], [62, 10, 90]);
      for (let z = -40; z <= 160; z += 40) {
        m.post(wood, [s * 61, -98, z], { top: 3, bottom: 3, tall: 24, sides: 6 });
        m.ball(lamp, [s * 61, -84, z], 7, [1, 1, 1], 6);
      }
      m.box(rose, [s * 66, -118, 0], [2, 8, 326]);
    }
    for (const x of [-30, 0, 30]) m.box(lamp, [x, -86, -64.4], [16, 20, 1]);
    m.box(lamp, [0, -108.4, 80], [56, 0.8, 56]);
    m.box(wood, [0, -108, 80], [48, 1.2, 48]);
  },

  tree: (m) => {
    const bark = m.stuff('bark', '#6d5138', 'rock', 0.2);
    const leaf = m.stuff('leaf', '#4b8c3c', 'rock', 0.26);
    const young = m.stuff('young', '#86b84c', 'rock', 0.28);
    const deck = m.stuff('deck', '#a9875c', 'panel', 0.24);
    const lamp = m.lamp('lamp', '#ffe08a');
    const green = m.lamp('green', '#b6ff7a');
    m.post(bark, [0, -20, -50], { top: 46, bottom: 74, tall: 320, sides: 9 });
    m.box(deck, [0, -74, 80], [170, 12, 170]);
    m.post(bark, [0, -100, 10], { top: 44, bottom: 24, tall: 40, sides: 8 });
    // Roots reaching out under it, and boughs.
    for (const [x, z, turn] of [[-74, -50, 1.2], [74, -50, -1.2]] as const) m.post(bark, [x, -160, z], { top: 38, bottom: 6, tall: 96, sides: 7, turn: [0, 0, -turn] });
    for (const [z, turn] of [[-120, 1.2], [20, -1.2]] as const) m.post(bark, [0, -160, z], { top: 38, bottom: 6, tall: 90, sides: 7, turn: [turn, 0, 0] });
    for (const s of SIDES) m.post(bark, [s * 60, 92, -60], { top: 14, bottom: 26, tall: 100, sides: 7, turn: [0, 0, -s * 1.15] });
    const crowns = STATION_HULLS.tree!.balls;
    crowns.forEach(({ at, radius }, i) => m.ball(i % 2 ? young : leaf, [at.x, at.y, at.z], radius * 2, [1, 0.9, 1], 8));
    // Lanterns hang below the leaves.
    crowns.forEach(({ at, radius }, i) => {
      for (let n = 0; n < 4; n++) {
        const angle = n * 1.57 + i;
        const [x, z] = [at.x + Math.cos(angle) * radius * 0.6, at.z + Math.sin(angle) * radius * 0.6];
        const y = at.y - radius * 0.86;
        m.post(bark, [x, y, z], { top: 1, bottom: 1, tall: 22, sides: 5 });
        m.ball(n % 2 ? lamp : green, [x, y - 13, z], 8, [1, 1, 1], 6);
      }
    });
    // Homes in the trunk, winding up.
    for (let i = 0; i < 22; i++) {
      const angle = i * 0.62;
      const y = -140 + i * 12;
      const out = 36 - i * 0.5;
      m.ball(lamp, [Math.sin(angle) * out, y, -50 + Math.cos(angle) * out], 7, [1, 1.3, 1], 6);
    }
    for (const [x, z] of CORNERS) m.box(green, [x * 78, -66, 80 + z * 78], [6, 6, 6]);
    m.hoop(lamp, [0, -67.5, 90], 64, 2);
  },

  pagoda: (m) => {
    const stone = m.stuff('stone', '#c9bda6', 'stone');
    const red = m.stuff('red', '#a03a2a', 'panel');
    const tiles = m.stuff('tiles', '#4a3a34', null, 0.2);
    const gold = m.stuff('gold', '#e0a93a', null, 0.36);
    const white = m.stuff('white', '#f2ece0', null, 0.28);
    const lamp = m.lamp('lamp', '#ffc76a');
    const flags = [['blue', '#3f7fd0'], ['white-flag', '#f4f4f4'], ['scarlet', '#d8402c'], ['green', '#3f9a50'], ['yellow', '#f0c430']].map(([name, colour]) => m.stuff(name!, colour!, null, 0.4));
    m.box(stone, [0, -118, 0], [420, 20, 420]);
    m.box(stone, [0, -138, 0], [330, 20, 330]);
    m.box(stone, [0, -156, 0], [230, 16, 230]);
    ROOFS.forEach(({ y, body, eaves }, i) => {
      m.box(red, [0, y - 16, -80], [body, 44, body]);
      m.post(tiles, [0, y + 14, -80], { top: (ROOFS[i + 1]?.body ?? 24) + 4, bottom: eaves, tall: 16, sides: 4 });
      m.box(gold, [0, y + 5, -80], [eaves + 1, 3, eaves + 1]);
      for (const [x, z] of CORNERS) m.ball(lamp, [x * eaves * 0.47, y - 2, -80 + z * eaves * 0.47], 7, [1, 1.3, 1], 6);
      m.box(lamp, [0, y - 16, -80 + body / 2 + 0.6], [body * 0.34, 26, 1]);
      for (const s of SIDES) m.box(lamp, [s * (body / 2 + 0.6), y - 16, -80], [1, 20, body * 0.5]);
    });
    for (let i = 0; i < 5; i++) m.post(gold, [0, 164 + i * 9, -80], { top: 14 - i * 2.4, bottom: 18 - i * 2.4, tall: 5, sides: 12 });
    m.ball(gold, [0, 211, -80], 9);
    // The wheel with eight spokes.
    m.hoop(gold, [0, 36, -196], 256, 12, true);
    m.hoop(gold, [0, 36, -196], 60, 7, true);
    for (let i = 0; i < 4; i++) m.post(gold, [0, 36, -196], { top: 6, bottom: 6, tall: 252, sides: 8, turn: [0, 0, (i * Math.PI) / 4] });
    for (let i = 0; i < 8; i++) m.ball(gold, [Math.sin((i * Math.PI) / 4) * 128, 36 + Math.cos((i * Math.PI) / 4) * 128, -196], 14, [1, 1, 0.7], 8);
    // Two small shrines beside the landing court.
    for (const s of SIDES) {
      m.box(stone, [s * 150, -102, 90], [56, 12, 56]);
      m.ball(white, [s * 150, -92, 90], 50, [1, 0.9, 1]);
      m.post(gold, [s * 150, -58, 90], { top: 1, bottom: 11, tall: 26, sides: 8 });
      for (const z of [40, 140]) m.post(red, [s * 190, -78, z], { top: 4, bottom: 4, tall: 60, sides: 6 });
      for (let i = 0; i < 15; i++) {
        const t = i / 14;
        m.box(flags[i % 5]!, [s * 190, -56 - Math.sin(t * Math.PI) * 12, 44 + t * 92], [0.8, 8, 5.2]);
      }
    }
    for (let z = 20; z <= 200; z += 30) for (const s of SIDES) m.ball(lamp, [s * 62, -104, z], 7, [1, 1, 1], 6);
    m.hoop(gold, [0, -107.6, 110], 80, 2.4);
  },

  pyramid: (m) => {
    const stone = m.stuff('stone', '#b9ab8c', 'stone', 0.18);
    const pale = m.stuff('pale', '#d8ccae', 'stone', 0.2);
    const red = m.stuff('red', '#a83c28', null, 0.24);
    const jade = m.lamp('jade', '#5fffc8');
    const fire = m.lamp('fire', '#ffb04a');
    m.box(stone, [0, -140, 0], [480, 20, 480]);
    TIERS.forEach(({ y, wide }, i) => {
      const cut = i < PASSAGE.tiers;
      const side = wide / 2 - PASSAGE.half;
      const slab = (of: StandardMaterial, at: number, tall: number, extra: number): void => {
        if (!cut) return m.box(of, [0, at, 0], [wide + extra, tall, wide + extra]);
        for (const s of SIDES) m.box(of, [s * (PASSAGE.half + side / 2 + extra / 4), at, 0], [side + extra / 2, tall, wide + extra]);
      };
      slab(stone, y, 40, 0);
      slab(i % 2 ? red : pale, y + 16.5, 6, 3);
      if (!cut) for (const [x, z] of CORNERS) m.box(jade, [x * (wide / 2 - 5), y + 23, z * (wide / 2 - 5)], [6, 6, 6]);
    });
    // Stairs up all four sides, with a wall each side of them.
    const from = TIERS[PASSAGE.tiers]!;
    const last = TIERS.at(-1)!;
    const steps = 25;
    for (let i = 0; i < steps; i++) {
      const y = from.y - 20 + (i + 0.5) * ((last.y - from.y + 40) / steps);
      const out = from.wide / 2 + 14 - (i / steps) * ((from.wide - last.wide) / 2);
      const tall = (last.y - from.y + 40) / steps;
      for (const s of SIDES) {
        m.box(pale, [0, y, s * (out - 14)], [52, tall, 30]);
        m.box(pale, [s * (out - 14), y, 0], [30, tall, 52]);
        for (const e of SIDES) {
          m.box(red, [e * 30, y + 3, s * (out - 14)], [8, tall + 5, 34]);
          m.box(red, [s * (out - 14), y + 3, e * 30], [34, tall + 5, 8]);
        }
      }
    }
    // The house at the top, and its tall comb.
    m.box(pale, [0, 176, 0], [104, 52, 80]);
    m.box(red, [0, 205, 0], [110, 7, 86]);
    m.box(stone, [0, 224, -8], [84, 48, 18]);
    for (let x = -30; x <= 30; x += 15) m.box(jade, [x, 230, 1.6], [7, 22, 1]);
    for (const x of [-30, 0, 30]) for (const s of SIDES) m.box(fire, [x, 170, s * 40.6], [14, 30, 1]);
    // Down the passage to where ships land.
    for (let z = -200; z <= 200; z += 40) for (const s of SIDES) m.box(jade, [s * 49.4, -106, z], [1, 22, 9]);
    for (const s of SIDES) {
      m.box(red, [0, -55, s * 212], [116, 12, 10]);
      for (const e of SIDES) {
        m.box(pale, [e * 58, -92, s * 224], [18, 76, 18]);
        m.box(fire, [e * 58, -50, s * 224], [10, 8, 10]);
      }
    }
    m.box(jade, [0, -129.4, 0], [56, 1, 56]);
    m.box(stone, [0, -129, 0], [48, 1, 48]);
  },

  forum: (m) => {
    const marble = m.stuff('marble', '#dad3c4', 'stone', 0.2);
    const white = m.stuff('white', '#efe9dc', null, 0.22);
    const roof = m.stuff('roof', '#b4593a', null, 0.2);
    const red = m.stuff('red', '#a01f2c', null, 0.32);
    const gold = m.stuff('gold', '#e2b04a', null, 0.4);
    const lamp = m.lamp('lamp', '#ffcf85');
    m.box(marble, [0, -82, 0], [320, 24, 640]);
    m.box(marble, [0, -104, 0], [260, 20, 560]);
    for (const { x, z } of COLUMNS) {
      m.post(white, [x, -2, z], { top: 14, bottom: 17, tall: 128, sides: 12 });
      m.box(white, [x, -67, z], [22, 7, 22]);
      m.box(white, [x, 63, z], [22, 7, 22]);
      m.ball(lamp, [x * 0.88, 40, z], 6, [1, 1, 1], 6);
    }
    for (const s of SIDES) {
      m.box(marble, [s * 112, 76, 48], [34, 20, 330]);
      m.box(gold, [s * 112, 87, 48], [38, 3, 334]);
      for (const z of [-72, 24, 120]) m.box(red, [s * 94.6, 34, z], [1, 58, 22]);
      m.box(marble, [s * 92, 14, 282], [72, 168, 52]);
      for (const e of [-22, 22]) m.post(white, [s * 92 + e, 6, 311], { top: 9, bottom: 11, tall: 150, sides: 10 });
      m.box(red, [s * 92, 40, 308.8], [16, 74, 1]);
    }
    m.box(marble, [0, 126, 282], [256, 56, 56]);
    m.box(gold, [0, 97, 282], [262, 5, 62]);
    m.box(gold, [0, 155, 282], [262, 4, 62]);
    m.box(gold, [0, 126, 310.8], [120, 20, 1]);
    // An eagle, more or less.
    m.ball(gold, [0, 168, 282], 16, [1, 1.3, 1], 8);
    for (const s of SIDES) m.post(gold, [s * 17, 174, 282], { top: 3, bottom: 13, tall: 32, sides: 6, turn: [0, 0, -s * 1.1] });
    // The temple.
    for (let i = 0; i < 4; i++) m.box(marble, [0, -66 + i * 6, -226 + (3 - i) * 5], [270, 7, 170]);
    m.box(marble, [0, 14, -250], [180, 112, 110]);
    m.box(marble, [0, 80, -228], [262, 20, 164]);
    m.box(gold, [0, 91, -228], [268, 3, 170]);
    m.gable(marble, [0, 92, -228], 256, 38, 160);
    m.gable(roof, [0, 96, -228], 266, 40, 154);
    for (const x of [-116, -70, -24, 24, 70, 116]) {
      m.post(white, [x, 14, -154], { top: 12, bottom: 14, tall: 112, sides: 12 });
      m.box(white, [x, 67, -154], [18, 6, 18]);
    }
    m.box(lamp, [0, 0, -194.4], [40, 76, 1]);
    for (let z = -110; z <= 250; z += 30) for (const s of SIDES) m.box(lamp, [s * 44, -69.4, z], [5, 1, 12]);
    m.box(red, [0, -69.6, 90], [66, 1, 66]);
    m.hoop(gold, [0, -69, 90], 52, 2);
  },
};

/** A station that could only have been built by one sort of people. Its shape is in `sim/hulls.ts`, for ships to bump into. */
export const buildLandmark = (scene: Scene, root: TransformNode, design: Landmark, noise: BaseTexture): Surface[] => {
  const mason = new Mason(scene, root, noise);
  BUILD[design](mason);
  mason.finish();
  return mason.surfaces;
};
