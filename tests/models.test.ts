import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { OUTLAW_SHIPS, buildRaider } from '../src/render/fleet';
import { buildCrate, buildMine, buildRock, buildWreckage, raiderPaint } from '../src/render/models';
import { buildShip } from '../src/render/ship-model';
import { FreighterModel } from '../src/render/freighter';
import { CometModel } from '../src/render/comet';
import { DerelictModel } from '../src/render/derelict';
import { FortressModel } from '../src/render/fortress';
import { BirdModel } from '../src/render/bird';
import { WormModel } from '../src/render/worm';
import { RuinModel } from '../src/render/ruin';
import { GroundView } from '../src/render/ground';
import { GateModel } from '../src/render/gate';
import { HoleModel } from '../src/render/hole';
import { RingModel } from '../src/render/ring';
import { buildStationOf } from '../src/render/station';
import { STATION_DESIGNS, STATION_REACH } from '../src/sim/hulls';
import { THEMES } from '../src/sim/themes';
import { buildSphere } from '../src/render/sphere';
import { noiseTexture } from '../src/render/textures';
import { loadSystems } from '../src/data/systems';
import { surfaceOf } from '../src/sim/surface';
import { isHollow } from '../src/sim/shell';
import { STARTER_SHIP } from '../src/sim/ship';
import { FINERY_IDS, GEAR_IDS, PARTS, PART_IDS, starterLoadout, PRIZE_SHAPES, SHIP_SHAPE_IDS } from '../src/sim/parts';
import { ROCK_VARIANTS, type World, createWorld } from '../src/sim/world';

describe('models', () => {
  const scene = new Scene(new NullEngine());
  const noise = noiseTexture(scene);
  const [light, dark, hush] = loadSystems().map((def) => createWorld(def, STARTER_SHIP)) as [World, World, World];

  it('of the ships', () => {
    buildShip(scene);
    for (const kind of OUTLAW_SHIPS) buildRaider(scene, 'raider', raiderPaint(scene), kind);
    buildRaider(scene, 'patrol', raiderPaint(scene, '#6fb4ff'));
    new FreighterModel(scene, light.freighters[0]!, noise);
    new DerelictModel(scene, light.derelicts[0]!, noise);
  });
  it.each(THEMES)('of the %s ships and stations', (theme) => {
    const { root } = buildRaider(scene, theme, raiderPaint(scene, '#6fb4ff', theme), theme);
    // Shots land within 20 m or so of the middle, whatever the shape.
    for (const mesh of root.getChildMeshes()) expect(mesh.getBoundingInfo().boundingBox.extendSize.length()).toBeLessThan(16);
    for (const design of ['wheel', 'hangar'] as const) buildStationOf(scene, `${theme}-${design}`, design, noise, theme);
  });
  it.each(STATION_DESIGNS)('of a %s, no bigger than ships expect', (design) => {
    const { root } = buildStationOf(scene, design, design, noise);
    for (const mesh of root.getChildMeshes()) {
      mesh.computeWorldMatrix(true);
      const { minimumWorld, maximumWorld } = mesh.getBoundingInfo().boundingBox;
      for (const n of [...minimumWorld.asArray(), ...maximumWorld.asArray()]) expect(Math.abs(n)).toBeLessThanOrEqual(STATION_REACH[design] + 1);
    }
  });
  it('of a sphere', () => { buildSphere(scene, light.places.find(isHollow)!, '#888888', '#ffaa66', noise); });
  it('of a fortress', () => { new FortressModel(scene, dark.fortresses[0]!, noise); });
  it('of the rings, gates and ruins', () => {
    for (const ring of light.rings) new RingModel(scene, ring, noise);
    new GateModel(scene, light.places.find((p) => p.seal)!, noise);
    for (const ruin of hush.ruins) new RuinModel(scene, ruin, noise);
  });
  it('of the comets and black holes', () => {
    new CometModel(scene, light.comets[0]!, noise, false);
    new HoleModel(scene, dark.places.find((p) => p.kind === 'hole')!, dark.def.holes[0]!, noise, noise, false);
  });
  it('of the beasts', () => {
    for (const bird of dark.birds) new BirdModel(scene, bird, noise);
    for (const worm of hush.worms) new WormModel(scene, worm, noise);
  });
  it('of everything loose', () => {
    buildRock(scene, 1);
    buildCrate(scene);
    buildMine(scene, 'mine', '#ff0000');
    for (let variant = 0; variant < ROCK_VARIANTS; variant++) {
      const wreck = buildWreckage(scene, `wreck-${variant}`, variant);
      // Collisions treat every piece as a ball of radius 1.
      const { boundingSphere } = wreck.getBoundingInfo();
      expect(boundingSphere.radius).toBeGreaterThan(0.7);
      expect(boundingSphere.radius).toBeLessThan(1.6);
    }
  });
});

it('builds land in every direction, finest nearby', () => {
  const scene = new Scene(new NullEngine());
  const system = loadSystems()[0]!;
  const { ground, ship } = createWorld(surfaceOf(system, system.planets[0]!), STARTER_SHIP);
  const land = new GroundView(scene, ground!, noiseTexture(scene));
  let tries = 0;
  while (!land.prepare(ship.position) && tries < 500) tries++;
  expect(tries).toBeLessThan(500);
  const sizes = scene.meshes.filter((m) => m.name.startsWith('land-') && m.isEnabled()).map((m) => m.name);
  expect(new Set(sizes).size).toBeGreaterThan(3);
}, 20_000);

it('gives the ship a different look for every part', () => {
  const scene = new Scene(new NullEngine());
  const shape = (change: (loadout: ReturnType<typeof starterLoadout>) => void): string => {
    const loadout = starterLoadout();
    change(loadout);
    const ship = buildShip(scene, loadout);
    const points = ship.root.getChildMeshes().map((m) => {
      m.computeWorldMatrix(true);
      return m.getBoundingInfo().boundingBox.centerWorld.asArray().map((n) => n.toFixed(2)).join();
    });
    ship.dispose();
    return points.join(' ') + points.length;
  };
  const looks = PART_IDS.filter((id) => PARTS[id].price > 0 || PARTS[id].prize).map((id) => shape((l) => { l.parts[PARTS[id].slot] = id; }));
  looks.push(...FINERY_IDS.map((id) => shape((l) => { l.finery = [id]; })));
  looks.push(...PRIZE_SHAPES.map((id) => shape((l) => { l.shape = id; })));
  looks.push(shape(() => {}), shape((l) => { l.gear = ['turret']; }), shape((l) => { l.gear = ['cloak']; }));
  expect(new Set(looks).size).toBe(looks.length);
  buildShip(scene, { ...starterLoadout(), gear: [...GEAR_IDS], finery: [...FINERY_IDS] }).dispose();
  for (const shape of SHIP_SHAPE_IDS) buildShip(scene, { ...starterLoadout(), shape, gear: [...GEAR_IDS], finery: [...FINERY_IDS] }).dispose();
  // Nothing may be left behind, since the ship is rebuilt on every change.
  expect(scene.meshes).toHaveLength(0);
  expect(scene.materials).toHaveLength(0);
});

describe.each(SHIP_SHAPE_IDS.filter((shape) => shape !== 'standard' && shape !== 'sweetheart'))('leaves nothing floating beside the %s', (shape) => { it('from the showroom', () => {
  const scene = new Scene(new NullEngine());
  const CELL = 0.4;
  type Spot = readonly [number, number, number];
  /** Points all over a mesh, close together, so that big flat sides count as well as corners. */
  const surface = (mesh: AbstractMesh): Spot[] => {
    const [points, indices, at] = [mesh.getVerticesData(VertexBuffer.PositionKind)!, mesh.getIndices()!, mesh.computeWorldMatrix(true)];
    const corner = (i: number): Spot => Vector3.TransformCoordinates(Vector3.FromArray(points, indices[i]! * 3), at).asArray() as unknown as Spot;
    const spots: Spot[] = [];
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
      const far = (p: Spot, q: Spot): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      const many = Math.max(1, Math.ceil(Math.max(far(a, b), far(b, c), far(c, a)) / 0.3));
      for (let u = 0; u <= many; u++) for (let v = 0; v <= many - u; v++) spots.push([0, 1, 2].map((k) => (a[k]! * u + b[k]! * v + c[k]! * (many - u - v)) / many) as unknown as Spot);
    }
    return spots;
  };
  const key = (x: number, y: number, z: number): string => `${x},${y},${z}`;
  const cellOf = (p: Spot): Spot => p.map((n) => Math.round(n / CELL)) as unknown as Spot;
  const touches = (cells: Set<string>, spots: Spot[]): boolean => spots.some((p) => {
    const [x, y, z] = cellOf(p);
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dz of [-1, 0, 1]) if (cells.has(key(x + dx, y + dy, z + dz))) return true;
    return false;
  });
  const join = (cells: Set<string>, spots: Spot[]): void => { for (const p of spots) cells.add(key(...(cellOf(p) as [number, number, number]))); };
  /** Everything that is not joined to what is there already, directly or through something else that is. */
  const loose = (cells: Set<string>, meshes: AbstractMesh[]): string[] => {
    let left = meshes.map((m) => ({ name: m.name, spots: surface(m) }));
    for (let before = -1; before !== left.length;) {
      before = left.length;
      left = left.filter(({ spots }) => {
        const joined = touches(cells, spots);
        if (joined) join(cells, spots);
        return !joined;
      });
    }
    return left.map((m) => m.name);
  };
  const plain = { ...starterLoadout(), shape };
  const bare = buildShip(scene, plain);
  const [body, ...rest] = bare.root.getChildMeshes();
  const whole = new Set<string>();
  join(whole, surface(body!));
  const problems = loose(whole, rest);
  const count = rest.length + 1;
  bare.dispose();
  const check = (what: string, change: object, isPart: boolean): void => {
    const ship = buildShip(scene, { ...plain, ...change });
    const meshes = ship.root.getChildMeshes();
    // Extras are built last, on the same ship. Another part can change all of it.
    const cells = new Set(isPart ? [] : whole);
    if (isPart) join(cells, surface(meshes[0]!));
    const names = loose(cells, meshes.slice(isPart ? 1 : count));
    ship.dispose();
    if (names.length > 0) problems.push(`${what}: ${names.join()}`);
  };
  for (const id of PART_IDS.filter((id) => !PARTS[id].prize)) check(id, { parts: { ...plain.parts, [PARTS[id].slot]: id } }, true);
  for (const id of GEAR_IDS) check(id, { gear: [id] }, false);
  // Stars, a halo, and a cub who flies by himself are meant to be off the ship.
  for (const id of FINERY_IDS.filter((id) => !['constellation', 'halo', 'lion-cub'].includes(id))) check(id, { finery: [id] }, false);
  expect(problems).toEqual([]);
}, 30_000); });

it('leaves nothing floating above the curvy ship', () => {
  const scene = new Scene(new NullEngine());
  const corners = (meshes: AbstractMesh[]): number[][] => meshes.flatMap((m) => {
    const [points, at] = [m.getVerticesData(VertexBuffer.PositionKind)!, m.computeWorldMatrix(true)];
    return Array.from({ length: points.length / 3 }, (_, i) => Vector3.TransformCoordinates(Vector3.FromArray(points, i * 3), at).asArray());
  });
  // A balloon on a string, stars, a halo, and a cub who flies by himself are meant to be off the ship.
  const free = ['constellation', 'halo', 'lion-cub'];
  const plain = { ...starterLoadout(), shape: 'sweetheart' as const };
  const base = buildShip(scene, plain);
  const count = base.root.getChildMeshes().length;
  const skin = corners(base.root.getChildMeshes());
  base.dispose();
  const extras = [...GEAR_IDS.map((id) => ({ id, change: { gear: [id] } })), ...FINERY_IDS.filter((id) => !free.includes(id)).map((id) => ({ id, change: { finery: [id] } }))];
  const floating = extras.flatMap(({ id, change }) => {
    const ship = buildShip(scene, { ...plain, ...change });
    const all = ship.root.getChildMeshes();
    const names = [...all.reduce((n, m) => n.set(m.name, (n.get(m.name) ?? 0) + 1), new Map<string, number>())];
    // The extra ones are built last.
    const extra = corners(all.slice(count));
    const gap = extra.length === 0 ? 0 : Math.min(...extra.map(([x, y, z]) => Math.min(...skin.map(([a, b, c]) => Math.hypot(x! - a!, y! - b!, z! - c!)))));
    ship.dispose();
    return gap > 0.35 ? [`${id}: ${gap.toFixed(2)} m, ${names.length}`] : [];
  });
  expect(floating).toEqual([]);
}, 90_000);
