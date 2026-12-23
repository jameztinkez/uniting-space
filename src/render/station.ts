import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { type Hull, STATION_HULLS, type StationDesign, isLandmark } from '../sim/hulls';
import type { Theme } from '../sim/themes';
import { buildCity } from './city';
import { buildLandmark } from './landmarks';
import { buildStation, glow, paint } from './models';
import { STYLES } from './styles';
import { type Gloom, Surface, type SurfaceKind } from './surface';

type Size = [number, number, number];

/** Gathers boxes of one material, so each material costs one draw. */
export class Kit {
  private readonly parts = new Map<StandardMaterial, Mesh[]>();

  constructor(private readonly scene: Scene, private readonly root: TransformNode) {}

  add(material: StandardMaterial, mesh: Mesh): Mesh {
    this.parts.set(material, [...(this.parts.get(material) ?? []), mesh]);
    return mesh;
  }

  box(material: StandardMaterial, at: Size, size: Size): void {
    const mesh = CreateBox('block', { width: size[0], height: size[1], depth: size[2] }, this.scene);
    mesh.position.set(...at);
    this.add(material, mesh);
  }

  finish(): void {
    for (const [material, meshes] of this.parts) {
      const merged = Mesh.MergeMeshes(meshes, true, true)!;
      merged.material = material;
      merged.parent = this.root;
      merged.name = `${this.root.name}-${material.name}`;
    }
  }
}

/** Plain plated boxes and tanks, exactly where ships bump into them. */
export const buildHull = (scene: Scene, root: TransformNode, hull: Hull, colour: string, noise: BaseTexture, gloom: Gloom | null = null, kind: SurfaceKind = gloom ? 'wreck' : 'panel'): { kit: Kit; surfaces: Surface[] } => {
  const kit = new Kit(scene, root);
  const plates = paint(scene, `${root.name}-plates`, colour, 0.2);
  // Enough light of its own to see by indoors and on the night side.
  plates.emissiveColor = Color3.FromHexString(colour).scale(gloom ? 0.04 : 0.16);
  for (const { at, half } of hull.blocks) kit.box(plates, [at.x, at.y, at.z], [half.x * 2, half.y * 2, half.z * 2]);
  for (const { at, radius } of hull.balls) {
    const tank = CreateSphere('tank', { diameter: radius * 2, segments: 20 }, scene);
    tank.position.set(at.x, at.y, at.z);
    kit.add(plates, tank);
  }
  if (hull.ring) {
    const { radius, tube } = hull.ring;
    const torus = CreateTorus('ring', { diameter: radius * 2, thickness: tube * 2, tessellation: 72 }, scene);
    torus.rotation.x = Math.PI / 2;
    kit.add(plates, torus);
  }
  return { kit, surfaces: [new Surface(plates, kind, noise, [], gloom)] };
};

export const buildStationOf = (
  scene: Scene, name: string, design: StationDesign, noise: BaseTexture, theme?: Theme, colour?: string,
): { root: TransformNode; surfaces: Surface[]; spins: boolean; tick?: (time: number) => void } => {
  if (design === 'city') return { ...buildCity(scene, name, noise), spins: false };
  const hull = STATION_HULLS[design];
  if (!hull) return { root: buildStation(scene, name, theme), surfaces: [], spins: true };
  const root = new TransformNode(name, scene);
  if (isLandmark(design)) return { root, ...buildLandmark(scene, root, design, noise, colour), spins: false };
  const style = theme && STYLES[theme];
  const { kit, surfaces } = buildHull(scene, root, hull, style ? style.plates : design === 'refinery' ? '#a39a8a' : '#a4a6a8', noise);
  const amber = glow(scene, `${name}-amber`, style?.lamp ?? '#ffb45e');
  const white = glow(scene, `${name}-white`, '#e8f0ff');
  const red = glow(scene, `${name}-red`, '#ff5a3c');
  const orange = paint(scene, `${name}-orange`, style?.paint ?? '#c9702c', 0.2);
  const blue = paint(scene, `${name}-blue`, '#3f6d8f', 0.2);
  for (const m of [orange, blue]) m.emissiveColor = m.diffuseColor.scale(0.12);

  if (design === 'hangar') {
    // A lit frame round the way in, lamps along the ceiling and a line down the floor to follow.
    for (const y of [-76, 76]) kit.box(amber, [0, y, 221], [286, 3, 3]);
    for (const x of [-141, 141]) kit.box(amber, [x, 0, 221], [3, 150, 3]);
    for (const x of [-80, 0, 80]) for (let z = -170; z <= 190; z += 72) kit.box(white, [x, 76.5, z], [26, 1.5, 7]);
    for (let z = -150; z <= 200; z += 25) kit.box(amber, [0, -76.6, z], [3, 0.8, 12]);
    for (const x of [-60, 60]) kit.box(white, [x, -76.6, 20], [2, 0.8, 340]);
    kit.box(orange, [-20, -58, -186], [60, 36, 44]);
    kit.box(blue, [30, -60, -192], [30, 32, 34]);
    kit.box(orange, [96, -30, -180], [70, 18, 40]);
    for (let i = 0; i < 5; i++) kit.box(white, [70, 108 + i * 10, -44.6], [62, 2.4, 1]);
    kit.box(red, [70, 180, -130], [3, 6, 3]);
    for (const x of [-166, 166]) kit.box(red, [x, 0, 266], [4, 120, 2]);
  } else if (design === 'gantry') {
    for (const z of [-250, -150, -50, 50, 150, 250]) {
      const lamp = z === 250 || z === -250 ? amber : white;
      for (const y of [-88, 88]) kit.box(lamp, [0, y, z], [172, 2, 5]);
      for (const x of [-88, 88]) kit.box(lamp, [x, 0, z], [2, 172, 5]);
    }
    kit.box(orange, [-126, 0, -100], [41, 20, 81]);
    kit.box(blue, [126, 20, 100], [41, 30, 81]);
    kit.box(orange, [-126, -20, 100], [41, 14, 71]);
    for (let z = -110; z <= 70; z += 30) for (const x of [-35.6, 35.6]) kit.box(amber, [x, 140, z], [1, 6, 14]);
    kit.box(red, [0, 202, 40], [3, 6, 3]);
  } else if (design === 'port') {
    // Lamps round the landing bay, and lit windows up the towers.
    for (const x of [-92, 92]) for (let z = 85; z <= 260; z += 25) kit.box(z % 50 === 10 ? white : amber, [x, 33.5, z], [5, 3, 5]);
    for (let z = 270; z <= 312; z += 14) for (const x of [-40, 40]) kit.box(amber, [x, 21, z], [22, 2, 5]);
    kit.box(orange, [0, 32.6, 170], [84, 1.2, 84]);
    kit.box(blue, [0, 33.4, 170], [60, 1.2, 60]);
    for (const [x, z, w, l, from, to] of [[0, -190, 120, 110, 60, 390], [-170, -170, 96, 96, 50, 230], [165, -190, 130, 90, 50, 180], [-215, 130, 130, 300, 40, 96], [215, 130, 130, 300, 40, 96]] as const) {
      for (let y = from; y < to; y += 16) {
        kit.box(y % 48 === from % 48 ? amber : white, [x, y, z], [w * 0.72, 3, l + 1.2]);
        kit.box(white, [x, y + 5, z], [w + 1.2, 3, l * 0.6]);
      }
    }
    for (const [x, y, z] of [[0, 482, -190], [-170, 243, -170], [165, 193, -190], [262, 173, -70], [-265, 143, -90]] as const) kit.box(red, [x, y, z], [5, 6, 5]);
    for (const [x, z] of [[-215, 0], [215, 0], [-215, 250], [215, 250]] as const) kit.box(orange, [x, 108, z], [70, 8, 40]);
  } else {
    for (const [x, z] of [[0, 130], [0, -130], [130, 0], [-130, 0]] as const) {
      const band = CreateCylinder('band', { diameter: 94, height: 7, tessellation: 32 }, scene);
      band.position.set(x, -30, z);
      kit.add(orange, band);
      const ring = CreateCylinder('ring', { diameter: 94.6, height: 1.6, tessellation: 32 }, scene);
      ring.position.set(x, -30, z);
      kit.add(amber, ring);
    }
    for (let i = 0; i < 4; i++) {
      const [x, z] = [i < 2 ? -34 : 34, i % 2 ? -34 : 34];
      const chimney = CreateCylinder('chimney', { diameterTop: 9, diameterBottom: 14, height: 60, tessellation: 12 }, scene);
      chimney.position.set(x, 154, z);
      kit.add(blue, chimney);
      const flame = CreateCylinder('flame', { diameterTop: 0, diameterBottom: 7, height: 16, tessellation: 8 }, scene);
      flame.position.set(x, 192, z);
      kit.add(red, flame);
    }
    for (const x of [-95.5, 95.5]) kit.box(amber, [x, 46, 0], [1, 3, 180]);
    for (const z of [-95.5, 95.5]) kit.box(amber, [0, 46, z], [180, 3, 1]);
    for (const y of [-60, 0, 20, 80]) for (const z of [-22.6, 22.6]) kit.box(white, [0, y, z], [30, 2.4, 1]);
  }
  kit.finish();
  return { root, surfaces, spins: false };
};
