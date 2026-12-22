import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { CITY, CITY_HULL, OUTSIDE, SIDES, type Side, TOWERS, onDeck } from '../sim/city';
import { createRng } from '../sim/rng';
import { glow, paint } from './models';
import { Kit, buildHull } from './station';
import type { Surface } from './surface';

const SIGNS = ['#ff5f8a', '#5fd8ff', '#ffc24d', '#8dff9a', '#b08cff'];
const CARS = 90;
const LAMPS = 96;
/** Traffic comes and goes this far beyond the ends of the avenue. */
const OUT = 900;
/** Too far away to see any traffic. */
const SIGHT = 16_000;

interface Car {
  x: number;
  y: number;
  start: number;
  speed: number;
  size: number;
}

/** A city: its hull, everything that glows on it, its traffic and the lights running round its ring. */
export const buildCity = (scene: Scene, name: string, noise: BaseTexture): { root: TransformNode; surfaces: Surface[]; tick: (time: number) => void } => {
  const root = new TransformNode(name, scene);
  const { kit, surfaces } = buildHull(scene, root, CITY_HULL, '#42454d', noise, null, 'city');
  const random = createRng(9);
  const on = (material: StandardMaterial, ...place: Parameters<typeof onDeck>): void => {
    const { at, half } = onDeck(...place);
    kit.box(material, [at.x, at.y, at.z], [half.x * 2, half.y * 2, half.z * 2]);
  };
  const white = glow(scene, `${name}-white`, '#dfe9ff');
  const amber = glow(scene, `${name}-amber`, '#ffb45e');
  const red = glow(scene, `${name}-red`, '#ff4a3c');
  const signs = SIGNS.map((colour, i) => {
    const sign = glow(scene, `${name}-sign-${i}`, colour);
    sign.emissiveColor.scaleInPlace(0.85);
    return sign;
  });

  for (const t of TOWERS) {
    // A lit edge round some roofs, and signs down the sides that face along the avenue.
    if (random() < 0.4) on(white, t.side, t.across, t.height - 3, t.along, t.width + 1.5, 1.5, t.depth + 1.5);
    if (t.height < 70 || random() < 0.45) continue;
    const sign = signs[Math.floor(random() * signs.length)]!;
    const end = random() < 0.5 ? -1 : 1;
    const tall = t.height * (0.3 + random() * 0.4);
    const where = t.across + (random() - 0.5) * t.width * 0.6;
    if (random() < 0.7) on(sign, t.side, where, t.height - 8 - tall / 2, t.along + end * (t.depth / 2 + 3), 9, tall, 1.5);
    else on(sign, t.side, t.across, t.height - 16, t.along + end * (t.depth / 2 + 3), t.width * 0.7, 13, 1.5);
  }
  for (const t of OUTSIDE) if (t.height > 120) on(red, t.side, t.across, -CITY.thick - t.height - 5, t.along, 5, 10, 5);
  for (const side of SIDES) {
    // Two lines of lamps lead down each deck, and brighter ones round the ways in.
    for (let z = -CITY.length + 60; z < CITY.length; z += 90) for (const x of [-113, 113]) on(amber, side, x, 0.8, z, 4, 1.5, 34);
    for (const z of [-CITY.length - 66, CITY.length + 66]) {
      on(amber, side, 0, 1.5, z, 900, 5, 5);
      for (const x of [-250, 0, 250]) on(white, side, x, -70, z, 150, 12, 2);
    }
    for (const x of [-60, 60]) on(white, side, x, 0.8, 0, 3, 1.5, CITY.harbour * 2 - 40);
    for (const x of [-290, 290]) for (let z = -CITY.length + 110; z < CITY.length; z += 220) on(white, side, x + 32 * Math.sign(x), -CITY.thick / 2, z, 2, 8, 120);
  }
  kit.finish();

  const runner = new TransformNode(`${name}-runner`, scene);
  runner.parent = root;
  const lamps = new Kit(scene, runner);
  for (const inner of [true, false]) {
    for (let i = 0; i < LAMPS; i++) {
      const angle = (i * Math.PI * 2) / LAMPS;
      const lamp = CreateBox('lamp', { width: 4, height: i % 4 ? 26 : 74, depth: 12 }, scene);
      const out = CITY.ring.radius + (inner ? -1 : 1) * (CITY.ring.tube + 1);
      lamp.rotation.z = angle;
      lamp.position.set(Math.cos(angle) * out, Math.sin(angle) * out, 0);
      lamps.add(i % 4 ? white : amber, lamp);
    }
  }
  lamps.finish();

  const traffic = buildTraffic(scene, root, name, random);
  return {
    root, surfaces,
    tick: (time) => {
      runner.rotation.z = time * 0.02;
      traffic(time);
    },
  };
};

/** Small craft keeping to lanes near the edges of the avenue: out on the right, back on the left. */
const buildTraffic = (scene: Scene, root: TransformNode, name: string, random: () => number): ((time: number) => void) => {
  const body = paint(scene, `${name}-car`, '#8b929c', 0.3);
  body.emissiveColor = new Color3(0.12, 0.13, 0.15);
  const hull = Mesh.MergeMeshes([
    CreateBox('car', { width: 5, height: 3.4, depth: 13 }, scene),
    (() => { const wing = CreateBox('wing', { width: 11, height: 0.8, depth: 4 }, scene); wing.position.z = -3; return wing; })(),
  ], true)!;
  hull.material = body;
  const part = (z: number, colour: string, long: number): Mesh => {
    const lamp = CreateBox(`${name}-car-light`, { width: 3.4, height: 1.6, depth: long }, scene);
    lamp.position.z = z;
    lamp.bakeCurrentTransformIntoVertices();
    lamp.material = glow(scene, `${name}-car-light-${colour}`, colour);
    return lamp;
  };
  const meshes = [hull, part(7, '#f2f6ff', 1.4), part(-13, '#ff7a3c', 13)];
  const matrices = new Float32Array(CARS * 16);
  for (const mesh of meshes) {
    mesh.parent = root;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
  }
  const span = (CITY.length + OUT) * 2;
  const cars = Array.from({ length: CARS }, (_, i): Car => {
    const side = (i % 4) as Side;
    // In two storeys along each deck, clear of the middle.
    const { at } = onDeck(side, (random() < 0.5 ? -1 : 1) * (40 + random() * 50), CITY.deck - 152 + random() * 12, 0, 0, 0, 0);
    return { x: at.x, y: at.y, start: random() * span, speed: (at.x + at.y > 0 ? 1 : -1) * (70 + random() * 80), size: 0.8 + random() * 0.9 };
  });
  const matrix = new Matrix();
  return (time) => {
    const seen = root.position.length() < SIGHT;
    for (const mesh of meshes) mesh.isVisible = seen;
    if (!seen) return;
    cars.forEach(({ x, y, start, speed, size }, i) => {
      const along = ((((start + speed * time) % span) + span) % span) - span / 2;
      // They grow out of nothing far beyond the ends, where nobody will notice.
      const scale = size * Math.min(1, (span / 2 - Math.abs(along)) / 260);
      const way = Math.sign(speed);
      Matrix.FromValuesToRef(scale * way, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale * way, 0, x, y, along, 1, matrix);
      matrix.copyToArray(matrices, i * 16);
    });
    for (const mesh of meshes) mesh.thinInstanceBufferUpdated('matrix');
  };
};
