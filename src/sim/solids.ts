import { type Vec3, add, distance, dot, length, normalize, scale, sub } from './math';
import type { Place, World } from './world';

const HULL_CLEARANCE = 30;
const ROCK_CLEARANCE = 7;
const BOUNCE = 0.35;

/** How much faster you may close on something large for each metre between you and its surface. */
const CLOSING_RATE = 1.5;

/** Places a ship can fly into. */
const isOpen = (p: Place): boolean => p.kind === 'wormhole' || p.kind === 'cloud';

interface Mover {
  position: Vec3;
  velocity: Vec3;
}

/** Keeps a ship out of everything solid, bouncing it off. Returns true if it hit something. */
export const collide = (world: World, mover: Mover): boolean => {
  let hit = false;
  for (const p of world.places) {
    if (isOpen(p)) continue;
    if (p.kind !== 'field') {
      hit = bounce(mover, p.position, p.radius + HULL_CLEARANCE) || hit;
      continue;
    }
    if (distance(p.position, mover.position) > p.radius * 1.2) continue;
    for (const rock of world.rocks.get(p.id) ?? []) {
      hit = bounce(mover, add(p.position, rock.position), rock.radius + ROCK_CLEARANCE) || hit;
    }
  }
  return hit;
};

/**
 * Brakes a ship heading straight for a star, planet or station, so nobody hits one at warp speed.
 * Only the speed towards the surface is limited: flying past, over or away costs nothing.
 */
export const softenApproach = (world: World, mover: Mover): void => {
  for (const p of world.places) {
    if (isOpen(p) || p.kind === 'field') continue;
    const offset = sub(p.position, mover.position);
    const range = length(offset);
    const towards = scale(offset, 1 / range);
    const closing = dot(mover.velocity, towards);
    const gap = Math.max(0, range - p.radius - HULL_CLEARANCE);
    const limit = world.stats.thrusterSpeed + gap * CLOSING_RATE;
    if (closing > limit) mover.velocity = sub(mover.velocity, scale(towards, closing - limit));
  }
};

const bounce = (mover: Mover, centre: Vec3, radius: number): boolean => {
  const offset = sub(mover.position, centre);
  if (length(offset) >= radius) return false;
  const normal = normalize(offset);
  mover.position = add(centre, scale(normal, radius));
  const inward = dot(mover.velocity, normal);
  if (inward >= 0) return false;
  mover.velocity = sub(mover.velocity, scale(normal, inward * (1 + BOUNCE)));
  return true;
};

/** True if a point is inside a star, planet, station or rock, so shots stop there. */
export const insideSolid = (world: World, point: Vec3): boolean => {
  for (const p of world.places) {
    if (isOpen(p)) continue;
    const range = distance(p.position, point);
    if (p.kind !== 'field') {
      if (range < p.radius) return true;
      continue;
    }
    if (range > p.radius * 1.1) continue;
    const [x, y, z] = [point.x - p.position.x, point.y - p.position.y, point.z - p.position.z];
    for (const rock of world.rocks.get(p.id) ?? []) {
      const r = rock.position;
      if ((x - r.x) ** 2 + (y - r.y) ** 2 + (z - r.z) ** 2 < rock.radius ** 2) return true;
    }
  }
  return false;
};
