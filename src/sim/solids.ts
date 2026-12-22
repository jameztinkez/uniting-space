import { type Vec3, add, distance, dot, length, normalize, scale, sub } from './math';
import type { World } from './world';

const HULL_CLEARANCE = 30;
const ROCK_CLEARANCE = 7;
const BOUNCE = 0.35;

interface Mover {
  position: Vec3;
  velocity: Vec3;
}

/** Keeps a ship out of everything solid, bouncing it off. Returns true if it hit something. */
export const collide = (world: World, mover: Mover): boolean => {
  let hit = false;
  for (const p of world.places) {
    if (p.kind === 'wormhole') continue;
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
    if (p.kind === 'wormhole') continue;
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
