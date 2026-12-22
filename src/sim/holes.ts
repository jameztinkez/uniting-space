import { destroyPlayer, destroyRaider } from './combat';
import { type Vec3, add, clamp, length, scale, sub } from './math';
import type { Place, World, WorldEvent } from './world';

/** What a black hole is doing to the ship. */
export interface Fall {
  hole: Place;
  /** Space itself falls in at this speed. A ship under power has to outrun it. */
  velocity: Vec3;
  /** Speed gained each second by a ship that only drifts. */
  pull: Vec3;
}

/** How far out the pull is felt, against the radius of the hole. */
export const HOLE_REACH = 9;
/** Closer than this the engine alone cannot get away. */
export const NO_RETURN = 5;
/** The autopilot and other traffic stay at least this far out. */
export const HOLE_DANGER = 5.5;
/** Speed of the fall at the point where an ordinary engine only just holds its own. */
const HOLDING_SPEED = 500;
const STEEPNESS = 0.75;

/** How fast things fall at some distance from a hole. */
export const fallSpeed = (radius: number, range: number): number => {
  const far = range / radius;
  const edge = clamp((HOLE_REACH - far) / 2, 0, 1);
  return HOLDING_SPEED * (NO_RETURN / Math.max(1, far)) ** STEEPNESS * edge * edge * (3 - 2 * edge);
};

/** The pull of whichever hole is near enough to matter at a point, if any. */
export const fallAt = (world: World, point: Vec3): Fall | null => {
  for (const hole of world.places) {
    if (hole.kind !== 'hole') continue;
    const offset = sub(hole.position, point);
    const range = Math.max(1, length(offset));
    const speed = fallSpeed(hole.radius, range);
    if (speed === 0) continue;
    const inward = scale(offset, 1 / range);
    return { hole, velocity: scale(inward, speed), pull: scale(inward, (STEEPNESS * speed * speed) / range) };
  }
  return null;
};

/** Notices when the pilot comes within the pull of a hole, or gets clear of it. */
export const updateFall = (world: World, events: WorldEvent[]): void => {
  const before = world.fall;
  // The warp drive outruns it, right up to where gravity stops the drive.
  world.fall = world.ship.drive === 'warp' ? null : fallAt(world, world.ship.position);
  if (world.fall?.hole !== before?.hole) events.push({ type: 'hole', place: (world.fall ?? before)!.hole, inside: world.fall !== null });
};

const isSwallowed = ({ hole }: Fall, point: Vec3): boolean => length(sub(hole.position, point)) < hole.radius;

/** Drags everything loose towards the holes, and takes whatever falls in. */
export const stepHoles = (world: World, dt: number, events: WorldEvent[]): void => {
  if (!world.places.some((p) => p.kind === 'hole')) return;
  if (world.relaunchIn <= 0 && world.fall && isSwallowed(world.fall, world.ship.position)) {
    events.push({ type: 'swallowed', place: world.fall.hole });
    destroyPlayer(world, events);
  }
  for (const raider of world.raiders) {
    const fall = raider.alive ? fallAt(world, raider.position) : null;
    if (!fall) continue;
    raider.position = add(raider.position, scale(fall.velocity, dt));
    if (isSwallowed(fall, raider.position)) destroyRaider(world, raider, events);
  }
  // Shots curve, so aim to the side.
  for (const shot of [...world.bolts, ...world.torpedoes]) {
    const fall = fallAt(world, shot.position);
    if (!fall) continue;
    shot.carry = add(shot.carry, scale(fall.pull, dt));
    if (isSwallowed(fall, shot.position)) shot.life = 0;
  }
  const keep = (thing: { position: Vec3 }): boolean => {
    const fall = fallAt(world, thing.position);
    if (fall) thing.position = add(thing.position, scale(fall.velocity, dt * 0.5));
    return !fall || !isSwallowed(fall, thing.position);
  };
  world.mines = world.mines.filter(keep);
  world.crates = world.crates.filter(keep);
};

/** What the pilot can still do about it: 'engine', 'thruster', or 'coast' once neither will do. */
export const wayOut = ({ fall, stats }: World): 'engine' | 'thruster' | 'coast' | null => {
  if (!fall) return null;
  const speed = length(fall.velocity);
  return speed < stats.maxSpeed * 0.95 ? 'engine' : speed < stats.thrusterSpeed * 0.95 ? 'thruster' : 'coast';
};

