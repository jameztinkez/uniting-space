import { Constants } from '@babylonjs/core/Engines/constants';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { type FineryId, type GearId, type Loadout, PARTS, SLOTS, type Slot, starterLoadout } from '../sim/parts';
import { type Point, type ShipModel, block, glow, hull, paint } from './models';
import { type Chord, FRAMES, type Nozzle, type Skin, curvy, fitted, gunsOf, moveFor, skinOf } from './ship-frames';

export interface PlayerShip extends ShipModel {
  /** 1 is solid; lower is see-through, for the cloak. */
  setVisibility(amount: number): void;
  dispose(): void;
}

const ENGINES: Record<string, Nozzle[]> = {
  'engine-wren': [{ x: 2.5, y: -0.15, z: -5, length: 5.4, radius: 0.85 }],
  'engine-kestrel': [{ x: 2.7, y: -0.1, z: -5.2, length: 6.8, radius: 1.15 }],
  'engine-colossus': [
    { x: 2.9, y: -0.2, z: -5.2, length: 7.2, radius: 1.35 },
    { x: 0, y: 1.5, z: -5.6, length: 5.6, radius: 1.1 },
  ],
};

const WINGS: Record<string, { chords: Chord[]; gun: Point; canard?: Chord[] }> = {
  'wings-standard': {
    chords: [[1.4, 2.2, -5, -0.1, 0.28], [6.6, -2.8, -6, -0.75, 0.1], [8.2, -4.4, -6.8, -0.95, 0.06]],
    gun: [4.6, -0.6, -0.6],
  },
  'wings-swept': {
    chords: [[1.4, 1.6, -4.4, 0, 0.26], [6.2, -4.6, -8, 0.2, 0.09], [7.6, -7.2, -10.4, 0.3, 0.04]],
    gun: [3.9, -0.1, -1.2],
  },
  'wings-broad': {
    chords: [[1.4, 1.2, -5.6, 0.1, 0.32], [8.6, 0.2, -4.6, 0.7, 0.14], [10.2, -0.6, -3.8, 1.5, 0.08]],
    gun: [5.4, 0.3, 1.2],
    canard: [[0.9, 6.6, 4.8, 0, 0.12], [3.6, 5.4, 4.5, 0.15, 0.05]],
  },
};

/** Small, low and curved everywhere, with its engines tucked in between the haunches. */
const SWEETHEART = {
  engines: [{ x: 0.95, y: 0, z: -5.7, length: 1.8, radius: 0.56 }] as Nozzle[],
  wings: { chords: [[1.9, -1.4, -5, -0.05, 0.16], [3.7, -4, -5.9, -0.3, 0.07], [4.2, -4.7, -6.2, 0.35, 0.04]] as Chord[], gun: [1.3, -0.4, 1.7] as Point, canard: undefined },
  /** From the nose back: [z, half width, height above, depth below, y]. */
  body: [[7.4, 0.1, 0.05, 0.05, -0.32], [6.9, 0.85, 0.16, 0.18, -0.3], [5.4, 1.5, 0.36, 0.3, -0.24], [3.6, 1.8, 0.56, 0.42, -0.14], [1, 1.5, 0.72, 0.46, -0.1],
    [-1.4, 1.75, 0.8, 0.5, -0.06], [-3.4, 2.15, 0.82, 0.52, 0], [-5, 2, 0.72, 0.44, 0.08], [-6.3, 1.5, 0.42, 0.28, 0.16], [-6.6, 1.1, 0.2, 0.16, 0.18]],
};

/** The rounded shapes laid over its body: the canopy, then the ones on both sides. Middle, then half the size. */
const BULGES: [Point, Point][] = [[[0, 0.44, 0.1], [1.02, 0.62, 2.9]], [[1.3, 0.02, 3.5], [0.67, 0.46, 1.8]], [[1.62, 0.18, -3.3], [0.8, 0.65, 2.5]]];
/** How high the skin of the Sweetheart is above a point, so that things can sit on it. */
const skinAt = (x: number, z: number): number => {
  const rows = SWEETHEART.body;
  const i = Math.max(0, Math.min(rows.length - 2, rows.findIndex((r) => r[0]! <= z) - 1));
  const [a, b] = [rows[i]!, rows[i + 1]!];
  const t = Math.min(1, Math.max(0, (a[0]! - z) / (a[0]! - b[0]!)));
  const [, wide, up, , y] = a.map((n, k) => n + (b[k]! - n) * t) as [number, number, number, number, number];
  const body = y + up * Math.max(0, 1 - Math.min(1, Math.abs(x) / wide) ** 2.5) ** 0.4;
  return Math.max(body, ...BULGES.map(([[bx, by, bz], [w, h, l]]) => {
    const left = 1 - ((Math.abs(x) - bx) / w) ** 2 - ((z - bz) / l) ** 2;
    return left > 0 ? by + h * Math.sqrt(left) : -Infinity;
  }));
};
/** Extras are made to fit the standard ship. This is how far each one moves to sit on the Sweetheart: outwards, up and forwards. */
const NUDGES: Partial<Record<FineryId | GearId, Point>> = {
  turret: [0, -0.87, -0.9], tail: [0, -0.2, 0.6], claws: [0, 0.25, 0], figurehead: [0, 0.03, -2.8], balloon: [0, 0, 0.4],
  antlers: [0, -0.24, 0], propeller: [0, -0.42, -3.25], bugle: [-0.48, -0.3, -3.2], plaster: [0, -0.7, -1], doormat: [0, 1.06, 0], 'windup-key': [0, -0.4, 0],
  'milk-tooth': [0, 0.2, -1.9], 'jar-of-daylight': [0, -0.24, 0], 'stopped-clock': [0, -0.46, 0], 'wing-mirrors': [-0.5, -0.72, 0], bell: [0, 1.5, 0], halo: [0, -0.4, 0],
};
const STILL: Point = [0, 0, 0];

/** The player's ship, put together from the parts it carries. About 20 m long, nose towards +Z. */
export const buildShip = (scene: Scene, loadout: Loadout = starterLoadout()): PlayerShip => {
  const { gear, colours, finery } = loadout;
  const isCurvy = loadout.shape === 'sweetheart';
  /** One of the ships from the showroom, which are built elsewhere. */
  const frame = FRAMES[loadout.shape];
  const isPlain = !isCurvy && !frame;
  let bounce = (): void => {};
  // Prizes borrow the shape of a part on sale, and shine.
  const parts = Object.fromEntries(SLOTS.map((slot) => [slot, PARTS[loadout.parts[slot]].prize ?? loadout.parts[slot]])) as Loadout['parts'];
  const isPrize = (slot: Slot): boolean => PARTS[loadout.parts[slot]].prize !== undefined;
  const before = new Set(scene.materials);
  const root = new TransformNode('ship', scene);
  const coat = (name: keyof Loadout['colours'], shine: number): StandardMaterial => {
    const material = paint(scene, `ship-${name}`, colours[name], shine);
    material.backFaceCulling = false;
    return material;
  };
  const coats = {
    hull: coat('hull', 0.08), wings: coat('wings', 0.08), hold: coat('hold', 0.3), engine: coat('engine', 0.4),
    shield: coat('shield', 0.5), lasers: coat('lasers', 0.3), turret: coat('turret', 0.4),
  };
  const steel = paint(scene, 'ship-steel', '#4a4d55', 0.4);
  const glass = paint(scene, 'ship-glass', '#10202c', 0.9);
  const throat = glow(scene, 'ship-throat', '#ffd9a8');
  const throatDark = paint(scene, 'ship-scoop', '#0c0d10', 0.1);
  const flame = glow(scene, 'ship-flame', colours.thrusters);
  flame.alphaMode = Constants.ALPHA_ADD;
  flame.alpha = 0.55;
  flame.backFaceCulling = false;

  const meshes: Mesh[] = [];
  let nudge = STILL;
  let skin: Skin | null = null;
  const add = (mesh: Mesh, material: StandardMaterial, x = 0, y = 0, z = 0): Mesh => {
    mesh.material = material;
    mesh.parent = root;
    mesh.position.set(x + Math.sign(x) * nudge[0], y + nudge[1], z + nudge[2]);
    meshes.push(mesh);
    return mesh;
  };
  /** True for an extra that is on the ship. What is added next moves to where it fits. */
  const has = (id: FineryId | GearId): boolean => {
    const on = (finery as string[]).includes(id) || (gear as string[]).includes(id);
    nudge = (isCurvy && NUDGES[id]) || (on && frame && moveFor(id, frame, skin!)) || STILL;
    return on;
  };
  /** Pulls a hoop in, to go round a body that is not the standard one. */
  const hug = (mesh: Mesh, wide: number, high: number): void => {
    if (frame && mesh.name !== 'scarf') {
      mesh.scaling.x *= frame.ring.wide;
      mesh.scaling.z *= frame.ring.high;
      mesh.position.y = frame.ring.y;
    }
    if (!isCurvy) return;
    mesh.scaling.x *= wide;
    mesh.scaling.z *= high;
    mesh.position.y = 0.2;
  };
  /** A cylinder lying along the ship, wider or narrower at the back. */
  const tube = (length: number, front: number, back: number, sides = 12): Mesh => {
    const mesh = CreateCylinder('tube', { height: length, diameterTop: front, diameterBottom: back, tessellation: sides }, scene);
    mesh.rotation.x = Math.PI / 2;
    return mesh;
  };
  const box = (width: number, height: number, depth: number): Mesh => CreateBox('box', { width, height, depth }, scene);
  const wing = (chords: Chord[], side: number, material: StandardMaterial): void => {
    const edge = ([x, front, back, y, thick]: Chord): Point[] =>
      [[side * x, y + thick, front], [side * x, y + thick, back], [side * x, y - thick, back], [side * x, y - thick, front]];
    for (let i = 0; i < chords.length - 1; i++) {
      // The outermost piece carries the colour of the guns.
      add(block(scene, 'wing', edge(chords[i]!), edge(chords[i + 1]!)), i === 1 ? coats.lasers : material);
    }
  };

  if (isCurvy) {
    add(curvy(scene, 'body', SWEETHEART.body), coats.hull);
    // One long drop of glass, from the bonnet to the tail.
    add(CreateSphere('canopy', { segments: 16, diameter: 1 }, scene), glass, 0, 0.44, 0.1).scaling.set(2.05, 1.25, 5.8);
    const [white, gold] = [glow(scene, 'ship-headlamp', '#f4f8ff'), glow(scene, 'ship-tail-lamp', '#ffc94d')];
    for (const side of [1, -1]) {
      // Arches over where the wheels would be, haunches behind them, and lamps like half-closed eyes.
      add(CreateSphere('arch', { segments: 14, diameter: 1 }, scene), coats.hull, side * 1.3, 0.02, 3.5).scaling.set(1.35, 0.92, 3.6);
      add(CreateSphere('haunch', { segments: 14, diameter: 1 }, scene), coats.hull, side * 1.62, 0.18, -3.3).scaling.set(1.6, 1.3, 5);
      const lamp = add(CreateSphere('lamp', { segments: 8, diameter: 1 }, scene), white, side * 1.12, 0.06, 5.3);
      lamp.scaling.set(0.62, 0.16, 0.8);
      lamp.rotation.set(-0.12, side * 0.5, -side * 0.2);
      const sill = add(CreateSphere('sill', { segments: 10, diameter: 1 }, scene), coats.hold, side * 1.62, -0.34, -0.2);
      sill.scaling.set(0.5, parts.hold === 'hold-30' ? 0.4 : parts.hold === 'hold-60' ? 0.62 : 0.85, 5.6);
      add(CreateSphere('scoop', { segments: 8, diameter: 1 }, scene), throatDark, side * 2.12, 0.16, -1.5).scaling.set(0.4, 0.5, 1.3);
    }
    add(box(2.5, 0.09, 0.1), gold, 0, 0.44, -6.42);
    add(box(2.9, 0.1, 0.9), coats.wings, 0, 0.98, -5.9).rotation.x = 0.16;
    for (const side of [1, -1]) add(box(0.1, 0.4, 0.6), coats.wings, side * 0.95, 0.78, -5.8);
  } else if (frame) {
    frame.build({ scene, add, coats, steel, glass, parts });
    skin = skinOf(meshes);
    if (parts.hold !== 'hold-30') {
      const { wide, long, y, z } = frame.hold;
      const deep = parts.hold === 'hold-110' ? 1.5 : 0.95;
      add(CreateSphere('belly', { segments: 12, diameter: 1 }, scene), coats.hold, 0, y, z).scaling.set(wide * 2, deep, long);
    }
  } else add(hull(scene, 'body', [
    [10, 0.25, 0.15, -0.35], [6.5, 1.0, 0.55, -0.2], [2, 1.75, 1.0, 0], [-4, 1.9, 1.15, 0], [-7, 1.2, 0.8, 0.05],
  ]), coats.hull);
  if (isPlain) add(CreateSphere('canopy', { segments: 12, diameter: 1 }, scene), glass, 0, 0.72, 3.1).scaling.set(1.5, 1.25, 4.2);

  if (isPlain) add(hull(scene, 'spine', [[1.4, 0.35, 0.25, 1.0], [-1.5, 0.6, 0.45, 1.2], [-6.6, 0.4, 0.3, 0.9]]), coats.hold);
  if (parts.hold !== 'hold-30' && isPlain) {
    const deep = parts.hold === 'hold-110' ? 1.5 : 1;
    add(hull(scene, 'belly', [
      [4.2, 0.7, 0.3, -1.1], [2.6, 1.5, 0.7 * deep, -1 - 0.45 * deep], [-4.4, 1.5, 0.7 * deep, -1 - 0.45 * deep], [-6, 0.8, 0.35, -1.1],
    ]), coats.hold);
  }
  if (parts.hold === 'hold-110' && isPlain) {
    for (const side of [1, -1]) {
      for (const z of [1.2, -2.2]) add(box(1.9, 1.9, 3), coats.hold, side * 2.6, -1.5, z);
      add(box(2.1, 0.3, 6.8), steel, side * 2.6, -0.45, -0.5);
    }
  }

  const wings = frame ? { chords: fitted(frame.chords, parts.wings), gun: gunsOf(frame, parts.wings)[0]!, canard: undefined } : isCurvy ? SWEETHEART.wings : WINGS[parts.wings]!;
  const guns = frame ? gunsOf(frame, parts.wings) : [wings.gun];
  // A better engine is wider, and the best one has company.
  const wider = parts.engine === 'engine-wren' ? 1 : parts.engine === 'engine-kestrel' ? 1.2 : 1.32;
  const engines: Nozzle[] = frame ? [...frame.engines, ...(parts.engine === 'engine-colossus' ? [frame.spare] : [])].map((e) => ({ ...e, radius: e.radius * wider })) : isCurvy ? SWEETHEART.engines : ENGINES[parts.engine]!;
  const flames: Mesh[] = [];
  for (const side of [1, -1]) {
    if (!frame) wing(wings.chords, side, coats.wings);
    if (wings.canard) wing(wings.canard, side, coats.wings);
    const flip = (points: Point[]): Point[] => points.map(([x, y, z]) => [side * x, y, z]);
    if (isPlain) add(block(
      scene, 'fin',
      flip([[1.5, 0.6, -3.4], [1.8, 0.6, -3.4], [1.8, 0.6, -6.8], [1.5, 0.6, -6.8]]),
      flip([[2.6, 2.9, -6.0], [2.7, 2.9, -6.0], [2.7, 2.9, -7.8], [2.6, 2.9, -7.8]]),
    ), coats.wings);

    for (const [gx, gy, gz] of guns) {
      if (parts.lasers === 'lasers-standard') add(tube(2.6, 0.18, 0.28, 8), steel, side * gx, gy, gz + 1);
      if (parts.lasers === 'lasers-twin') {
        add(box(1, 0.5, 2.4), coats.lasers, side * gx, gy, gz);
        for (const apart of [0.3, -0.3]) add(tube(3.4, 0.2, 0.28, 8), steel, side * gx + apart, gy, gz + 2.2);
      }
      if (parts.lasers === 'lasers-lance') {
        add(hull(scene, 'lance', [[2.6, 0.25, 0.25, 0], [1, 0.55, 0.45, 0], [-2.6, 0.5, 0.4, 0]]), coats.lasers, side * gx, gy, gz);
        add(tube(5.4, 0.22, 0.4, 8), steel, side * gx, gy, gz + 4.6);
        add(tube(0.5, 0.6, 0.6, 8), throat, side * gx, gy, gz + 3.2);
      }
    }

    for (const e of engines) {
      if (e.x === 0 && side === -1) continue;
      const [x, back] = [side * e.x, e.z - e.length / 2];
      add(tube(e.length, e.radius * 1.55, e.radius * 2.05), coats.engine, x, e.y, e.z);
      if (parts.engine !== 'engine-wren') add(tube(0.7, e.radius * 1.9, e.radius * 2.1), coats.engine, x, e.y, e.z + e.length / 2 - 0.2);
      add(tube(0.1, e.radius * 1.6, e.radius * 1.6, 16), throat, x, e.y, back - 0.02);
      if (parts.thrusters === 'thrusters-surge') {
        for (const turn of [0, 1, 2, 3]) {
          const angle = Math.PI / 4 + (turn * Math.PI) / 2;
          const vane = add(box(0.16, e.radius * 1.1, 1.7), steel, x + Math.cos(angle) * e.radius, e.y + Math.sin(angle) * e.radius, back - 0.5);
          vane.rotation.z = angle + Math.PI / 2;
        }
      }
      // The base sits on the origin so scaling lengthens the flame backwards only.
      const plume = CreateCylinder('plume', { height: 1, diameterTop: 0, diameterBottom: e.radius * 1.42, tessellation: 12 }, scene);
      plume.rotation.x = -Math.PI / 2;
      plume.position.z = -0.5;
      plume.bakeCurrentTransformIntoVertices();
      flames.push(add(plume, flame, x, e.y, back));
    }
    if (parts.thrusters === 'thrusters-long') {
      const { x, y, radius } = engines[0]!;
      const tank = add(CreateSphere('tank', { segments: 8, diameter: 1 }, scene), steel, side * (x + 0.2), y + radius + 0.45, -4);
      tank.scaling.set(1, 1, 4);
    }
  }

  // Shield emitters: a dome behind the cockpit, then rings around the hull.
  const emitter = add(CreateSphere('emitter', { segments: 8, diameter: 0.9 }, scene), coats.shield, ...(frame ? frame.emitter.at : [0, isCurvy ? 0.78 : 1.25, isCurvy ? -4 : 0.6] as const));
  if (isCurvy) emitter.scaling.set(1.5, 0.3, 1.9);
  if (frame) emitter.scaling.set(...frame.emitter.size);
  const rings = parts.shield === 'shield-bulwark' ? [1.2, -1.6] : parts.shield === 'shield-reinforced' ? [-0.2] : [];
  for (const z of rings) {
    const ring = add(CreateTorus('ring', { diameter: 4.6, thickness: 0.42, tessellation: 24 }, scene), coats.shield, 0, 0.1, z);
    ring.rotation.x = Math.PI / 2;
    hug(ring, z < -1 ? 0.96 : 0.82, 0.38);
  }

  if (has('turret')) {
    const base = add(CreateCylinder('mount', { height: 0.9, diameterTop: 1.5, diameterBottom: 1.9, tessellation: 12 }, scene), coats.turret, 0, 2, -1.8);
    base.scaling.z = 1.2;
    add(CreateSphere('turret', { segments: 8, diameter: 1.7 }, scene), coats.turret, 0, 2.6, -1.8);
    for (const apart of [0.35, -0.35]) add(tube(2.8, 0.2, 0.26, 8), steel, apart, 2.75, -0.2);
  }
  if (has('cloak')) {
    const strip = glow(scene, 'ship-cloak', '#4fd8c4');
    for (const side of [1, -1]) {
      if (isCurvy) add(box(0.12, 0.12, 3.4), strip, side * 1.83, -0.3, -0.2);
      else add(box(0.12, 0.12, 5), strip, side * (frame ? frame.waist * 0.98 : 1.93), 0.05, frame ? -0.6 : -1.4);
    }
  }

  const shine = glow(scene, 'ship-prize', '#ffd98a');
  const [tipX, tipFront, tipBack, tipY] = wings.chords.at(-1)!;
  const [rootX, rootFront, rootBack, rootY] = wings.chords[0]!;
  // Where the flat part of the wing ends. The very tips of the Sweetheart turn up.
  const [flatX, flatFront, flatBack, flatY] = isCurvy ? wings.chords[1]! : wings.chords.at(-1)!;
  const band = (around: number, x: number, y: number, z: number): Mesh => {
    const hoop = add(CreateTorus('band', { diameter: around, thickness: 0.14, tessellation: 28 }, scene), shine, x, y, z);
    hoop.rotation.x = Math.PI / 2;
    return hoop;
  };
  if (isPrize('engine')) for (const e of engines) for (const side of e.x === 0 ? [1] : [1, -1]) for (const z of [0.2, -0.25]) band(e.radius * 2, side * e.x, e.y, e.z + z * e.length);
  if (isPrize('hold')) for (const side of [1, -1]) isCurvy ? add(box(0.1, 0.1, 3.4), shine, side * 1.78, -0.48, -0.2) : frame ? add(box(0.1, 0.1, frame.hold.long * 0.7), shine, side * frame.hold.wide * 0.8, frame.hold.y - 0.2, frame.hold.z) : add(box(0.1, 0.1, 5.6), shine, side * 1.52, -1.4, -0.8);
  if (isPrize('thrusters')) for (const e of engines) for (const side of e.x === 0 ? [1] : [1, -1]) band(e.radius * 2.3, side * e.x, e.y, e.z - e.length / 2 - 0.5);
  if (isPrize('shield')) hug(band(5, 0, 0.1, -0.2), 0.78, 0.38);
  if (isPrize('lasers')) for (const side of [1, -1]) for (const z of parts.lasers === 'lasers-twin' ? [1.8, 2.5, 3.2] : [4.6, 5.6, 6.6]) band(parts.lasers === 'lasers-twin' ? 1 : 0.62, side * wings.gun[0], wings.gun[1], wings.gun[2] + z);
  // Feisty parts wear their hearts where everybody can see them.
  const love = glow(scene, 'ship-love', '#3f8cff');
  const heart = (size: number, x: number, y: number, z: number): void => {
    for (const side of [1, -1]) {
      const half = add(CreateSphere('heart', { segments: 8, diameter: 1 }, scene), love, x + side * size * 0.2, y, z);
      half.scaling.set(size * 0.52, size * 0.86, size * 0.3);
      half.rotation.z = side * 0.66;
    }
  };
  if (PARTS[loadout.parts.engine].feisty) heart(1.5, 0, frame ? (skin!.top(0, -5) ?? 1) + 1.1 : isCurvy ? 1.6 : 2.3, frame ? -5 : isCurvy ? -6 : -6.3);
  if (PARTS[loadout.parts.lasers].feisty) for (const side of [1, -1]) heart(0.8, side * wings.gun[0], isCurvy ? 0.62 : wings.gun[1] + 0.7, isCurvy ? 3.4 : wings.gun[2]);
  if (isPrize('wings')) {
    for (const side of [1, -1]) {
      const edge = (x: number, z: number, y: number): Point[] => [[side * x, y + 0.08, z + 0.1], [side * x, y + 0.08, z - 0.1], [side * x, y - 0.08, z - 0.1], [side * x, y - 0.08, z + 0.1]];
      add(block(scene, 'edge', edge(rootX, rootBack, rootY), edge(flatX, flatBack, flatY)), shine).material!.backFaceCulling = false;
    }
  }

  /** How high the ship is there, for the ones that are not the standard shape. */
  const over = (x: number, z: number): number => (skin ? skin.top(x, z) ?? skin.top(x * 0.5, z) ?? 0 : skinAt(x, z));
  const trim = glow(scene, 'ship-finery', colours.finery);
  trim.backFaceCulling = false;
  for (const side of [1, -1]) {
    if (has('lamps')) {
      for (const [x, y, z] of [[tipX, tipY, tipFront], [tipX, tipY, tipBack], frame ? [1, (over(1, -4.4)) + 0.1, -4.4] : isCurvy ? [1.4, 1.05, -5.9] : [2.65, 3, -7.4], frame ? [0.6, over(0.6, 5) + 0.1, 5] : [1.1, -0.2, 6.2]] as const) {
        add(CreateSphere('lamp', { segments: 6, diameter: 0.36 }, scene), trim, side * x, y, z);
      }
    }
    if (has('runes')) {
      for (let i = 0; i < 5; i++) {
        const along = 0.2 + i * 0.14;
        const mid = (a: number, b: number): number => a + (b - a) * along;
        const mark = add(box(0.14, 0.05, 1.5 - (i % 3) * 0.4), trim, side * mid(rootX, flatX), frame ? over(mid(rootX, flatX), (mid(rootFront, flatFront) + mid(rootBack, flatBack)) / 2) + 0.03 : mid(rootY, flatY) + (isCurvy ? 0.18 : 0.32) * (1 - along * 0.5), (mid(rootFront, flatFront) + mid(rootBack, flatBack)) / 2);
        mark.rotation.y = side * (i % 2 ? 0.7 : -0.35);
      }
    }
    if (has('stripe')) {
      if (!isPlain) for (let z = 6.6; z > -5.4; z -= 0.4) {
        // Short pieces, so that it bends with the body.
        const [front, back] = [over(0.3, z), over(0.3, z - 0.4)];
        add(box(0.2, 0.06, 0.44), trim, side * 0.3, (front + back) / 2 + 0.02, z - 0.2).rotation.x = Math.atan2(back - front, 0.4);
      } else {
        add(box(0.22, 0.06, 7.4), trim, side * 0.62, 1.06, -2.6);
        add(box(0.18, 0.06, 3.4), trim, side * 0.4, 0.6, 6.6).rotation.x = 0.09;
      }
    }
    if (has('tail')) {
      for (const [spread, long] of [[0.12, 5.2], [0.34, 4.6], [0.58, 3.8]] as const) {
        const feather = add(box(0.55, 0.05, long), trim, side * Math.sin(spread) * (long / 2 + 0.6), 0.5, -7 - Math.cos(spread) * (long / 2));
        feather.rotation.y = side * -spread;
        feather.rotation.x = -0.12;
      }
    }
  }
  const cone = (long: number, wide: number, sides = 6): Mesh => CreateCylinder('cone', { height: long, diameterTop: 0, diameterBottom: wide, tessellation: sides }, scene);
  for (const side of [1, -1]) {
    if (has('garland')) {
      for (let i = 0; i < 9; i++) {
        const [out, along] = [0.55 + (i % 2) * 0.16, 1.2 - i * 0.85];
        const leaf = add(CreateSphere('leaf', { segments: 4, diameter: 1 }, scene), trim, side * out, !isPlain ? over(out, along) + 0.05 : 1.28 - Math.abs(i - 3) * 0.05, along);
        leaf.scaling.set(0.55, 0.08, 0.26);
        leaf.rotation.y = side * (0.5 + (i % 3) * 0.25);
        leaf.rotation.z = side * -0.35;
      }
    }
    if (has('icicles')) {
      for (let i = 0; i < 6; i++) {
        const along = 0.18 + i * 0.14;
        const long = 1.5 - (i % 3) * 0.4;
        const mid = (a: number, b: number): number => a + (b - a) * along;
        const [x, z] = [mid(rootX, flatX), mid(rootFront, flatFront) - (frame ? 1.1 : 0.5)];
        const under = frame ? skin!.under(x, z) ?? mid(rootY, flatY) : mid(rootY, flatY) - (isCurvy ? 0.05 : 0.15);
        add(cone(long, 0.24), trim, side * x, under - long / 2 + (frame ? 0.05 : 0), z).rotation.x = Math.PI;
      }
    }
    if (has('claws')) {
      for (const [x, z] of [[1.15, 5.6], [1.45, 4.5], [1.7, 3.4]] as const) {
        const claw = add(cone(1.7, 0.42), trim, side * x, frame ? (skin!.under(x * 0.8, z) ?? -0.75) : -0.75, z);
        claw.rotation.x = Math.PI * 0.62;
        claw.rotation.y = side * -0.2;
      }
    }
    if (has('pennants')) {
      for (const [drop, long] of [[0, 4.6], [0.35, 3.4]] as const) {
        add(block(scene, 'pennant',
          [[side * tipX, tipY + 0.16 - drop, tipBack], [side * tipX, tipY + 0.16 - drop, tipBack - 0.05], [side * tipX, tipY - 0.16 - drop, tipBack - 0.05], [side * tipX, tipY - 0.16 - drop, tipBack]],
          [[side * (tipX + 0.5), tipY + 0.05 - drop, tipBack - long], [side * (tipX + 0.5), tipY + 0.05 - drop, tipBack - long - 0.05], [side * (tipX + 0.5), tipY - 0.05 - drop, tipBack - long - 0.05], [side * (tipX + 0.5), tipY - 0.05 - drop, tipBack - long]]), trim);
      }
    }
  }
  if (has('figurehead')) {
    add(tube(1.3, 0.34, 0.34, 8), trim, 0, -0.35, 10.5);
    add(tube(0.42, 0.85, 0.85, 6), trim, 0, -0.35, 11.3);
  }
  if (has('constellation')) {
    for (let i = 0; i < 14; i++) {
      // Spread evenly round the ship by the golden angle.
      const angle = i * 2.4;
      const z = 7 - i * 1.1;
      add(CreateSphere('star', { segments: 4, diameter: 0.16 + (i % 3) * 0.09 }, scene), trim, Math.cos(angle) * 3.4, 0.4 + Math.sin(angle) * 2.6, z);
    }
  }
  if (has('balloon')) {
    add(CreateSphere('balloon', { segments: 10, diameter: 2.6 }, scene), trim, 0, 5.4, -9.6).scaling.y = 1.2;
    const string = add(CreateCylinder('string', { height: 5, diameter: 0.05, tessellation: 4 }, scene), trim, 0, 2.6, -8.2);
    string.rotation.x = -0.62;
  }
  if (has('flags')) {
    // Closer together on a shorter ship.
    const place = (z: number): number => (isCurvy ? 1.4 - (1.4 - z) * 0.8 : z);
    for (let i = 0; i < 11; i++) {
      const along = i / 10;
      add(box(0.04, 0.5, 0.42), trim, 0, 2.5 - Math.sin(along * Math.PI) * 0.55, place(1 - along * 8));
    }
    for (const z of [1.4, -7.4]) add(CreateCylinder('mast', { height: 2, diameter: 0.07, tessellation: 5 }, scene), trim, 0, 1.8, place(z));
  }
  if (has('crest')) {
    for (let i = -3; i <= 3; i++) {
      const lean = i * 0.3;
      const long = 3.2 - Math.abs(i) * 0.3;
      const plume = add(CreateSphere('plume', { segments: 5, diameter: 1 }, scene), trim, Math.sin(lean) * (long / 2 + 0.5), 0.9 + Math.cos(lean) * (long / 2 + 0.2), -1.6);
      plume.scaling.set(0.42, long, 0.1);
      plume.rotation.z = -lean;
    }
  }
  if (has('peacock-feather')) {
    const [green, copper, teal, deep] = (['#2f9468', '#d99a3a', '#22b4c8', '#1a2390'] as const).map((colour, i) => {
      const material = paint(scene, `ship-feather-${i}`, colour, 0.3);
      material.emissiveColor = material.diffuseColor.scale(0.45);
      return material;
    });
    // It leans back in the wind, and there is no wind.
    const lean = -0.5;
    const along = (up: number): Point => [0, 1 + Math.cos(lean) * up, -0.6 + Math.sin(lean) * up];
    const stem = add(CreateCylinder('feather-stem', { height: 3.4, diameterTop: 0.06, diameterBottom: 0.12, tessellation: 6 }, scene), copper!, ...along(1.7));
    stem.rotation.x = lean;
    for (let i = 0; i < 9; i++) for (const side of [1, -1]) {
      const up = 0.9 + i * 0.27;
      const [x, y, z] = along(up);
      const barb = add(CreateSphere('feather-barb', { segments: 4, diameter: 1 }, scene), green!, x + side * (0.2 + i * 0.035), y + 0.18, z - 0.08);
      barb.scaling.set(0.7 + i * 0.07, 0.13, 0.05);
      barb.rotation.set(lean, 0, side * 0.75);
    }
    for (const [of, wide, tall, up, front] of [[green, 1.7, 2.1, 3.9, 0], [copper, 1.25, 1.5, 3.8, 0.05], [teal, 0.86, 1.02, 3.72, 0.1], [deep, 0.46, 0.56, 3.62, 0.15]] as const) {
      const [x, y, z] = along(up);
      for (const face of [1, -1]) {
        const eye = add(CreateSphere('feather-eye', { segments: 8, diameter: 1 }, scene), of!, x, y, z + face * front);
        eye.scaling.set(wide, tall, 0.12);
        eye.rotation.x = lean;
      }
    }
  }
  if (has('antlers')) {
    for (const side of [1, -1]) {
      add(CreateCylinder('antler', { height: 3.4, diameterTop: 0.14, diameterBottom: 0.3, tessellation: 6 }, scene), trim, side * 1.5, 2.5, 1.2).rotation.z = side * -0.6;
      for (const [x, y, lean] of [[1.5, 3.2, 0.5], [2.1, 3.9, 0.3], [2.6, 4.5, -0.2]] as const) add(CreateCylinder('tine', { height: 1.5, diameterTop: 0.05, diameterBottom: 0.18, tessellation: 5 }, scene), trim, side * x, y, 1.6).rotation.x = lean;
    }
  }
  if (has('propeller')) {
    add(tube(0.9, 0.5, 0.2, 8), trim, 0, 0.1, 10.9);
    for (let i = 0; i < 3; i++) add(box(0.4, 3.2, 0.1), trim, Math.sin(i * 2.094) * 1.5, 0.1 + Math.cos(i * 2.094) * 1.5, 11).rotation.z = -i * 2.094;
  }
  if (has('bugle')) {
    add(tube(3.4, 0.14, 0.14, 8), trim, 2.1, 1.7, 0.6);
    add(tube(0.9, 0.6, 0.16, 12), trim, 2.1, 1.7, 2.7);
    add(CreateTorus('bugle', { diameter: 1.3, thickness: 0.16, tessellation: 18 }, scene), trim, 2.1, 1.7, 0).rotation.z = Math.PI / 2;
  }
  if (has('plaster')) {
    for (const turn of [0.6, -0.6]) add(box(0.7, 0.12, 2.8), trim, 0, 1.55, -2.4).rotation.y = turn;
  }
  if (has('doormat')) {
    add(box(3, 0.16, 1.7), trim, 0, -1.7, 3.6);
    for (const z of [2.9, 4.3]) add(box(3.4, 0.1, 0.16), trim, 0, -1.6, z);
  }
  if (has('windup-key')) {
    add(CreateCylinder('stem', { height: 2.2, diameter: 0.36, tessellation: 10 }, scene), trim, 0, 2.2, -4.4);
    for (const s of [1, -1]) add(CreateTorus('loop', { diameter: 1.7, thickness: 0.36, tessellation: 20 }, scene), trim, s * 0.95, 3.9, -4.4).rotation.x = Math.PI / 2;
  }
  if (has('milk-tooth')) {
    const tooth = CreateCylinder('tooth', { height: 2.6, diameterTop: 0.05, diameterBottom: 1.1, tessellation: 14 }, scene);
    add(tooth, trim, 0, -0.9, 7.2).rotation.x = Math.PI * 0.62;
  }
  if (has('jar-of-daylight')) {
    const jar = glow(scene, 'ship-daylight', '#ffd670');
    add(CreateSphere('light', { diameter: 1, segments: 12 }, scene), jar, 0, 1.9, -1.6);
    for (const y of [1.25, 2.55]) add(CreateCylinder('lid', { height: 0.22, diameter: 0.9, tessellation: 16 }, scene), trim, 0, y, -1.6);
  }
  if (has('stopped-clock')) {
    const face = glow(scene, 'ship-clock', '#fff4da');
    add(CreateCylinder('case', { height: 0.3, diameter: 1.7, tessellation: 32 }, scene), trim, 0, 2.2, -1.6).rotation.x = Math.PI / 2;
    add(CreateCylinder('face', { height: 0.34, diameter: 1.45, tessellation: 32 }, scene), face, 0, 2.2, -1.6).rotation.x = Math.PI / 2;
  }
  if (has('wing-mirrors')) {
    const silver = paint(scene, 'ship-mirrors', '#e8eef8', 0.9);
    for (const side of [-1, 1]) {
      add(CreateBox('arm', { width: 1.6, height: 0.14, depth: 0.14 }, scene), trim, side * 2.2, 1.2, 1.4);
      add(CreateBox('mirror', { width: 1.2, height: 0.85, depth: 0.2 }, scene), silver, side * 3.3, 1.3, 1.4);
    }
  }
  if (has('rubber-ring')) {
    const [red, white] = [paint(scene, 'ship-ring-red', '#e8402c', 0.5), paint(scene, 'ship-ring-white', '#f6f2e8', 0.5)];
    const tube = CreateTorus('ring', { diameter: 6.4, thickness: 1.5, tessellation: 30 }, scene);
    add(tube, red, 0, 0.1, 0.6);
    tube.rotation.x = Math.PI / 2;
    hug(tube, 0.8, 0.44);
    for (const side of [0.5, -0.5]) {
      const band = CreateTorus('ring', { diameter: 6.4, thickness: 1.54, tessellation: 30 }, scene);
      add(band, white, 0, 0.1, 0.6 + side * 0.55);
      band.rotation.x = Math.PI / 2;
      band.scaling.y = 0.25;
      hug(band, 0.8, 0.44);
    }
  }
  if (has('half-and-half-scarf')) {
    const [red, blue] = [paint(scene, 'ship-scarf-red', '#c8102e', 0.1), paint(scene, 'ship-scarf-blue', '#1d4fb4', 0.1)];
    for (const [side, cloth] of [[1, red], [-1, blue]] as const) {
      // Round the neck, and one end over each shoulder.
      const wrap = CreateTorus('scarf', { diameter: 3.3, thickness: 0.7, tessellation: 24 }, scene);
      add(wrap, cloth, side * 0.04, 0.35, 2.6 + side * 0.3);
      wrap.rotation.x = Math.PI / 2;
      if (frame) {
        const { wide, high, at, flat } = frame.neck;
        wrap.scaling.set(wide / 3.3, 1, high / 3.3);
        wrap.position.set(at[0], at[1] + (flat ? side * 0.2 : 0), at[2] + (flat ? 0 : side * 0.3));
        if (flat) wrap.rotation.x = 0;
      }
      hug(wrap, 1.12, 0.5);
      for (let i = 0; i < 4; i++) add(CreateBox('scarf', { width: 0.75, height: 0.14, depth: 1 }, scene), cloth, side * (0.9 + i * 0.12), !isPlain ? over((frame ? 0.9 : 0.7) + i * 0.12, 1.8 - i) + 0.06 : 1.5 + Math.sin(i * 1.3) * 0.16, 1.8 - i);
    }
  }
  if (has('lion-cub')) {
    const [gold, fluff, dark] = [paint(scene, 'ship-cub', '#e2ab58', 0.1), paint(scene, 'ship-cub-fluff', '#a3622a', 0.05), paint(scene, 'ship-cub-dark', '#2c170b', 0.4)];
    for (const m of [gold, fluff]) m.emissiveColor = m.diffuseColor.scale(0.5);
    const cub = new TransformNode('cub', scene);
    cub.parent = root;
    const part = (of: StandardMaterial, [x, y, z]: Point, [wide, tall, long]: Point): void => {
      const ball = add(CreateSphere('cub', { segments: 8, diameter: 1 }, scene), of, x, y, z);
      ball.scaling.set(wide, tall, long);
      ball.parent = cub;
    };
    // A big head, big paws, not much mane yet, and a scarf in the colour of the pilot's choice.
    part(gold, [0, 0, 0], [1.3, 1.25, 2.2]);
    part(fluff, [0, 0.75, 1.05], [2.15, 2.1, 1.1]);
    part(gold, [0, 0.75, 1.45], [1.75, 1.6, 1.5]);
    part(gold, [0, 0.45, 2.1], [0.9, 0.65, 0.7]);
    part(dark, [0, 0.66, 2.44], [0.36, 0.24, 0.2]);
    part(trim, [0, 0.05, 0.75], [1.5, 0.5, 1.2]);
    for (const s of [1, -1]) {
      part(gold, [s * 0.72, 1.55, 1.3], [0.62, 0.62, 0.34]);
      part(dark, [s * 0.4, 0.98, 2.08], [0.26, 0.34, 0.22]);
      part(gold, [s * 0.55, -0.62, 1.1], [0.62, 0.55, 1]);
      part(gold, [s * 0.55, -0.6, -0.8], [0.66, 0.6, 1]);
    }
    for (let i = 0; i < 5; i++) part(i === 4 ? fluff : gold, [0, 0.2 + i * 0.24, -1.1 - i * 0.28], i === 4 ? [0.55, 0.6, 0.55] : [0.24, 0.32, 0.4]);
    // He can't keep still.
    bounce = () => {
      const t = performance.now() / 1000;
      cub.position.set(6.6 + Math.sin(t * 0.7) * 0.7, 2.2 + Math.abs(Math.sin(t * 2.6)) * 1.1, 1 + Math.sin(t * 0.43) * 1.4);
      cub.rotation.set(-Math.cos(t * 5.2) * 0.16, Math.sin(t * 0.9) * 0.3, Math.sin(t * 1.3) * 0.12);
    };
    bounce();
  }
  if (has('bell')) {
    add(CreateCylinder('bell', { height: 1.1, diameterTop: 0.5, diameterBottom: 1.15, tessellation: 14 }, scene), trim, 0, -2.6, 2.4);
    add(CreateSphere('clapper', { segments: 5, diameter: 0.3 }, scene), trim, 0, -3.2, 2.4);
  }
  if (has('halo')) add(CreateTorus('halo', { diameter: 3.6, thickness: 0.09, tessellation: 40 }, scene), trim, 0, 2.1, 0.6).rotation.x = Math.PI / 2 - 0.25;

  // Some of these may be on no mesh at all, so they are not found through the ship.
  const materials = scene.materials.filter((m) => !before.has(m));
  return {
    root,
    setThrust(level, flicker) {
      bounce();
      const length = 0.6 + level * 5.5 * (1 + flicker * 0.12);
      for (const f of flames) f.scaling.set(1 + level * 0.12, 1 + level * 0.12, length);
    },
    setVisibility(amount) {
      for (const mesh of meshes) mesh.visibility = amount;
    },
    dispose() {
      root.dispose();
      for (const material of materials) material.dispose();
    },
  };
};
