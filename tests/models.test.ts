import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { buildRaider } from '../src/render/fleet';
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
    buildRaider(scene, 'raider', raiderPaint(scene));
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
