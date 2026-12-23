import { type Vec3, add, distance, fromRotationVector, length, normalize, rotate, scale, sub, vec } from './math';
import type { ShipStats } from './ship';
import { bounce } from './solids';
import type { CloudDef } from './system';
import { toVec } from './system';
import type { World, WorldEvent } from './world';

/** How much of its speed a ship keeps under water. */
export const WATER_SPEED = 0.6;
/** Seconds for water to take most of the speed off a ship that dives in too fast, and off one with its engine cut. */
const SPLASH_TIME = 0.55;
const SETTLE_TIME = 3.5;

/** A whale is the biggest thing that has ever been friendly. */
export const WHALE = { long: 760, thick: 118 };
export const WHALE_SPEED = 75;
/** Each one swims round in a circle of its own, this far out from the middle of the water. */
const LANES = [0.72, 0.58, 0.83, 0.65, 0.78, 0.53];
const TILTS = [vec(0.25, 0, 0.1), vec(-0.4, 0, 0.35), vec(0.1, 0, -0.5), vec(0.7, 0, 0.1), vec(-0.2, 0, -0.25), vec(-0.65, 0, 0.5)];
/** How far a song carries, and the seconds between two of them. */
const EARSHOT = 7000;
const SONG_EVERY = 17;

/** The same ship, held back by water. */
export const inWater = (stats: ShipStats): ShipStats => ({ ...stats, maxSpeed: stats.maxSpeed * WATER_SPEED, thrusterSpeed: stats.thrusterSpeed * WATER_SPEED });

/** Where a whale is. It never stops, and never gets anywhere either. */
export const whaleAt = (sea: Pick<CloudDef, 'position' | 'radius' | 'seed'>, i: number, time: number): Vec3 => {
  const out = sea.radius * LANES[i % LANES.length]!;
  const way = i % 2 ? -1 : 1;
  const a = sea.seed + i * 2.4 + (way * time * WHALE_SPEED) / out;
  const flat = vec(Math.cos(a) * out, Math.sin(a * 5) * 260, Math.sin(a) * out);
  return add(toVec(sea.position), rotate(fromRotationVector(TILTS[i % TILTS.length]!), flat));
};

/** Takes the speed off a ship in the water. Slowing down is quick at first, then gentle enough to drift. */
export const dragThrough = (world: World, dt: number): void => {
  const { ship, stats } = world;
  if (!world.cloud?.water || world.swallowedBy) return;
  const speed = length(ship.velocity);
  const most = stats.thrusterSpeed * WATER_SPEED;
  if (speed > most) ship.velocity = scale(ship.velocity, (most + (speed - most) * Math.exp(-dt / SPLASH_TIME)) / speed);
  if (ship.engineCut) ship.velocity = scale(ship.velocity, Math.exp(-dt / SETTLE_TIME));
};

export const stepSeas = (world: World, dt: number, events: WorldEvent[]): void => {
  if (!world.cloud?.water || world.relaunchIn > 0) return;
  const sea = world.def.clouds.find((c) => c.id === world.cloud!.id)!;
  for (let i = 0; i < sea.whales; i++) {
    const at = whaleAt(sea, i, world.time);
    const range = distance(at, world.ship.position);
    if (range > EARSHOT) continue;
    const velocity = scale(sub(at, whaleAt(sea, i, world.time - 0.1)), 10);
    // They take turns, so that each can hear the others.
    const turn = (i / sea.whales) * SONG_EVERY;
    if (Math.floor((world.time + turn) / SONG_EVERY) !== Math.floor((world.time + turn - dt) / SONG_EVERY)) {
      events.push({ type: 'whale-song', position: at, velocity, first: !world.metWhale });
      world.metWhale = true;
    }
    if (range > WHALE.long) continue;
    // Four balls in a line are near enough to its shape. It does not notice being bumped into.
    const ahead = normalize(velocity);
    for (const [along, thick] of [[0.32, 0.8], [0.1, 1], [-0.12, 0.9], [-0.3, 0.5]] as const) bounce(world.ship, add(at, scale(ahead, along * WHALE.long)), WHALE.thick * thick + 12, velocity);
  }
};
