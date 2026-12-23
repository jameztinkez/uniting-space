import type { World } from '../sim/world';
import { type Vec3, clamp, distance, dot, length, normalize, rotate, sub, vec } from '../sim/math';
import { gale } from '../sim/storms';
import type { LoopLevels } from './loops';

/** How loud a sound at `position` is, and which side it comes from (-1 left, 1 right). */
export const placeSound = (world: World, position: Vec3, reach: number): { gain: number; pan: number; dullness: number } => {
  const { ship } = world;
  const offset = sub(position, ship.position);
  const range = length(offset);
  const right = rotate(ship.orientation, vec(1, 0, 0));
  return {
    gain: 1 / (1 + (range / reach) ** 2),
    // Sounds right on top of the ship stay central.
    pan: dot(normalize(offset), right) * 0.8 * clamp(range / 60, 0, 1),
    dullness: clamp(range / (reach * 4), 0, 1),
  };
};

const WORMHOLE_EARSHOT = 3500;

export const SILENT: LoopLevels = { engine: 0, thruster: 0, charge: 0, warp: 0, coast: 0, wormhole: 0, plasma: 0, beam: 0, heat: 0, gas: 0, pull: 0, storm: 0 };

export const loopLevels = (world: World): LoopLevels => {
  const { ship, stats } = world;
  if (world.relaunchIn > 0) return SILENT;

  const speed = length(ship.velocity);
  const fast = clamp((speed - stats.thrusterSpeed) / (stats.warpSpeed - stats.thrusterSpeed), 0, 1);
  const inWarp = ship.drive === 'warp';
  const nearest = Math.min(
    ...world.places.filter((p) => p.kind === 'wormhole').map((p) => distance(p.position, ship.position)),
    WORMHOLE_EARSHOT,
  );
  return {
    engine: ship.engineCut || world.debris ? 0 : 0.12 + 0.88 * ship.throttle,
    thruster: ship.thrusterActive ? 1 : 0,
    charge: ship.drive === 'charging' ? ship.warpCharge : 0,
    warp: inWarp ? 0.35 + 0.65 * fast : 0,
    coast: inWarp ? 0 : Math.sqrt(fast),
    wormhole: (1 - nearest / WORMHOLE_EARSHOT) ** 1.5,
    heat: world.heat,
    pull: world.fall ? clamp(length(world.fall.velocity) / stats.thrusterSpeed, 0, 1) : 0,
    storm: gale(world) * (world.storm?.sheltered ? 0.25 : 1),
    // Air rushing past sounds much like the gas of a comet.
    gas: world.cloud?.water ? 0.12 + clamp(speed / stats.thrusterSpeed, 0, 1) * 0.35 : world.ground ? clamp(speed / stats.thrusterSpeed, 0, 1) * 0.6 : world.ride?.strength ?? 0,
    beam: world.mining.active || world.tractor.active ? 1 : 0,
    plasma: world.cloud && !world.cloud.water ? clamp((1 - distance(world.cloud.position, ship.position) / world.cloud.radius) * 5, 0, 1) : 0,
  };
};
