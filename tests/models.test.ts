import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import { buildCrate, buildMine, buildRaider, buildRock, buildShip, buildStation, buildWreckage, raiderPaint } from '../src/render/models';
import { ROCK_VARIANTS } from '../src/sim/world';

it('builds every model', () => {
  const scene = new Scene(new NullEngine());
  buildShip(scene);
  buildRaider(scene, 'raider', raiderPaint(scene));
  buildStation(scene, 'station');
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
