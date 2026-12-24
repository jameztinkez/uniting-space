import { type Vec3, add, distance, dot, length, normalize, scale, sub, vec } from './math';
import { SHIP_ROOM, type Solid, blockAhead, boreAhead, isInHull, overlap, toHull } from './hulls';
import { type HollowPlace, alongDoor, doorAt, isHollow, meetsBall } from './shell';
import { skim } from './ground';
import { brush } from './scenery';
import { type CarvedPlace, awayFromWall, isCarved, wallAhead } from './carved';
import { TRACK, TRAIN_SPEED, isInTrain, trainAt } from './trains';
import type { Place, World } from './world';

const HULL_CLEARANCE = 30;
const ROCK_CLEARANCE = 7;
const BOUNCE = 0.35;

/** How much faster you may close on something large for each metre between you and its surface. */
const CLOSING_RATE = 1.5;
/** The most speed left when it touches. */
const TOUCH_SPEED = 260;

/** Places a ship can fly into, or that something else keeps it out of. */
const isOpen = (p: Place): boolean => p.kind === 'wormhole' || p.kind === 'cloud' || p.kind === 'hole' || p.kind === 'image' || p.kind === 'sight';

interface Mover {
  position: Vec3;
  velocity: Vec3;
}

/** Keeps a ship out of everything solid, bouncing it off. Returns true if it hit something. */
export const collide = (world: World, mover: Mover): boolean => {
  let hit = false;
  if (world.ground) {
    hit = brush(world.ground, mover) > 0;
    hit = skim(world.ground, mover) > 0 || hit;
  }
  for (const train of world.trains) {
    const { rail, trucks } = trainAt(train, mover.position, mover.velocity);
    for (const truck of trucks) hit = bounceOffHull(truck, mover, scale(truck.way, TRAIN_SPEED)) || hit;
    if (rail) hit = bounce(mover, add(rail, scale(train.up, -84)), TRACK) || hit;
  }
  for (const p of world.places) {
    // A train is dealt with above, truck by truck.
    if (p.kind === 'train') continue;
    // The stone round a gate is solid, though the wormhole in it is not.
    if (isOpen(p) && !p.hull) continue;
    if (isCarved(p)) {
      hit = bounceOffWalls(p, mover) || hit;
      continue;
    }
    if (isHollow(p)) {
      hit = bounceOffShell(p, mover) || hit;
      continue;
    }
    if (p.hull) {
      if (distance(p.position, mover.position) < Math.max(p.radius, 560) + HULL_CLEARANCE) hit = bounceOffHull({ ...p, hull: p.hull }, mover, p.velocity) || hit;
      continue;
    }
    if (p.kind !== 'field') {
      hit = bounce(mover, p.position, p.radius + HULL_CLEARANCE, p.velocity) || hit;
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
    // What matters near a fortress or a city is whether there is metal ahead, not where its middle is.
    // The ship's computer is as easily fooled by a reflection as anybody, until it has been seen through.
    if ((isOpen(p) && !(p.image && !p.charted)) || p.kind === 'field' || p.kind === 'train' || p.kind === 'ring' || p.kind === 'fortress' || p.hull?.vast) continue;
    if (isCarved(p)) {
      softenWalls(p, mover);
      continue;
    }
    if (isHollow(p)) {
      softenShell(p, mover);
      continue;
    }
    const offset = sub(p.position, mover.position);
    const range = length(offset);
    const towards = scale(offset, 1 / range);
    const closing = dot(sub(mover.velocity, p.velocity), towards);
    const gap = Math.max(0, range - p.radius - HULL_CLEARANCE);
    const limit = TOUCH_SPEED + gap * CLOSING_RATE;
    if (closing > limit) mover.velocity = sub(mover.velocity, scale(towards, closing - limit));
  }
};

/** Only slows a ship that has a wall ahead of it. Along a tunnel or through a gap, it keeps all its speed. */
const softenWalls = (p: CarvedPlace, mover: Mover): void => {
  const speed = length(mover.velocity);
  const sight = speed / CLOSING_RATE;
  const from = sub(mover.position, p.position);
  if (speed <= TOUCH_SPEED || length(from) > p.carve.reach + sight + HULL_CLEARANCE) return;
  const ahead = wallAhead(p.carve, from, scale(mover.velocity, 1 / speed), sight, HULL_CLEARANCE);
  if (ahead === null) return;
  const limit = TOUCH_SPEED + ahead * CLOSING_RATE;
  if (speed > limit) mover.velocity = scale(mover.velocity, limit / speed);
};

/** Where two walls meet it takes more than one push to get clear. */
const bounceOffWalls = (p: CarvedPlace, mover: Mover): boolean => {
  if (distance(p.position, mover.position) > p.carve.reach + HULL_CLEARANCE) return false;
  let hit = false;
  for (let i = 0; i < 4; i++) {
    const offset = sub(mover.position, p.position);
    const gap = p.carve.free(offset);
    if (gap >= HULL_CLEARANCE) break;
    const normal = awayFromWall(p.carve, offset);
    mover.position = add(mover.position, scale(normal, HULL_CLEARANCE - gap + 0.01));
    hit = rebound(mover, normal) || hit;
  }
  return hit;
};

/** Brakes a ship about to hit the metal of a ring. Through the middle or past the outside, it keeps all its speed, even in warp. */
export const softenRings = (world: World, mover: Mover): void => {
  for (const p of world.places) {
    const ring = p.hull?.ring;
    if (!ring) continue;
    const speed = length(mover.velocity);
    if (speed <= TOUCH_SPEED || distance(p.position, mover.position) > speed / CLOSING_RATE + ring.radius + ring.tube) continue;
    const from = toHull(p, mover.position);
    const way = scale(sub(toHull(p, add(mover.position, mover.velocity)), from), 1 / speed);
    // How far to the plane of the ring, and how wide of the middle that is. Edge on, the rim is simply in the way.
    const flat = Math.abs(way.z) < 0.1;
    const ahead = flat ? -dot(from, way) : -from.z / way.z;
    if (ahead <= 0) continue;
    const landing = add(from, scale(way, ahead));
    const wide = Math.hypot(landing.x, landing.y);
    const thick = ring.tube + HULL_CLEARANCE;
    if (flat ? wide > ring.radius + thick || Math.abs(landing.z) > thick : Math.abs(wide - ring.radius) > thick) continue;
    const gap = Math.max(0, ahead - (flat ? ring.radius : 0) - thick);
    const limit = TOUCH_SPEED + gap * CLOSING_RATE;
    if (speed > limit) mover.velocity = scale(mover.velocity, limit / speed);
  }
};

/** Brakes a ship about to hit a fortress. Along the trench or down the shaft, it keeps all its speed. */
export const softenBores = (world: World, mover: Mover): void => {
  for (const p of world.places) {
    const bore = p.hull?.bore;
    const speed = length(mover.velocity);
    if (!bore || speed <= TOUCH_SPEED || distance(p.position, mover.position) > bore.radius + speed) continue;
    const from = toHull(p, mover.position);
    const way = scale(sub(toHull(p, add(mover.position, mover.velocity)), from), 1 / speed);
    const ahead = boreAhead(bore, from, way, speed / CLOSING_RATE, SHIP_ROOM - 2);
    if (ahead === null) continue;
    const limit = TOUCH_SPEED + ahead * CLOSING_RATE;
    if (speed > limit) mover.velocity = scale(mover.velocity, limit / speed);
  }
};

/** Brakes a ship about to hit part of a city. Down its avenue it keeps all its speed. */
export const softenCities = (world: World, mover: Mover): void => {
  for (const p of world.places) {
    if (!p.hull?.vast) continue;
    const speed = length(mover.velocity);
    const sight = speed / CLOSING_RATE;
    if (speed <= TOUCH_SPEED || distance(p.position, mover.position) > p.radius + sight) continue;
    const to = add(mover.position, scale(mover.velocity, sight / speed));
    const ahead = blockAhead(p.hull, toHull(p, mover.position), toHull(p, to), SHIP_ROOM - 2);
    if (ahead === null) continue;
    const limit = TOUCH_SPEED + ahead * CLOSING_RATE;
    if (speed > limit) mover.velocity = scale(mover.velocity, limit / speed);
  }
};

export const bounce = (mover: Mover, centre: Vec3, radius: number, moving = vec()): boolean => {
  const offset = sub(mover.position, centre);
  if (length(offset) >= radius) return false;
  const normal = normalize(offset);
  mover.position = add(centre, scale(normal, radius));
  mover.velocity = sub(mover.velocity, moving);
  const hit = rebound(mover, normal);
  mover.velocity = add(mover.velocity, moving);
  return hit;
};

/** Turns back any speed into the surface. Returns true if there was some. */
const rebound = (mover: Mover, normal: Vec3): boolean => {
  const inward = dot(mover.velocity, normal);
  if (inward >= 0) return false;
  mover.velocity = sub(mover.velocity, scale(normal, inward * (1 + BOUNCE)));
  return true;
};

/** In a corner a ship touches two walls, so it takes more than one push to get clear. */
export const bounceOffHull = (solid: Solid, mover: Mover, moving = vec()): boolean => {
  let hit = false;
  // What matters is how fast they meet, not how fast either is going.
  mover.velocity = sub(mover.velocity, moving);
  for (let i = 0; i < 3; i++) {
    const touch = overlap(solid, mover.position);
    if (!touch) break;
    mover.position = add(mover.position, scale(touch.normal, touch.depth + 0.01));
    hit = rebound(mover, touch.normal) || hit;
  }
  mover.velocity = add(mover.velocity, moving);
  return hit;
};

const bounceOffShell = (p: HollowPlace, mover: Mover): boolean => {
  const offset = sub(mover.position, p.position);
  const range = length(offset);
  const [inner, outer] = [p.shell.inner - HULL_CLEARANCE, p.radius + HULL_CLEARANCE];
  if (range <= inner || range >= outer) return false;
  const door = doorAt(p.shell, offset);
  if (door) {
    // In the doorway only its round wall is in the way.
    const { along, aside, off } = alongDoor(offset, door);
    const free = door.radius - HULL_CLEARANCE;
    if (off <= free) return false;
    mover.position = add(p.position, add(scale(door.axis, along), scale(aside, free / off)));
    return rebound(mover, scale(aside, -1 / off));
  }
  const outside = range > (inner + outer) / 2;
  const outward = scale(offset, 1 / range);
  mover.position = add(p.position, scale(outward, outside ? outer : inner));
  return rebound(mover, outside ? outward : scale(outward, -1));
};

/** As for solid things, unless the ship is on course for a door. */
const softenShell = (p: HollowPlace, mover: Mover): void => {
  const speed = length(mover.velocity);
  if (speed <= TOUCH_SPEED) return;
  const offset = sub(mover.position, p.position);
  const range = length(offset);
  const outside = range > p.radius;
  if (!outside && range > p.shell.inner) return;
  const face = outside ? p.radius : p.shell.inner;
  const landing = meetsBall(offset, scale(mover.velocity, 1 / speed), face);
  if (!landing || doorAt(p.shell, landing)) return;
  const towards = scale(offset, (outside ? -1 : 1) / range);
  const closing = dot(mover.velocity, towards);
  const limit = TOUCH_SPEED + Math.max(0, Math.abs(range - face) - HULL_CLEARANCE) * CLOSING_RATE;
  if (closing > limit) mover.velocity = sub(mover.velocity, scale(towards, closing - limit));
};

/** True if a point is inside a star, planet, station or rock, so shots stop there. */
export const insideSolid = (world: World, point: Vec3): boolean => {
  if (world.ground && point.y < world.ground.surface(point.x, point.z)) return true;
  if (world.trains.some((t) => isInTrain(t, point))) return true;
  for (const p of world.places) {
    if (isOpen(p) || p.kind === 'train') continue;
    const range = distance(p.position, point);
    if (isCarved(p)) {
      if (range < p.carve.reach && p.carve.free(sub(point, p.position)) < 0) return true;
      continue;
    }
    if (isHollow(p)) {
      if (range > p.shell.inner && range < p.radius && !doorAt(p.shell, sub(point, p.position))) return true;
      continue;
    }
    if (p.hull) {
      if (range < p.radius && isInHull({ ...p, hull: p.hull }, point)) return true;
      continue;
    }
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
