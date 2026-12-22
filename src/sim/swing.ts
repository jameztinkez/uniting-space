import { type Target, leadPoint } from './combat';
import { angleBetween, clamp, cross, fromRotationVector, length, mul, normalize, normalizeQuat, scale, sub, vec } from './math';
import { type Controls, forwardOf } from './ship';
import type { World } from './world';

/** The ship turning by itself to bring its guns to bear on an enemy the pilot just picked. */
export interface Swing {
  target: Target;
  /** Seconds before it gives up. */
  left: number;
}

/** Radians per second: far quicker than a pilot can turn, so half way round takes well under a second. */
const FASTEST = 6;
const SLOWEST = 0.8;
/** Slows down for the last part, so it settles rather than stops dead. */
const EASE = 9;
const CLOSE_ENOUGH = 0.012;
const TIME_LIMIT = 1.5;

/** Starts turning to the locked enemy. The autopilot and the warp drive need the ship pointing their way. */
export const beginSwing = (world: World): void => {
  const free = world.ship.drive === 'normal' && !world.autopilot && world.relaunchIn <= 0;
  world.swing = world.lock && free ? { target: world.lock, left: TIME_LIMIT } : null;
};

/** While the ship swings, the pilot's own steering waits. Everything else still works. */
export const steeringDuring = (world: World, controls: Controls): Controls =>
  world.swing ? { ...controls, yaw: 0, pitch: 0, roll: 0 } : controls;

/** Turns the ship towards where its lasers would meet the target. */
export const stepSwing = (world: World, dt: number): void => {
  const { swing, ship, stats } = world;
  if (!swing) return;
  swing.left -= dt;
  if (!swing.target.alive || swing.left <= 0 || ship.drive !== 'normal' || world.autopilot) {
    world.swing = null;
    return;
  }
  const forward = forwardOf(ship);
  const aim = normalize(leadPoint(
    sub(swing.target.position, ship.position), sub(swing.target.velocity, ship.velocity), stats.laser.speed,
  ));
  const angle = angleBetween(forward, aim);
  const step = Math.min(angle, clamp(angle * EASE, SLOWEST, FASTEST) * dt);
  let axis = cross(forward, aim);
  // Dead astern there is no shortest way round, so go over the wing.
  if (length(axis) < 1e-6) axis = cross(forward, Math.abs(forward.y) < 0.9 ? vec(0, 1, 0) : vec(1, 0, 0));
  ship.orientation = normalizeQuat(mul(fromRotationVector(scale(normalize(axis), step)), ship.orientation));
  ship.angularVelocity = vec();
  if (angle - step < CLOSE_ENOUGH) world.swing = null;
};
