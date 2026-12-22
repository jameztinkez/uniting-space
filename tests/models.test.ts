import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import { buildCrate, buildMine, buildRaider, buildRock, buildWreckage, raiderPaint } from '../src/render/models';
import { buildShip } from '../src/render/ship-model';
import { FreighterModel } from '../src/render/freighter';
import { CometModel } from '../src/render/comet';
import { DerelictModel } from '../src/render/derelict';
import { FortressModel } from '../src/render/fortress';
import { BirdModel } from '../src/render/bird';
import { WormModel } from '../src/render/worm';
import { RuinModel } from '../src/render/ruin';
import { GateModel } from '../src/render/gate';
import { HoleModel } from '../src/render/hole';
import { RingModel } from '../src/render/ring';
import { buildStationOf } from '../src/render/station';
import { STATION_DESIGNS } from '../src/sim/hulls';
import { buildSphere } from '../src/render/sphere';
import { noiseTexture } from '../src/render/textures';
import { loadSystems } from '../src/data/systems';
import { isHollow } from '../src/sim/shell';
import { STARTER_SHIP } from '../src/sim/ship';
import { GEAR_IDS, PARTS, PART_IDS, starterLoadout } from '../src/sim/parts';
import { ROCK_VARIANTS, createWorld } from '../src/sim/world';

it('builds every model', () => {
  const scene = new Scene(new NullEngine());
  buildShip(scene);
  buildRaider(scene, 'raider', raiderPaint(scene));
  for (const design of STATION_DESIGNS) buildStationOf(scene, design, design, noiseTexture(scene));
  const sphere = createWorld(loadSystems()[0]!, STARTER_SHIP).places.find(isHollow)!;
  buildSphere(scene, sphere, '#888888', '#ffaa66', noiseTexture(scene));
  const { freighters, rings, comets } = createWorld(loadSystems()[0]!, STARTER_SHIP);
  new FreighterModel(scene, freighters[0]!, noiseTexture(scene));
  for (const ring of rings) new RingModel(scene, ring, noiseTexture(scene));
  new CometModel(scene, comets[0]!, noiseTexture(scene), false);
  new DerelictModel(scene, createWorld(loadSystems()[0]!, STARTER_SHIP).derelicts[0]!, noiseTexture(scene));
  new GateModel(scene, createWorld(loadSystems()[0]!, STARTER_SHIP).places.find((p) => p.seal)!, noiseTexture(scene));
  const dark = createWorld(loadSystems()[1]!, STARTER_SHIP);
  new HoleModel(scene, dark.places.find((p) => p.kind === 'hole')!, dark.def.holes[0]!, noiseTexture(scene), noiseTexture(scene), false);
  new FortressModel(scene, dark.fortresses[0]!, noiseTexture(scene));
  for (const ruin of createWorld(loadSystems()[2]!, STARTER_SHIP).ruins) new RuinModel(scene, ruin, noiseTexture(scene));
  for (const bird of dark.birds) new BirdModel(scene, bird, noiseTexture(scene));
  for (const worm of createWorld(loadSystems()[2]!, STARTER_SHIP).worms) new WormModel(scene, worm, noiseTexture(scene));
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
  const looks = PART_IDS.filter((id) => PARTS[id].price > 0).map((id) => shape((l) => { l.parts[PARTS[id].slot] = id; }));
  looks.push(shape(() => {}), shape((l) => { l.gear = ['turret']; }), shape((l) => { l.gear = ['cloak']; }));
  expect(new Set(looks).size).toBe(looks.length);
  buildShip(scene, { ...starterLoadout(), gear: [...GEAR_IDS] }).dispose();
  // Nothing may be left behind, since the ship is rebuilt on every change.
  expect(scene.meshes).toHaveLength(0);
  expect(scene.materials).toHaveLength(0);
});
