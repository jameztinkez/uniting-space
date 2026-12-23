import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Constants } from '@babylonjs/core/Engines/constants';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { ACACIAS, BUTTRESSES, COLUMNS, BRICKS, HUTS, type Landmark, PASSAGE, ROOFS, ROULETTE, SHARDS, SPIRES, STATION_HULLS, STUDS, TIERS, TOWN } from '../sim/hulls';
import { glow, paint } from './models';
import { Kit } from './station';
import { Surface, type SurfaceKind } from './surface';

type Size = [number, number, number];
interface Post { top: number; bottom: number; tall: number; sides?: number; turn?: Size }

/** What a landmark is put together with. Every material costs one draw, however much is made of it. */
class Mason {
  readonly surfaces: Surface[] = [];
  private readonly kit: Kit;
  private readonly moving: { node: TransformNode; axis: 'x' | 'y' | 'z'; rate: number; mason: Mason }[] = [];

  /** `colour` is that of whoever runs the place. */
  constructor(private readonly scene: Scene, private readonly root: TransformNode, private readonly noise: BaseTexture, readonly colour = '#d6dade') {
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

  /** Light in the air, that can be seen through. */
  haze(name: string, colour: string, alpha: number): StandardMaterial {
    const material = this.lamp(name, colour);
    material.alpha = alpha;
    material.alphaMode = Constants.ALPHA_ADD;
    material.backFaceCulling = false;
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

  /** Something that turns, `rate` radians a second, round the point it is given. Build it as if that point were the middle. */
  turning(at: Size, axis: 'x' | 'y' | 'z', rate: number): Mason {
    const node = new TransformNode(`${this.root.name}-turning-${this.moving.length}`, this.scene);
    node.parent = this.root;
    node.position.set(...at);
    const mason = new Mason(this.scene, node, this.noise);
    this.moving.push({ node, axis, rate, mason });
    return mason;
  }

  finish(): void {
    this.kit.finish();
    for (const { mason } of this.moving) mason.finish();
  }

  tick(time: number): void {
    for (const { node, axis, rate } of this.moving) node.rotation[axis] = (time * rate) % (Math.PI * 2);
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

  township: (m) => {
    const plank = m.stuff('plank', '#8d6a48', 'panel', 0.22);
    const dark = m.stuff('dark', '#5e432e', null, 0.2);
    const roof = m.stuff('roof', '#6f4a3a', null, 0.2);
    const paints = ['#a8492f', '#4f7a80', '#c39a4a'].map((c, i) => m.stuff(`paint-${i}`, c, null, 0.24));
    const white = m.stuff('white', '#b3a88f', null, 0.26);
    const lamp = m.lamp('lamp', '#ffc46a');
    m.box(plank, [0, -60, 0], [310, 20, 500]);
    m.box(dark, [0, -82, 0], [240, 24, 420]);
    TOWN.forEach(([x, z, tall, deep], i) => {
      const s = Math.sign(x);
      const face = x - s * 36;
      m.box(plank, [x, -50 + tall / 2, z], [70, tall, deep]);
      // A front taller than the building behind it, with a sign across the top.
      m.box(paints[i % 3]!, [face, -42 + tall / 2, z], [4, tall + 16, deep + 2]);
      m.box(white, [face, -34 + tall, z], [5.4, 4, deep + 4]);
      m.box(white, [face - s * 2.4, -46 + tall, z], [1, 9, deep * 0.62]);
      // A porch on posts.
      m.box(roof, [face - s * 9, -18, z], [18, 2.4, deep]);
      for (const e of [-0.46, 0, 0.46]) m.box(white, [face - s * 16.6, -34, z + e * deep], [2, 32, 2]);
      for (const e of [-0.3, 0.3]) {
        m.box(lamp, [face - s * 2.3, -33, z + e * deep], [1, 17, 13]);
        m.box(lamp, [face - s * 2.3, -4, z + e * deep], [1, 13, 11]);
        m.ball(lamp, [face - s * 16.6, -21.5, z + e * deep], 4, [1, 1, 1], 6);
      }
      m.box(dark, [face - s * 2.3, -38, z], [1, 24, 13]);
    });
    // The town hall, with a clock and a bell.
    m.box(white, [0, -6, -212], [112, 88, 58]);
    m.gable(roof, [0, 38, -212], 122, 32, 62);
    m.box(white, [0, 74, -212], [36, 76, 36]);
    m.post(roof, [0, 124, -212], { top: 0, bottom: 44, tall: 28, sides: 4 });
    m.post(lamp, [0, 90, -193.4], { top: 24, bottom: 24, tall: 1, sides: 20, turn: [Math.PI / 2, 0, 0] });
    m.box(dark, [0, 94, -192.6], [2, 9, 0.6]);
    m.box(dark, [3.4, 90, -192.6], [7, 2, 0.6]);
    m.box(dark, [0, -34, -182.6], [22, 32, 1]);
    for (const x of [-38, 38]) for (const y of [-28, 12]) m.box(lamp, [x, y, -182.6], [15, 20, 1]);
    // The water tower.
    for (const [x, z] of CORNERS) m.box(dark, [-112 + x * 25, -14, 172 + z * 25], [5, 72, 5]);
    for (const y of [-26, 4]) for (const z of [-25, 25]) m.box(dark, [-112, y, 172 + z], [50, 3, 3]);
    m.post(plank, [-112, 48, 172], { top: 74, bottom: 74, tall: 52, sides: 18 });
    for (const y of [30, 48, 66]) m.hoop(dark, [-112, y, 172], 74, 2.6);
    m.post(roof, [-112, 82, 172], { top: 0, bottom: 82, tall: 17, sides: 18 });
    // The wind pump. It turns, though there is no wind.
    for (const [x, z] of CORNERS) m.post(dark, [112 + x * 7.5, 30, 172 + z * 7.5], { top: 2.6, bottom: 4, tall: 160, sides: 4, turn: [-z * 0.03, 0, x * 0.03] });
    for (let y = -30; y <= 90; y += 30) for (const z of [-7, 7]) m.box(dark, [112, y, 172 + z], [15, 2, 2]);
    m.box(dark, [112, 122, 176], [5, 5, 26]);
    m.box(paints[0]!, [112, 122, 156], [1.6, 22, 24]);
    const fan = m.turning([112, 122, 190], 'z', 0.7);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      fan.post(white, [-Math.sin(a) * 27, Math.cos(a) * 27, 0], { top: 10, bottom: 4, tall: 28, sides: 3, turn: [0, 0, a] });
    }
    fan.hoop(dark, [0, 0, 0], 56, 1.6, true);
    fan.ball(dark, [0, 0, 0], 10, [1, 1, 0.8], 8);
    for (const [x, z] of CORNERS) m.ball(lamp, [x * 34, -47, 100 + z * 34], 5, [1, 1, 1], 6);
    m.box(dark, [0, -49.6, 100], [60, 0.8, 60]);
    for (let z = 150; z <= 240; z += 18) for (const s of SIDES) m.box(lamp, [s * 30, -49.4, z], [4, 1, 8]);
  },

  lighthouse: (m) => {
    const rock = m.stuff('rock', '#6a6f72', 'rock', 0.18);
    const quay = m.stuff('quay', '#86837a', 'stone', 0.22);
    const white = m.stuff('white', '#bdb9ae', null, 0.3);
    const red = m.stuff('red', '#b8322a', null, 0.32);
    const slate = m.stuff('slate', '#3f5560', null, 0.24);
    const lamp = m.lamp('lamp', '#fff0b4');
    const green = m.lamp('green', '#6dffb0');
    const beam = m.haze('beam', '#ffe9a8', 0.005);
    m.box(quay, [0, -102, 40], [290, 18, 310]);
    m.post(rock, [0, -134, -30], { top: 225, bottom: 120, tall: 46, sides: 8 });
    for (const [x, z, w] of [[-96, -92, 52], [98, -96, 58], [58, -112, 46], [-54, -112, 44]] as const) m.ball(rock, [x, -88, z], w, [1, 0.7, 1], 3);
    // Bands of red and white, narrower as they go up.
    const width = (y: number): number => 92 - ((y + 93) / 270) * 32;
    for (let i = 0; i < 6; i++) {
      const [low, high] = [-93 + i * 45, -48 + i * 45];
      m.post(i % 2 ? red : white, [0, (low + high) / 2, -100], { top: width(high), bottom: width(low), tall: 45, sides: 24 });
      if (i > 0 && i < 6) m.box(lamp, [0, low + 22, -100 + width(low + 22) / 2], [8, 15, 2]);
    }
    m.box(slate, [0, -76, -53], [22, 34, 3]);
    m.post(slate, [0, 182, -100], { top: 102, bottom: 84, tall: 8, sides: 24 });
    m.hoop(white, [0, 199, -100], 98, 2);
    for (let i = 0; i < 12; i++) m.box(white, [Math.sin(i * 0.524) * 49, 192, -100 + Math.cos(i * 0.524) * 49], [1.8, 14, 1.8]);
    m.post(lamp, [0, 205, -100], { top: 40, bottom: 40, tall: 36, sides: 12 });
    for (let i = 0; i < 6; i++) m.box(slate, [Math.sin(i * 1.047) * 21, 205, -100 + Math.cos(i * 1.047) * 21], [3, 38, 3]);
    m.post(red, [0, 234, -100], { top: 5, bottom: 54, tall: 22, sides: 24 });
    m.ball(red, [0, 246, -100], 9, [1, 1, 1], 8);
    const light = m.turning([0, 206, -100], 'y', 0.45);
    // Beams of different lengths, one inside another, so the light fades as it goes.
    for (const s of SIDES) for (let long = 268; long > 30; long -= 18) light.post(beam, [s * (20 + long / 2), 0, 0], { top: 16 + long * 0.19, bottom: 16, tall: long, sides: 20, turn: [0, 0, -s * Math.PI / 2] });
    // The keepers' cottages.
    for (const [x, y, z, w, h, d] of [[-104, -68, -56, 66, 50, 84], [104, -70, -40, 62, 46, 70]] as const) {
      m.box(white, [x, y - 6, z], [w, h - 12, d]);
      m.gable(slate, [x, y + h / 2 - 13, z], w + 8, 26, d + 6);
      m.box(red, [x + 16, y + h / 2 + 6, z - 14], [9, 20, 9]);
      for (const e of [-0.27, 0.27]) m.box(lamp, [x + e * w, y - 6, z + d / 2 + 0.6], [12, 13, 1]);
      for (const e of [-0.3, 0, 0.3]) m.box(lamp, [x - Math.sign(x) * (w / 2 + 0.6), y - 6, z + e * d], [1, 13, 12]);
    }
    // Harbour walls, with a light on the end of each. Red to one side and green to the other, as at sea.
    for (const s of SIDES) {
      m.box(quay, [s * 134, -80, 110], [22, 28, 170]);
      m.post(s < 0 ? red : white, [s * 134, -48, 186], { top: 11, bottom: 15, tall: 36, sides: 12 });
      m.ball(s < 0 ? lamp : green, [s * 134, -27, 186], 11, [1, 1, 1], 8);
      for (let z = 40; z <= 160; z += 30) m.post(slate, [s * 116, -88, z], { top: 7, bottom: 5, tall: 10, sides: 8 });
      // Boats pulled up beside the wall.
      for (const [z, of] of [[64, red], [112, slate]] as const) {
        m.ball(of, [s * 98, -87, z], 13, [1, 0.8, 2.4], 8);
        m.post(white, [s * 98, -70, z], { top: 1.4, bottom: 1.4, tall: 30, sides: 5 });
      }
    }
    m.hoop(lamp, [0, -92.4, 100], 72, 2.4);
    for (let z = 145; z <= 190; z += 15) for (const s of SIDES) m.box(green, [s * 34, -92.4, z], [4, 1.4, 7]);
  },

  sphinx: (m) => {
    const sand = m.stuff('sand', '#c9a565', 'stone', 0.2);
    const pale = m.stuff('pale', '#e0c48a', null, 0.24);
    const gold = m.stuff('gold', '#ecb63a', null, 0.42);
    const blue = m.stuff('blue', '#1f56a8', null, 0.42);
    const dark = m.stuff('dark', '#2a2018', null, 0.1);
    const fire = m.lamp('fire', '#ffb75a');
    const eye = m.lamp('eye', '#7fe8ff');
    m.box(sand, [0, -130, 0], [300, 24, 540]);
    m.box(sand, [0, -150, 0], [230, 16, 430]);
    m.box(gold, [0, -121, 0], [303, 3, 543]);
    // A lion lying down.
    m.ball(sand, [0, -62, -140], 124, [1, 0.92, 1.85], 16);
    m.box(sand, [0, -92, -140], [118, 52, 210]);
    for (const s of SIDES) {
      m.ball(sand, [s * 64, -80, -196], 88, [0.76, 0.94, 1.3], 14);
      m.box(sand, [s * 80, -100, 113], [34, 36, 220]);
      m.ball(sand, [s * 80, -99, 222], 37, [1, 1, 0.7], 10);
      for (const x of [-9, 0, 9]) m.box(dark, [s * 80 + x, -104, 233.6], [1.6, 20, 3]);
      m.box(gold, [s * 80, -100, 60], [36, 38, 8]);
      m.box(blue, [s * 80, -100, 70], [36, 38, 5]);
    }
    m.post(sand, [0, -40, -20], { top: 84, bottom: 116, tall: 156, sides: 4 });
    // A wide collar, then the face and the striped cloth round it.
    for (let i = 0; i < 5; i++) m.post(i % 2 ? blue : gold, [0, 10 + i * 7, -14], { top: 100 - i * 5, bottom: 106 - i * 5, tall: 7, sides: 4 });
    m.ball(pale, [0, 92, 6], 74, [0.94, 1.22, 0.94], 16);
    m.post(pale, [0, 46, 0], { top: 44, bottom: 52, tall: 34, sides: 12 });
    for (let i = 0; i < 12; i++) {
      const y = 25 + i * 9.6;
      m.box(i % 2 ? blue : gold, [0, y, -20], [130 - Math.max(0, i - 5) ** 2 * 1.2 - (i < 3 ? (3 - i) * 5 : 0), 9.8, 46]);
    }
    for (const s of SIDES) for (let i = 0; i < 7; i++) m.box(i % 2 ? blue : gold, [s * 44, 24 + i * 9.6, 10], [18, 9.8, 26]);
    m.box(gold, [0, 128, 4], [76, 9, 70]);
    m.ball(gold, [0, 134, -8], 66, [1, 0.6, 1], 12);
    m.post(gold, [0, 138, 38], { top: 3, bottom: 8, tall: 26, sides: 8 });
    m.ball(blue, [0, 150, 39], 9, [1, 1.3, 1], 8);
    for (const s of SIDES) {
      m.ball(eye, [s * 14, 100, 37.4], 9, [1.5, 0.7, 0.6], 8);
      m.box(dark, [s * 15, 107, 38], [18, 2.4, 3]);
      m.box(dark, [s * 25, 99, 33], [10, 2, 5]);
    }
    m.post(pale, [0, 90, 42], { top: 4, bottom: 11, tall: 20, sides: 4 });
    m.box(dark, [0, 71, 37], [18, 2.4, 3]);
    m.post(gold, [0, 40, 34], { top: 9, bottom: 13, tall: 32, sides: 8 });
    // The door between the paws, with a bowl of fire each side.
    m.box(gold, [0, -90, 38.6], [52, 58, 2]);
    m.box(dark, [0, -94, 39.4], [40, 48, 2]);
    m.box(fire, [0, -94, 40.6], [22, 40, 1]);
    for (const s of SIDES) {
      m.post(gold, [s * 44, -106, 52], { top: 14, bottom: 7, tall: 22, sides: 10 });
      m.post(fire, [s * 44, -86, 52], { top: 0, bottom: 11, tall: 18, sides: 8 });
      // Obelisks at the front corners.
      m.box(sand, [s * 128, -110, 224], [38, 16, 38]);
      m.post(sand, [s * 128, -16, 224], { top: 15, bottom: 23, tall: 172, sides: 4 });
      m.post(gold, [s * 128, 80, 224], { top: 0, bottom: 15, tall: 20, sides: 4 });
      for (let y = -80; y <= 50; y += 26) m.box(blue, [s * 128, y, 224], [21.4 - (y + 80) * 0.045, 4, 21.4 - (y + 80) * 0.045]);
      for (let z = 80; z <= 250; z += 28) m.box(fire, [s * 46, -117.4, z], [4, 1.4, 9]);
    }
    m.hoop(gold, [0, -117.6, 140], 70, 2.6);
  },

  casino: (m) => {
    const deck = m.stuff('deck', '#3d4060', 'panel', 0.2);
    const dark = m.stuff('dark', '#1d1f33', null, 0.24);
    const white = m.stuff('white', '#bdbbca', null, 0.5);
    const crimson = m.stuff('crimson', '#c01c3c', null, 0.44);
    const gold = m.stuff('gold', '#e8b440', null, 0.44);
    const pink = m.lamp('pink', '#ff3fb4');
    const cyan = m.lamp('cyan', '#38f0ff');
    const yellow = m.lamp('yellow', '#ffe45c');
    m.box(deck, [0, -110, 0], [340, 24, 420]);
    m.box(dark, [0, -130, 0], [250, 16, 320]);
    for (const [y, of] of [[-100, pink], [-119, cyan]] as const) {
      for (const s of SIDES) {
        m.box(of, [s * 170.6, y, 0], [2, 3, 422]);
        m.box(of, [0, y, s * 210.6], [342, 3, 2]);
      }
    }
    m.box(dark, [0, -10, -150], [210, 176, 90]);
    m.box(dark, [0, 110, -150], [130, 64, 70]);
    m.box(dark, [0, 162, -150], [80, 40, 50]);
    // Lines of light up and round the tower.
    for (const [w, d, low, high] of [[210, 90, -94, 78], [130, 70, 78, 142], [80, 50, 142, 182]] as const) {
      for (const [x, z] of CORNERS) m.box(pink, [(x * w) / 2, (low + high) / 2, -150 + (z * d) / 2], [3, high - low, 3]);
      for (const s of SIDES) {
        m.box(cyan, [0, high, -150 + (s * d) / 2], [w, 3, 3]);
        m.box(cyan, [(s * w) / 2, high, -150], [3, 3, d]);
        for (let y = low + 16; y < high - 8; y += 16) for (let z = -d / 2 + 14; z <= d / 2 - 12; z += 18) m.box(yellow, [s * (w / 2 + 0.5), y, -150 + z], [1, 6, 9]);
      }
      for (let y = low + 16; y < high - 8; y += 16) for (let x = -w / 2 + 14; x <= w / 2 - 12; x += 20) m.box(yellow, [x, y, -150 - d / 2 - 0.5], [11, 6, 1]);
    }
    m.post(pink, [0, 210, -150], { top: 2, bottom: 8, tall: 56, sides: 8 });
    for (const y of [192, 206, 220]) m.hoop(cyan, [0, y, -150], 30 - (y - 192) * 0.7, 2);
    // The wheel, always turning.
    const wheel = m.turning([0, ROULETTE.y, ROULETTE.z], 'z', 0.22);
    const half = ROULETTE.across / 2;
    wheel.post(gold, [0, 0, 0], { top: ROULETTE.across, bottom: ROULETTE.across, tall: 12, sides: 48, turn: [Math.PI / 2, 0, 0] });
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      wheel.post(i === 0 ? cyan : i % 2 ? crimson : dark, [-Math.sin(a) * half * 0.7, Math.cos(a) * half * 0.7, 6], { top: 23, bottom: 12, tall: half * 0.44, sides: 4, turn: [0, 0, a] });
      wheel.ball(yellow, [-Math.sin(a) * half * 0.96, Math.cos(a) * half * 0.96, 6], 5, [1, 1, 1], 6);
    }
    wheel.ball(gold, [0, 0, 8], half * 0.62, [1, 1, 0.45], 14);
    for (let i = 0; i < 2; i++) wheel.post(gold, [0, 0, 20], { top: 6, bottom: 6, tall: half * 0.8, sides: 8, turn: [0, 0, (i * Math.PI) / 2] });
    m.ball(white, [70, ROULETTE.y + 66, ROULETTE.z + 14], 11, [1, 1, 1], 10);
    // Two dice.
    const spots = [[[0, 0]], [[-1, -1], [1, 1]], [[-1, -1], [0, 0], [1, 1]], [[-1, -1], [1, 1], [-1, 1], [1, -1]], [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], [[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0]]];
    for (const s of SIDES) {
      const [x, y, z] = [s * 122, -65, 14];
      m.box(s < 0 ? white : crimson, [x, y, z], [66, 66, 66]);
      const ink = s < 0 ? dark : white;
      for (const [a, b] of spots[s < 0 ? 4 : 1]!) m.ball(ink, [x + a! * 19, y + b! * 19, z + 33], 13, [1, 1, 0.2], 8);
      for (const [a, b] of spots[s < 0 ? 2 : 5]!) m.ball(ink, [x + a! * 19, y + 33, z + b! * 19], 13, [1, 0.2, 1], 8);
      for (const [a, b] of spots[s < 0 ? 3 : 2]!) m.ball(ink, [x - s * 33, y + b! * 19, z + a! * 19], 13, [0.2, 1, 1], 8);
      for (const [a, b] of spots[s < 0 ? 1 : 3]!) m.ball(ink, [x + s * 33, y + b! * 19, z + a! * 19], 13, [0.2, 1, 1], 8);
      // The arch.
      m.box(dark, [s * 122, -30, 176], [26, 136, 26]);
      for (const [a, b] of CORNERS) m.box(a * s < 0 ? cyan : pink, [s * 122 + a * 13, -30, 176 + b * 13], [2.4, 136, 2.4]);
    }
    m.box(dark, [0, 52, 176], [290, 32, 28]);
    m.box(dark, [0, 80, 176], [130, 30, 16]);
    for (const z of SIDES) {
      for (const y of [36, 68]) m.box(pink, [0, y, 176 + z * 14], [292, 3, 2.4]);
      for (let x = -132; x <= 132; x += 12) m.ball(yellow, [x, 52, 176 + z * 14.6], 6, [1, 1, 0.6], 6);
      m.box(cyan, [0, 95, 176 + z * 8], [132, 3, 2.4]);
      // Clubs, diamonds and so on would be hard to read from here, so: four diamonds.
      for (const x of [-42, -14, 14, 42]) m.post(x % 4 ? pink : cyan, [x, 81, 176 + z * 8.4], { top: 11, bottom: 11, tall: 1.4, sides: 4, turn: [Math.PI / 2, Math.PI / 4, 0] });
    }
    m.hoop(cyan, [0, -97.4, 80], 78, 2.6);
    m.hoop(pink, [0, -97.4, 80], 62, 2);
    for (let z = 130; z <= 200; z += 14) for (const s of SIDES) m.box(yellow, [s * 38, -97.4, z], [4, 1.4, 7]);
  },

  /** A funnel full of fire, a tank that glows through its ribs, and rows of bottles to put the light in. */
  siphon: (m) => {
    const [iron, plate, brass] = [m.stuff('iron', '#565b68', 'panel', 0.3), m.stuff('plate', '#8a8580', 'panel', 0.3), m.stuff('brass', '#c08a3c', null, 0.26)];
    const [fire, lamp, glare] = [m.lamp('fire', '#ffd98a'), m.lamp('lamp', '#ffb45c'), m.haze('glare', '#7a4a1c', 0.5)];
    m.post(iron, [0, -150, 0], { top: 110, bottom: 430, tall: 180, sides: 32 });
    m.post(fire, [0, -241, 0], { top: 380, bottom: 380, tall: 3, sides: 32 });
    for (const [y, across] of [[-238, 432], [-180, 322], [-120, 212]] as const) m.hoop(brass, [0, y, 0], across, 14);
    for (let i = 0; i < 12; i++) {
      const turn = (i / 12) * Math.PI * 2;
      m.post(plate, [Math.cos(turn) * 140, -148, Math.sin(turn) * 140], { top: 14, bottom: 22, tall: 230, sides: 6, turn: [-Math.sin(turn) * 0.72, 0, Math.cos(turn) * 0.72] });
    }
    // The tank, with fire going round inside it.
    m.ball(fire, [0, 20, 0], 184, [1, 1, 1], 20);
    m.ball(glare, [0, 20, 0], 226, [1, 1, 1], 20);
    for (let i = 0; i < 4; i++) m.post(iron, [0, 20, 0], { top: 208, bottom: 208, tall: 13, sides: 32, turn: [Math.PI / 2, 0, (i / 4) * Math.PI + 0.39] });
    for (const y of [-50, 90]) m.hoop(brass, [0, y, 0], 164, 16);
    m.post(iron, [0, 152, 0], { top: 52, bottom: 104, tall: 72, sides: 16 });
    m.post(plate, [0, 215, 0], { top: 10, bottom: 34, tall: 72, sides: 10 });
    m.ball(lamp, [0, 254, 0], 16);
    // Bottles of light at the ends of the pipes, waiting to be collected.
    for (const s of SIDES) {
      m.post(plate, [s * 150, 20, 0], { top: 30, bottom: 30, tall: 130, sides: 12, turn: [0, 0, Math.PI / 2] });
      m.box(iron, [s * 226, 20, 0], [12, 186, 70]);
      for (let row = 0; row < 4; row++) for (const z of [-22, 22]) for (const side of SIDES) {
        m.post(fire, [s * 226 + side * 13, -52 + row * 46, z], { top: 14, bottom: 14, tall: 28, sides: 10 });
        m.post(brass, [s * 226 + side * 13, -34 + row * 46, z], { top: 7, bottom: 16, tall: 9, sides: 10 });
      }
      m.post(plate, [s * 60, 20, -150], { top: 26, bottom: 26, tall: 120, sides: 12, turn: [Math.PI / 2, 0, 0] });
      m.box(iron, [s * 60, 20, -224], [72, 148, 38]);
      for (const y of [-30, 10, 50]) m.box(lamp, [s * 60, y, -243.4], [44, 8, 1]);
    }
    // Somewhere to land.
    m.box(plate, [0, -6, 176], [150, 14, 160]);
    m.box(iron, [0, 20, 96], [60, 40, 26]);
    m.box(lamp, [0, 18, 109.4], [22, 28, 1]);
    for (const s of SIDES) {
      m.box(brass, [s * 71, 1.6, 176], [6, 2, 156]);
      for (let i = 0; i < 5; i++) m.ball(lamp, [s * 60, 3, 116 + i * 32], 6, [1, 1, 1], 8);
    }
    const wheel = m.turning([0, 120, 0], 'y', 0.35);
    wheel.hoop(brass, [0, 0, 0], 250, 9);
    for (let i = 0; i < 6; i++) wheel.box(iron, [Math.cos((i / 6) * Math.PI * 2) * 125, 0, Math.sin((i / 6) * Math.PI * 2) * 125], [18, 22, 18]);
  },
  /** A football boot in the colours of its club, laced up and never worn. */
  boot: (m) => {
    const [upper, white, sole] = [m.stuff('upper', m.colour, null, 0.3), m.stuff('white', '#f2f1ea', null, 0.28), m.stuff('sole', '#23262b', null, 0.3)];
    const [steel, inside, lamp] = [m.stuff('steel', '#aab2ba', null, 0.26), m.stuff('inside', '#15171b', null, 0.1), m.lamp('lamp', '#fff6d8')];
    m.post(sole, [0, -126, -106], { top: 138, bottom: 128, tall: 22, sides: 28 });
    m.post(sole, [0, -126, 142], { top: 146, bottom: 136, tall: 22, sides: 28 });
    m.box(sole, [0, -126, 18], [122, 22, 250]);
    for (const x of [-46, 46]) for (const z of STUDS) m.post(steel, [x, -150, z], { top: 25, bottom: 16, tall: 28, sides: 12 });
    // The foot: round at the toe and the heel, and sloping up to the ankle.
    m.ball(upper, [0, -112, 132], 146, [1, 0.8, 1.08], 24);
    m.ball(upper, [0, -98, -106], 142, [0.98, 0.9, 1], 24);
    m.post(upper, [0, -119, 10], { top: 132, bottom: 132, tall: 250, sides: 28, turn: [Math.PI / 2, 0, 0] });
    m.post(upper, [0, 8, -98], { top: 118, bottom: 142, tall: 226, sides: 28 });
    m.post(inside, [0, 122.5, -98], { top: 104, bottom: 104, tall: 2, sides: 28 });
    m.hoop(white, [0, 121, -98], 118, 18);
    m.ball(upper, [0, -66, -40], 118, [1, 0.72, 0.9], 18);
    // A flat place on the toe, to land on.
    m.post(white, [0, -50, 118], { top: 92, bottom: 104, tall: 5, sides: 28 });
    m.post(upper, [0, -47.2, 118], { top: 76, bottom: 76, tall: 1.2, sides: 28 });
    for (let i = 0; i < 12; i++) m.ball(lamp, [Math.cos(i * 0.5236) * 42, -46, 118 + Math.sin(i * 0.5236) * 42], 5, [1, 1, 1], 6);
    // The tongue, and laces done up in crosses, with a bow at the top.
    m.box(white, [0, 58, -30], [50, 150, 9]);
    for (let i = 0; i < 6; i++) for (const s of SIDES) {
      m.post(white, [0, 2 + i * 21, -23], { top: 6, bottom: 6, tall: 64, sides: 8, turn: [0, 0, s * 1.05] });
      m.ball(steel, [s * 30, 2 + i * 21 - 10, -28], 9, [1, 1, 0.8], 8);
    }
    for (const s of SIDES) {
      m.ball(white, [s * 22, 124, -18], 34, [1.2, 0.55, 0.3], 12);
      m.post(white, [s * 14, 100, -17], { top: 4, bottom: 5, tall: 44, sides: 8, turn: [0, 0, s * 0.5] });
      // A number on the heel would be too much. A plain band will do.
      m.box(white, [s * 70, -78, 20], [4, 46, 26]);
    }
    m.box(white, [0, 60, -156], [22, 90, 6]);
  },
  /** A referee's whistle, with the pea still rattling round in it. */
  whistle: (m) => {
    const [steel, dark, band] = [m.stuff('steel', m.colour, null, 0.3), m.stuff('dark', '#1a1d22', null, 0.12), m.stuff('band', '#2f8a45', null, 0.3)];
    const [white, lamp] = [m.stuff('white', '#f2f1ea', null, 0.28), m.lamp('lamp', '#fff6d8')];
    const across: Size = [0, 0, Math.PI / 2];
    m.post(steel, [0, -145, -70], { top: 190, bottom: 190, tall: 112, sides: 40, turn: across });
    for (const s of SIDES) {
      m.post(band, [s * 58, -145, -70], { top: 190, bottom: 190, tall: 5, sides: 40, turn: across });
      m.post(steel, [s * 61, -145, -70], { top: 148, bottom: 148, tall: 3, sides: 40, turn: across });
      // A window on each side, to see the pea through.
      m.post(dark, [s * 62.6, -145, -70], { top: 116, bottom: 116, tall: 2, sides: 32, turn: across });
    }
    const pea = m.turning([0, -145, -70], 'x', 1.7);
    for (const s of SIDES) pea.ball(pea.stuff('cork', '#c9955a', null, 0.4), [s * 60, 36, 0], 36, [0.5, 1, 1]);
    m.box(steel, [0, -78, 66], [110, 56, 268]);
    m.box(band, [0, -78, 180], [116, 62, 14]);
    m.box(dark, [0, -78, 200.6], [88, 26, 2]);
    // The slot that the noise comes out of, behind the landing place.
    m.box(dark, [0, -49.6, 8], [84, 2, 26]);
    m.box(white, [0, -49.4, 100], [76, 1.6, 76]);
    m.box(steel, [0, -48.8, 100], [64, 1.4, 64]);
    for (const s of SIDES) for (let i = 0; i < 6; i++) m.ball(lamp, [s * 48, -48, 46 + i * 24], 5, [1, 1, 1], 6);
    // A ring at the back, and what is left of its string.
    m.hoop(white, [0, -66, -196], 58, 9, true);
    m.post(band, [0, -108, -204], { top: 6, bottom: 6, tall: 70, sides: 8 });
  },
  /** A black and white cat on a cushion, with a collar in the colours of the house. */
  cat: (m) => {
    const [black, white, cushion] = [m.stuff('black', '#17171b', null, 0.35), m.stuff('white', '#f3f3f1', null, 0.3), m.stuff('cushion', m.colour, null, 0.26)];
    const [pink, eye, gold, lamp] = [m.stuff('pink', '#eda3b6', null, 0.4), m.lamp('eye', '#dfe9dc'), m.lamp('gold', '#ffd36a'), m.lamp('lamp', '#ffffff')];
    m.ball(cushion, [0, -102, 16], 100, [2.8, 0.44, 3], 20);
    m.box(cushion, [0, -102, 16], [246, 36, 266]);
    for (const [x, z] of CORNERS) m.ball(gold, [x * 126, -102, 16 + z * 136], 22);
    // Haunches, a straight back, and a white front.
    m.ball(black, [0, -22, -66], 128, [0.98, 1.24, 0.86], 22);
    for (const s of SIDES) {
      m.ball(black, [s * 46, -56, -54], 76, [0.8, 0.9, 1.25], 16);
      m.post(black, [s * 27, -46, -14], { top: 34, bottom: 30, tall: 64, turn: [-0.18, 0, 0] });
      m.ball(white, [s * 34, -72, 18], 40, [0.92, 0.66, 1.5], 14);
      for (const t of [-1, 0, 1]) m.ball(black, [s * 34 + t * 9, -70, 46], 3.4, [0.6, 3, 1.2], 6);
    }
    m.ball(white, [0, 0, -36], 84, [0.76, 1.32, 0.72], 18);
    // The head.
    m.ball(black, [0, 98, -48], 114, [1.06, 0.94, 0.94], 26);
    m.ball(white, [0, 80, -10], 56, [1.1, 0.74, 0.72], 16);
    m.ball(white, [0, 112, -1], 30, [0.36, 1.5, 0.4], 12);
    for (const s of SIDES) {
      m.post(black, [s * 36, 154, -52], { top: 0, bottom: 44, tall: 52, sides: 20, turn: [0, 0, -s * 0.3] });
      m.post(pink, [s * 34, 150, -44], { top: 0, bottom: 27, tall: 36, sides: 20, turn: [0, 0, -s * 0.3] });
      m.ball(eye, [s * 24, 108, 0.5], 21, [1.05, 0.9, 0.4], 14);
      m.ball(black, [s * 24, 108, 4], 13, [0.4, 1.25, 0.4], 10);
      for (const up of [-1, 0, 1]) m.post(white, [s * 50, 80 + up * 6, 6], { top: 1.2, bottom: 1.6, tall: 62, sides: 6, turn: [0, 0, Math.PI / 2 + s * up * 0.16] });
    }
    m.ball(pink, [0, 88, 11.5], 11, [1.2, 0.8, 0.7], 10);
    // A collar, with a bell on it.
    m.hoop(cushion, [0, 50, -48], 78, 13);
    m.ball(gold, [0, 40, -4], 17);
    // The tail, wrapped neatly round to the front.
    for (let i = 0; i < 16; i++) {
      const at = -2.6 + i * 0.15;
      m.ball(i > 12 ? white : black, [Math.cos(at) * -84, -70, -40 + Math.sin(at) * 62], 27 - i * 0.4, [1, 1, 1], 10);
    }
    for (const s of SIDES) for (let i = 0; i < 5; i++) m.ball(lamp, [s * 52, -80, 66 + i * 22], 6, [1, 1, 1], 8);
  },
  /** A lion asleep on a flat rock, with its chin nearly on its paws. */
  lion: (m) => {
    const [gold, cream, mane, dark] = [m.stuff('gold', '#dca34e', null, 0.5), m.stuff('cream', '#f3dcae', null, 0.5), m.stuff('mane', '#7a3d17', null, 0.5), m.stuff('dark', '#4a2410', null, 0.2)];
    const [tuft, rock, lamp, snore] = [m.stuff('tuft', '#96521f', null, 0.5), m.stuff('rock', '#a98462', 'stone', 0.14), m.lamp('lamp', '#ffe2a0'), m.lamp('snore', '#fff1cf')];
    m.post(rock, [0, -102, 6], { top: 284, bottom: 250, tall: 40, sides: 9 });
    m.box(rock, [0, -103, 6], [236, 37, 330]);
    // The body, the haunches, and a tail that hangs over the edge.
    m.ball(gold, [0, -26, -72], 140, [1, 0.88, 1.36], 24);
    for (const s of SIDES) {
      m.ball(gold, [s * 54, -46, -110], 96, [0.72, 0.86, 1.12], 18);
      m.ball(gold, [s * 66, -72, -62], 34, [0.9, 0.62, 1.7], 14);
      m.post(gold, [s * 64, -62, 58], { top: 30, bottom: 36, tall: 140, turn: [Math.PI / 2, 0, 0] });
      m.ball(gold, [s * 66, -66, 136], 42, [1, 0.74, 1.2], 16);
      for (const t of [-1, 0, 1]) m.ball(dark, [s * 66 + t * 9, -66, 159], 3.6, [0.6, 3, 1.4], 6);
    }
    for (let i = 0; i < 22; i++) m.ball(gold, [58 + i * 4, -66 - Math.max(0, i - 12) ** 2 * 0.64, -140 + i * 2.4], 16, [1, 1, 1], 10);
    m.ball(mane, [146, -116, -88], 34, [0.8, 1.5, 0.8], 12);
    // Two rows of mane, then the face.
    for (const [of, many, near, far, z, wide] of [[mane, 17, 34, 84, 2, 34], [tuft, 15, 32, 70, 22, 27]] as const) for (let i = 0; i < many; i++) {
      const [turn, long] = [((i + 0.5) / many) * Math.PI * 2, (far - near) * (0.9 + ((i * 7) % 5) * 0.05)];
      m.post(of, [Math.sin(turn) * (near + long / 2), 20 + Math.cos(turn) * (near + long / 2), z], { top: 3, bottom: wide, tall: long, sides: 10, turn: [0, 0, -turn] });
    }
    m.ball(mane, [0, 20, 0], 108, [1, 1, 0.7], 20);
    m.ball(gold, [0, 20, 30], 92, [1, 0.94, 0.86], 26);
    for (const s of SIDES) {
      m.ball(gold, [s * 36, 60, 24], 30, [1, 1, 0.5], 14);
      m.ball(cream, [s * 11, 2, 72], 30, [1, 0.8, 0.9], 16);
      // Shut tight.
      for (let i = -3; i <= 3; i++) m.ball(dark, [s * (21 + i * 3), 28 + i * i * 0.45, 68.5 - Math.abs(21 + i * 3) * 0.12], 4.4, [1, 0.8, 0.9], 6);
    }
    m.ball(cream, [0, -10, 64], 26, [1, 0.7, 0.9], 14);
    m.ball(dark, [0, 13, 82], 15, [1.25, 0.72, 0.7], 12);
    // Snoring.
    for (const [x, y, z, size] of [[58, 92, 50, 11], [80, 116, 44, 16], [108, 146, 36, 22]] as const) {
      for (const up of SIDES) m.box(snore, [x, y + up * size / 2, z], [size, size * 0.2, size * 0.2]);
      m.post(snore, [x, y, z], { top: size * 0.2, bottom: size * 0.2, tall: size * 1.35, sides: 8, turn: [0, 0, -Math.PI / 4] });
    }
    for (const s of SIDES) for (let i = 0; i < 4; i++) m.ball(lamp, [s * 36, -80, 96 + i * 22], 6, [1, 1, 1], 8);
  },
  /** Curved towers with gold tops, on a lotus. A light goes round the lamps, and a wheel turns over the tallest tower. */
  mandir: (m) => {
    const [stone, warm, gold, saffron] = [m.stuff('stone', '#ead2ae', 'stone', 0.52), m.stuff('warm', '#d9a673', 'stone', 0.5), m.stuff('gold', '#f0b53c', null, 0.5), m.stuff('saffron', '#ee8420', null, 0.4)];
    const [pink, blue, lamp, door] = [m.stuff('pink', '#f08fb0', null, 0.42), m.stuff('blue', '#1c7fa6', null, 0.4), m.lamp('lamp', '#ffd489'), m.lamp('door', '#ffb648')];
    m.box(stone, [0, -112, -40], [330, 28, 380]);
    m.box(warm, [0, -88, -70], [280, 22, 280]);
    m.box(gold, [0, -99, -40], [334, 4, 384]);
    m.box(gold, [0, -78, -70], [284, 3, 284]);
    // Petals underneath, in two rows.
    m.ball(stone, [0, -140, -40], 230, [1, 0.42, 1.14], 20);
    for (const [of, many, out, y, size] of [[pink, 18, 150, -134, 78], [saffron, 14, 116, -152, 70]] as const) for (let i = 0; i < many; i++) {
      const turn = ((i + 0.5) / many) * Math.PI * 2;
      m.ball(of, [Math.sin(turn) * out, y, -40 + Math.cos(turn) * out * 1.14], size, [0.66, 0.4, 0.66], 10);
    }
    for (const { x, z, wide, tall } of SPIRES) {
      const foot = -77;
      const low = tall * 0.26;
      m.box(stone, [x, foot + low / 2, z], [wide, low, wide]);
      m.box(gold, [x, foot + low, z], [wide + 5, 4, wide + 5]);
      // The curve of the tower: steep at first, and then in to the neck.
      const steps = 11;
      const at = (t: number): number => wide * (1 - 0.72 * t ** 2.1);
      for (let i = 0; i < steps; i++) {
        const [y, high] = [foot + low + ((i + 0.5) / steps) * tall * 0.58, (tall * 0.58) / steps];
        m.post(i % 2 ? warm : stone, [x, y, z], { top: at((i + 1) / steps) * 1.08, bottom: at(i / steps) * 1.14, tall: high + 0.4, sides: 12 });
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) m.box(i % 3 === 1 ? gold : stone, [x + dx * at((i + 0.5) / steps) * 0.55, y, z + dz * at((i + 0.5) / steps) * 0.55], [wide * 0.16, high * 0.8, wide * 0.16]);
      }
      const neck = foot + tall * 0.84;
      m.ball(blue, [x, neck + 4, z], wide * 0.46, [1, 0.36, 1], 16);
      m.ball(gold, [x, neck + tall * 0.06, z], wide * 0.24, [1, 1, 1], 14);
      m.ball(gold, [x, neck + tall * 0.115, z], wide * 0.14, [1, 1, 1], 12);
      m.post(gold, [x, neck + tall * 0.2, z], { top: 0.6, bottom: wide * 0.07, tall: tall * 0.13, sides: 10 });
      // Doors and windows with a light inside.
      m.box(door, [x, foot + low * 0.46, z + wide / 2 + 0.8], [wide * 0.3, low * 0.7, 1]);
      for (const s of SIDES) m.box(door, [x + s * (wide / 2 + 0.8), foot + low * 0.5, z], [1, low * 0.44, wide * 0.3]);
    }
    // Flags at the top, and the steps down to where ships land.
    for (const { x, z, tall } of SPIRES.slice(0, 4)) m.post(saffron, [x + 13, -77 + tall * 1.12, z], { top: 0, bottom: 16, tall: 26, sides: 3, turn: [0, 0, -Math.PI / 2] });
    for (let i = 0; i < 5; i++) m.box(i % 2 ? warm : stone, [0, -82 - i * 4, 76 + i * 8], [150 + i * 10, 5, 10]);
    for (const s of SIDES) for (let i = 0; i < 6; i++) {
      m.post(stone, [s * 104, -88, 18 + i * 25], { top: 5, bottom: 8, tall: 22, sides: 8 });
      m.ball(lamp, [s * 104, -73, 18 + i * 25], 9, [1, 1.4, 1], 8);
      // Marigolds on a string, from one lamp to the next.
      if (i < 5) for (let n = 1; n < 6; n++) m.ball(n % 2 ? saffron : gold, [s * 104, -78 - Math.sin((n / 6) * Math.PI) * 7, 18 + (i + n / 6) * 25], 5, [1, 1, 1], 6);
    }
    const lights = m.turning([0, -98, -40], 'y', 0.12);
    const flame = lights.lamp('flame', '#ffe2a4');
    for (let i = 0; i < 28; i++) lights.ball(flame, [Math.sin((i / 28) * Math.PI * 2) * 214, 0, Math.cos((i / 28) * Math.PI * 2) * 214], 6, [1, 1.5, 1], 6);
    const wheel = m.turning([0, 214, -90], 'z', 0.35);
    const spokes = wheel.lamp('spokes', '#ffd670');
    wheel.hoop(spokes, [0, 0, 0], 46, 2.2, true);
    wheel.hoop(spokes, [0, 0, 0], 14, 2, true);
    for (let i = 0; i < 6; i++) wheel.post(spokes, [0, 0, 0], { top: 1.2, bottom: 1.2, tall: 45, sides: 6, turn: [0, 0, (i * Math.PI) / 6] });
  },
  /** Everything is here but the driver. People leave flowers on the empty seat. */
  chariot: (m) => {
    const [gold, red, white, mane] = [m.stuff('gold', '#e8ab38', null, 0.42), m.stuff('red', '#a3262c', null, 0.32), m.stuff('white', '#ece6da', null, 0.2), m.stuff('mane', '#cfc6b4', null, 0.22)];
    const [saffron, blue, dark, lamp] = [m.stuff('saffron', '#f08a22', null, 0.42), m.stuff('blue', '#1d7ea8', null, 0.4), m.stuff('dark', '#2a2320', null, 0.2), m.lamp('lamp', '#ffd489')];
    m.box(red, [0, -58, -96], [190, 24, 208]);
    m.box(gold, [0, -45, -96], [194, 4, 212]);
    // The front is open in the middle, so that ships can come and go between the horses.
    for (const s of SIDES) {
      m.box(red, [s * 62, -30, 2], [62, 56, 10]);
      m.box(gold, [s * 62, -1, 2], [68, 6, 14]);
      for (const x of [42, 62, 82]) m.ball(gold, [s * x, -30, 8], 17, [1, 1, 0.4], 12);
    }
    m.post(gold, [0, -92, 60], { top: 10, bottom: 13, tall: 330, sides: 10, turn: [Math.PI / 2, 0, 0] });
    m.post(gold, [0, -84, 176], { top: 8, bottom: 8, tall: 290, sides: 10, turn: [0, 0, Math.PI / 2] });
    // The seat, with flowers on it.
    m.box(blue, [-60, -36, -22], [48, 18, 28]);
    for (let i = 0; i < 13; i++) m.ball(i % 3 ? saffron : i % 2 ? white : gold, [-60 + Math.sin(i * 2.4) * Math.sqrt(i) * 5.6, -25 + (13 - i) * 0.4, -22 + Math.cos(i * 2.4) * Math.sqrt(i) * 3], 9, [1, 0.8, 1], 7);
    // A canopy on two poles, and a flag.
    for (const s of SIDES) m.post(gold, [s * 82, 40, -176], { top: 6, bottom: 8, tall: 180, sides: 10 });
    m.post(red, [0, 140, -160], { top: 60, bottom: 190, tall: 34, sides: 12 });
    m.post(gold, [0, 122, -160], { top: 194, bottom: 194, tall: 4, sides: 12 });
    m.ball(gold, [0, 162, -160], 20);
    m.post(gold, [0, 196, -160], { top: 2, bottom: 4, tall: 60, sides: 8 });
    m.post(saffron, [20, 212, -160], { top: 0, bottom: 34, tall: 42, sides: 3, turn: [0, 0, -Math.PI / 2] });
    for (let i = 0; i < 16; i++) m.ball(lamp, [Math.sin((i / 16) * Math.PI * 2) * 94, 114, -160 + Math.cos((i / 16) * Math.PI * 2) * 94], 7, [1, 1.3, 1], 6);
    // Two wheels as tall as a house, with eight spokes each.
    for (const s of SIDES) {
      const wheel = m.turning([s * 104, -62, -100], 'x', 0.06);
      const [rim, spoke] = [wheel.stuff('rim', '#e8ab38', null, 0.42), wheel.stuff('spoke', '#a3262c', null, 0.34)];
      wheel.post(rim, [0, 0, 0], { top: 34, bottom: 34, tall: 22, sides: 16, turn: [0, 0, Math.PI / 2] });
      for (let i = 0; i < 40; i++) {
        const turn = (i / 40) * Math.PI * 2;
        wheel.ball(rim, [0, Math.sin(turn) * 80, Math.cos(turn) * 80], 17, [0.8, 1, 1], 7);
      }
      for (let i = 0; i < 4; i++) wheel.post(spoke, [0, 0, 0], { top: 7, bottom: 7, tall: 156, sides: 8, turn: [(i * Math.PI) / 4, 0, 0] });
    }
    // Four horses. The two in the middle are a stride ahead.
    [-134, -64, 64, 134].forEach((x, i) => {
      const z = 150 + (i === 1 || i === 2 ? 34 : 0);
      m.ball(white, [x, -38, z], 58, [0.8, 0.94, 2.1], 18);
      m.ball(white, [x, -36, z + 40], 52, [0.86, 1.06, 0.9], 14);
      m.ball(white, [x, -34, z - 40], 54, [0.88, 1, 0.94], 14);
      m.post(white, [x, 8, z + 66], { top: 21, bottom: 38, tall: 82, sides: 14, turn: [0.5, 0, 0] });
      m.post(white, [x, 42, z + 102], { top: 13, bottom: 25, tall: 56, sides: 12, turn: [1.9, 0, 0] });
      for (const s of SIDES) {
        m.post(white, [x + s * 6, 62, z + 86], { top: 0, bottom: 8, tall: 16, sides: 8 });
        m.ball(dark, [x + s * 9.5, 46, z + 96], 5, [0.6, 1, 1], 6);
        // Front legs up, back legs stretched out behind.
        const lead = s * (i % 2 ? 1 : -1) * 9;
        m.post(white, [x + s * 12, -70, z + 52 + lead], { top: 13, bottom: 10, tall: 52, sides: 8, turn: [-0.85, 0, 0] });
        m.post(white, [x + s * 12, -102, z + 58 + lead], { top: 10, bottom: 8, tall: 40, sides: 8, turn: [0.6, 0, 0] });
        m.post(white, [x + s * 12, -70, z - 56 + lead], { top: 16, bottom: 10, tall: 56, sides: 8, turn: [0.7, 0, 0] });
        m.post(white, [x + s * 12, -104, z - 80 + lead], { top: 10, bottom: 8, tall: 42, sides: 8, turn: [0.9, 0, 0] });
      }
      for (let n = 0; n < 8; n++) m.ball(mane, [x, 52 - n * 10, z + 74 - n * 5.6], 17, [0.5, 1.1, 1.1], 7);
      for (let n = 0; n < 6; n++) m.ball(mane, [x, -26 - n * n * 1.6, z - 66 - n * 9], 17 - n, [0.7, 1, 1.3], 7);
      // Harness: a gold collar, a saffron cloth and a plume.
      m.post(gold, [x, -20, z + 46], { top: 50, bottom: 50, tall: 5, sides: 16, turn: [0.9, 0, 0] });
      m.ball(saffron, [x, -28, z - 4], 57, [0.86, 0.88, 0.94], 14);
      for (const [n, of] of [blue, saffron, gold, saffron, blue].entries()) m.ball(of, [x + (n - 2) * 5, 74 - Math.abs(n - 2) * 3, z + 80 - Math.abs(n - 2)], 8, [0.6, 2, 0.5], 7);
    });
  },
  /** Letter bricks and a jack-in-the-box, on a rug. */
  toybox: (m) => {
    const rug = m.stuff('rug', '#3a6ea8', null, 0.2);
    const [red, yellow, blue, green] = [m.stuff('red', '#cf3226', null, 0.22), m.stuff('yellow', '#f0bc2c', null, 0.22), m.stuff('blue', '#2a66bd', null, 0.24), m.stuff('green', '#2f9a4c', null, 0.22)];
    const [cream, steel, dark] = [m.stuff('cream', '#f1e4c8', null, 0.26), m.stuff('steel', '#aab2ba', null, 0.26), m.stuff('dark', '#2b2230', null, 0.2)];
    const lamp = m.lamp('lamp', '#fff0a0');
    m.box(rug, [0, -91, 0], [340, 14, 340]);
    for (const s of SIDES) {
      m.box(yellow, [0, -83.4, s * 156], [324, 1.4, 10]);
      m.box(yellow, [s * 156, -83.4, 0], [10, 1.4, 324]);
      // A line of lamps to steer in by.
      for (let i = 0; i < 6; i++) m.ball(lamp, [s * 44, -80, 20 + i * 27], 7, [1, 1, 1], 8);
    }
    const letters = [
      // Strokes for each letter: from the middle of the face, across, up, how wide and how tall.
      [[-14, 0, 7, 40], [14, 0, 7, 40], [0, 17, 28, 7], [0, -1, 28, 7]], [[-13, 0, 7, 40], [2, 17, 26, 7], [2, 0, 26, 7], [2, -17, 26, 7], [13, 9, 7, 14], [13, -9, 7, 14]], [[-13, 0, 7, 40], [2, 17, 28, 7], [2, -17, 28, 7]],
    ];
    BRICKS.forEach(([x, y, z], i) => {
      const [face, edge] = [cream, [red, blue, green, yellow][i % 4]!];
      m.box(face, [x, y, z], [58, 58, 58]);
      // Painted edges.
      for (const a of SIDES) for (const b of SIDES) {
        m.box(edge, [x + a * 28, y + b * 28, z], [8, 8, 62]);
        m.box(edge, [x + a * 28, y, z + b * 28], [8, 62, 8]);
        m.box(edge, [x, y + a * 28, z + b * 28], [62, 8, 8]);
      }
      for (const [u, v, w, h] of letters[i % 3]!) for (const s of SIDES) {
        m.box(edge, [x - u! * s, y + v!, z + s * 29.6], [w!, h!, 2]);
        m.box(edge, [x + s * 29.6, y + v!, z + u! * s], [2, h!, w!]);
      }
    });
    // The box: stars on the sides, the lid thrown back and a handle to turn.
    m.box(red, [0, -30, -95], [120, 104, 120]);
    for (const y of [-78, 18]) m.box(yellow, [0, y, -95], [124, 8, 124]);
    m.box(yellow, [0, 62, -160], [120, 88, 7]);
    for (const x of [-30, 0, 30]) m.ball(cream, [x, -30 + Math.abs(x) * 0.4, -34], 19, [1, 1, 0.3], 8);
    m.post(steel, [70, -26, -95], { top: 8, bottom: 8, tall: 24, turn: [0, 0, Math.PI / 2] });
    m.box(steel, [80, -12, -95], [6, 34, 8]);
    m.ball(dark, [80, 8, -95], 14);
    for (let i = 0; i < 7; i++) m.post(steel, [Math.sin(i * 1.9) * 3, 26 + i * 7, -95 + Math.cos(i * 1.9) * 3], { top: 40, bottom: 40, tall: 3.4, sides: 18 });
    // Jack: a round head, a wide smile and a hat with a bell on it.
    m.ball(cream, [0, 108, -95], 86);
    m.ball(red, [0, 106, -50], 17);
    for (const s of SIDES) {
      m.ball(dark, [s * 17, 122, -57], 11, [0.8, 1.3, 0.6]);
      m.ball(red, [s * 27, 100, -62], 14, [1, 0.8, 0.5]);
      m.ball(yellow, [s * 40, 116, -100], 26, [0.6, 1, 0.9]);
    }
    for (let i = -3; i <= 3; i++) m.ball(dark, [i * 6, 88 + i * i * 0.9, -54.5 - i * i * 0.6], 6, [1, 0.7, 0.7], 6);
    m.post(blue, [0, 168, -95], { top: 3, bottom: 54, tall: 56, sides: 18 });
    m.post(yellow, [0, 144, -95], { top: 62, bottom: 62, tall: 8, sides: 18 });
    m.ball(lamp, [0, 200, -95], 15);
  },
  lodge: (m) => {
    const wood = m.stuff('wood', '#7a5636', 'panel', 0.22);
    const mud = m.stuff('mud', '#c08a58', null, 0.24);
    const thatch = m.stuff('thatch', '#c2a35a', 'rock', 0.26);
    const leaf = m.stuff('leaf', '#6f8a35', 'rock', 0.26);
    const hide = m.stuff('hide', '#e2b45c', null, 0.3);
    const brown = m.stuff('brown', '#7d4524', null, 0.2);
    const ivory = m.stuff('ivory', '#bfb59d', null, 0.34);
    const lamp = m.lamp('lamp', '#ffc870');
    m.box(wood, [0, -90, 0], [330, 16, 330]);
    m.box(wood, [0, -112, 0], [210, 28, 210]);
    // Roofs in layers, as thatch is laid.
    const hut = (x: number, z: number, wide: number, wall: number, roof: number): void => {
      m.post(mud, [x, -82 + wall / 2, z], { top: wide, bottom: wide, tall: wall, sides: 20 });
      m.post(brown, [x, -78, z], { top: wide * 1.02, bottom: wide * 1.02, tall: 7, sides: 20 });
      const layers = 4;
      for (let i = 0; i < layers; i++) {
        const [low, high] = [i / layers, (i + 1) / layers];
        m.post(thatch, [x, -86 + wall + ((low + high) / 2) * roof, z], { top: wide * 1.42 * (1 - high) * 0.96, bottom: wide * 1.42 * (1 - low * 0.94), tall: roof / layers, sides: 20 });
      }
      m.post(brown, [x, -84 + wall + roof, z], { top: wide * 0.05, bottom: wide * 0.13, tall: wide * 0.12, sides: 8 });
      for (let i = 0; i < 9; i++) {
        const a = i * 0.698 + 0.35;
        m.ball(lamp, [x + Math.sin(a) * wide * 0.5, -82 + wall * 0.52, z + Math.cos(a) * wide * 0.5], wide * 0.09, [1, 1.2, 1], 6);
      }
    };
    hut(0, -80, 136, 62, 120);
    m.box(brown, [0, -62, -12.6], [30, 40, 3]);
    m.box(lamp, [0, -63, -11], [20, 34, 1.4]);
    for (const [x, z] of HUTS) hut(x, z, 48, 32, 40);
    for (const [x, z, wide, y] of ACACIAS) {
      m.post(brown, [x, (y - 82) / 2, z], { top: 8, bottom: 14, tall: y + 82, sides: 8 });
      for (const s of SIDES) m.post(brown, [x + s * wide * 0.16, y - 8, z], { top: 4, bottom: 6, tall: wide * 0.42, sides: 6, turn: [0, 0, -s * 0.95] });
      m.ball(leaf, [x, y + 6, z], wide * 0.94, [1, 0.17, 1], 10);
      m.ball(leaf, [x + 8, y + 14, z - 6], wide * 0.56, [1, 0.2, 1], 8);
    }
    // The giraffe.
    const [gx, gz] = [128, 14];
    for (const [x, z] of CORNERS) {
      m.post(hide, [gx + x * 11, -53, gz + z * 25], { top: 10, bottom: 7, tall: 58, sides: 8 });
      m.post(brown, [gx + x * 11, -80, gz + z * 25], { top: 8, bottom: 9, tall: 5, sides: 8 });
    }
    m.ball(hide, [gx, -8, gz], 38, [0.9, 1, 1.95], 14);
    m.post(hide, [gx, 54, gz + 38], { top: 12, bottom: 25, tall: 122, sides: 10, turn: [0.2, 0, 0] });
    m.post(brown, [gx, 58, gz + 30], { top: 3, bottom: 4, tall: 116, sides: 4, turn: [0.2, 0, 0] });
    m.ball(hide, [gx, 118, gz + 54], 20, [0.9, 0.95, 1.4], 10);
    m.ball(ivory, [gx, 113, gz + 66], 12, [0.95, 0.85, 1.3], 8);
    for (const s of SIDES) {
      m.post(hide, [gx + s * 4, 132, gz + 50], { top: 2, bottom: 3, tall: 13, sides: 6 });
      m.ball(brown, [gx + s * 4, 139, gz + 50], 5, [1, 1, 1], 6);
      m.post(hide, [gx + s * 13, 122, gz + 46], { top: 1, bottom: 7, tall: 15, sides: 5, turn: [0, 0, -s * 1.3] });
      m.ball(lamp, [gx + s * 8.4, 121, gz + 58], 4, [1, 1, 1], 6);
      // Patches.
      for (const [y, z, w] of [[2, -18, 13], [-4, 2, 15], [4, 18, 13], [-14, -12, 10], [-13, 16, 11]] as const) m.ball(brown, [gx + s * 14, y - 6, gz + z], w, [0.5, 0.8, 1], 5);
      for (let i = 0; i < 5; i++) m.ball(brown, [gx + s * (9.4 - i * 1.1), 14 + i * 20, gz + 30 + i * 4], 11 - i, [0.45, 1.1, 0.9], 5);
    }
    m.post(brown, [gx, -22, gz - 39], { top: 3, bottom: 6, tall: 34, sides: 5, turn: [0.15, 0, 0] });
    // Two pairs of tusks, crossing over the way in.
    for (const s of SIDES) {
      const curve = Array.from({ length: 9 }, (_, i) => {
        const a = (i / 8) * 1.75;
        return [s * (78 - (1 - Math.cos(a)) * 62), -82 + Math.sin(Math.min(a, 1.75)) * 112 + i * 1.6] as const;
      });
      for (let i = 0; i < 8; i++) {
        const [[ax, ay], [bx, by]] = [curve[i]!, curve[i + 1]!];
        const tall = Math.hypot(bx - ax, by - ay);
        m.post(ivory, [(ax + bx) / 2, (ay + by) / 2, 150], { top: 15 - i * 1.6, bottom: 16.6 - i * 1.6, tall: tall + 2, sides: 12, turn: [0, 0, -Math.atan2(bx - ax, by - ay)] });
      }
      m.post(brown, [s * 78, -74, 150], { top: 19, bottom: 23, tall: 18, sides: 12 });
      for (let z = -150; z <= 150; z += 25) m.box(wood, [s * 163, -74, z], [3, 18, 3]);
      m.box(wood, [s * 163, -65, 0], [3, 3, 322]);
      for (let z = 100; z <= 150; z += 25) m.box(lamp, [s * 34, -81.4, z], [4, 1.4, 8]);
    }
    m.hoop(lamp, [0, -81.6, 70], 72, 2.4);
  },

  cathedral: (m) => {
    const stone = m.stuff('stone', '#6d6979', 'stone', 0.3);
    const pale = m.stuff('pale', '#7f7888', null, 0.3);
    const slate = m.stuff('slate', '#3c3f58', null, 0.24);
    const candle = m.lamp('candle', '#ffd08a');
    const glass = ([['ruby', '#ff4a6a'], ['azure', '#4f9dff'], ['amber', '#ffb43c'], ['violet', '#b06aff']] as const).map(([n, c]) => m.lamp(n, c));
    m.box(stone, [0, -92, 0], [260, 24, 540]);
    for (const s of SIDES) m.box(stone, [s * 76, 0, -26], [16, 160, 400]);
    m.box(stone, [0, 0, -230], [168, 160, 16]);
    m.box(stone, [0, 88, -26], [168, 16, 400]);
    m.gable(slate, [0, 95, -26], 176, 60, 404);
    // Tall windows down both sides, seen from inside and out, and thin columns between them.
    for (const s of SIDES) {
      BUTTRESSES.forEach((z, i) => {
        for (const [x, of] of [[s * 67.4, 0], [s * 84.6, 1]] as const) {
          for (const e of SIDES) m.box(glass[(i + of) % 4]!, [x, 6, z + 30 + e * 6], [1, 76, 9]);
          m.post(glass[(i + of + 1) % 4]!, [x, 48, z + 30], { top: 23, bottom: 23, tall: 2, sides: 20, turn: [0, 0, Math.PI / 2] });
        }
        m.post(pale, [s * 63, 0, z], { top: 7, bottom: 7, tall: 160, sides: 10 });
        // Ribs meeting under the roof.
        m.post(pale, [s * 33, 66, z], { top: 5, bottom: 6, tall: 70, sides: 6, turn: [0, 0, s * 1.1] });
        // A buttress outside, with a point on it.
        m.box(stone, [s * 118, -36, z], [16, 92, 12]);
        m.post(slate, [s * 118, 24, z], { top: 0, bottom: 14, tall: 28, sides: 4 });
        m.post(stone, [s * 101, 22, z], { top: 8, bottom: 8, tall: 44, sides: 4, turn: [0, 0, s * 1.02] });
        // Candles along the floor.
        for (const e of [-14, 0, 14]) {
          m.post(pale, [s * 54, -74 + Math.abs(e) * 0.2, z + 30 + e], { top: 3, bottom: 3, tall: 12, sides: 6 });
          m.post(candle, [s * 54, -65 + Math.abs(e) * 0.2, z + 30 + e], { top: 0, bottom: 3.4, tall: 7, sides: 6 });
        }
      });
      // The towers.
      m.box(stone, [s * 90, 30, 200], [60, 220, 60]);
      m.box(stone, [s * 90, 164, 200], [40, 52, 40]);
      m.post(slate, [s * 90, 211, 200], { top: 0, bottom: 40, tall: 46, sides: 8 });
      for (const [x, z] of CORNERS) {
        m.box(pale, [s * 90 + x * 28, 30, 200 + z * 28], [8, 222, 8]);
        m.post(slate, [s * 90 + x * 25, 156, 200 + z * 25], { top: 0, bottom: 11, tall: 32, sides: 4 });
      }
      for (const y of [-6, 60, 118]) for (const e of [-9, 9]) {
        m.box(candle, [s * 90 + e, y, 230.6], [7, 38, 1]);
        m.box(candle, [s * 120.6, y, 200 + e], [1, 38, 7]);
      }
      for (const e of [-7, 7]) m.box(candle, [s * 90 + e, 164, 220.6], [6, 28, 1]);
      m.box(pale, [s * 60, -28, 218], [6, 108, 12]);
    }
    // The front, with a round window over the doors, and another at the far end.
    m.box(stone, [0, 82, 196], [120, 104, 36]);
    m.gable(stone, [0, 133, 196], 76, 30, 24);
    for (const [z, turn] of [[214.6, 0], [-221.4, 0.2]] as const) {
      const y = z > 0 ? 84 : 18;
      m.hoop(pale, [0, y, z], 78, 6, true);
      m.ball(glass[2]!, [0, y, z], 20, [1, 1, 0.1], 10);
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6 + turn;
        m.ball(glass[i % 4]!, [Math.sin(a) * 24, y + Math.cos(a) * 24, z], 15, [0.75, 0.75, 0.12], 8);
        m.ball(glass[(i + 2) % 4]!, [Math.sin(a + 0.26) * 34, y + Math.cos(a + 0.26) * 34, z], 9, [1, 1, 0.16], 8);
      }
    }
    m.box(pale, [0, 28, 215], [124, 5, 6]);
    m.box(stone, [0, 178, -60], [34, 66, 34]);
    m.post(slate, [0, 240, -60], { top: 0, bottom: 34, tall: 60, sides: 8 });
    for (const [x, z] of CORNERS) m.box(candle, [x * 8, 186, -60 + z * 17.4], [6, 28, 1]);
    // The altar steps, thick with candles.
    for (let i = 0; i < 3; i++) m.box(pale, [0, -77 + i * 6, -196 + (2 - i) * 7], [110, 6, 50]);
    for (let i = 0; i < 15; i++) {
      const tall = 10 + ((i * 7) % 5) * 5;
      m.post(pale, [-49 + i * 7, -62 + tall / 2, -200 + (i % 3) * 7], { top: 3.4, bottom: 3.4, tall, sides: 6 });
      m.post(candle, [-49 + i * 7, -58 + tall, -200 + (i % 3) * 7], { top: 0, bottom: 4, tall: 8, sides: 6 });
    }
    for (let z = -150; z <= 250; z += 26) for (const s of SIDES) m.box(candle, [s * 30, -79.4, z], [3, 1.2, 9]);
    m.hoop(candle, [0, -79.6, 10], 72, 2);
  },
};

/** A station that could only have been built by one sort of people. Its shape is in `sim/hulls.ts`, for ships to bump into. */
export const buildLandmark = (scene: Scene, root: TransformNode, design: Landmark, noise: BaseTexture, colour?: string): { surfaces: Surface[]; tick: (time: number) => void } => {
  const mason = new Mason(scene, root, noise, colour);
  BUILD[design](mason);
  mason.finish();
  return { surfaces: mason.surfaces, tick: (time) => mason.tick(time) };
};
