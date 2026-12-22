import type { GoodId } from './goods';
import { type Vec3, add, clamp, cross, distance, dot, length, normalize, scale, sub, vec } from './math';
import { type CometDef, type SystemDef, toVec } from './system';
import type { Place, World, WorldEvent } from './world';

/** A ball of ice on a long orbit round the star. Its place moves along with it. */
export interface Comet {
  place: Place;
  def: CometDef;
  previousPosition: Vec3;
  /** Which way the tail streams, and which way it did a step ago. */
  tail: Vec3;
  previousTail: Vec3;
  /** How fast the tail swings round: metres per second, for each metre along it. */
  sweep: Vec3;
}

/** How the gas around a comet carries a ship along with it. */
export interface Ride {
  comet: Comet;
  /** 0 at the edge of the gas, 1 in the thick of it. */
  strength: number;
  /** How fast the gas around the ship is moving. */
  velocity: Vec3;
}

/** The gas round the head reaches this far from its surface: a little past the point where its gravity ends a warp. */
export const COMA = 2600;
/** Gravity reaches this far from the surface, so ships leave warp already inside the gas. */
export const COMET_GRAVITY = 2000;
/** How wide the tail is at the head and at the far end, against the radius of the ice. */
const [NARROW, WIDE] = [2, 6];
/** The share of the gas, from the outside in, over which its grip grows to full. */
const EDGE = 0.4;
/** The star blows the tail straight out, and it lags a little behind the ice. */
const LAG = 0.55;

const TURN = Math.PI * 2;

/** Where a comet is `seconds` into its orbit. It obeys Kepler: slow far out, quick close in. */
export const orbitPoint = (def: CometDef, star: Vec3, seconds: number): Vec3 => {
  const near = sub(toVec(def.position), star);
  const closest = length(near);
  const size = (closest + def.furthest) / 2;
  const squash = (def.furthest - closest) / (def.furthest + closest);
  const mean = ((seconds / (def.minutes * 60) + def.startsAt) % 1) * TURN;
  let angle = mean + squash * Math.sin(mean);
  for (let i = 0; i < 6; i++) angle -= (angle - squash * Math.sin(angle) - mean) / (1 - squash * Math.cos(angle));
  const outward = scale(near, 1 / closest);
  const onward = toVec(def.towards);
  const sideways = normalize(sub(onward, scale(outward, dot(onward, outward))));
  return add(star, add(
    scale(outward, size * (Math.cos(angle) - squash)),
    scale(sideways, size * Math.sqrt(1 - squash * squash) * Math.sin(angle)),
  ));
};

const tailOf = (position: Vec3, velocity: Vec3, star: Vec3): Vec3 =>
  normalize(sub(normalize(sub(position, star)), scale(normalize(velocity), LAG)));

export const createComets = (def: SystemDef, places: Place[]): Comet[] => def.comets.map((source) => {
  const comet: Comet = { place: places.find((p) => p.id === source.id)!, def: source, previousPosition: vec(), tail: vec(), previousTail: vec(), sweep: vec() };
  const star = toVec(def.star.position);
  const [before, now] = [orbitPoint(source, star, -1 / 60), orbitPoint(source, star, 0)];
  comet.place.position = now;
  comet.previousPosition = before;
  comet.place.velocity = scale(sub(now, before), 60);
  comet.tail = comet.previousTail = tailOf(now, comet.place.velocity, star);
  return comet;
});

export const stepComets = (world: World, dt: number): void => {
  const star = toVec(world.def.star.position);
  for (const comet of world.comets) {
    const { place } = comet;
    comet.previousPosition = place.position;
    comet.previousTail = comet.tail;
    place.position = orbitPoint(comet.def, star, world.time);
    place.velocity = scale(sub(place.position, comet.previousPosition), 1 / dt);
    comet.tail = tailOf(place.position, place.velocity, star);
    comet.sweep = scale(sub(comet.tail, comet.previousTail), 1 / dt);
  }
};

/** How wide the tail is some way along it. */
export const tailWidth = (def: CometDef, along: number): number => def.radius * (NARROW + (WIDE - NARROW) * clamp(along / def.tail, 0, 1));

/** How thick the gas of a comet is at a point: 0 outside it, 1 in the middle. */
export const gasAt = ({ place, def, tail }: Comet, point: Vec3): number => {
  const offset = sub(point, place.position);
  const range = length(offset);
  if (range > def.tail + COMA) return 0;
  const head = (def.radius + COMA - range) / COMA;
  const along = dot(offset, tail);
  // It thins out over the last stretch.
  const stream = along <= 0 ? 0 : Math.min(1 - length(sub(offset, scale(tail, along))) / tailWidth(def, along), ((def.tail - along) / def.tail) * 3);
  return clamp(Math.max(head, stream), 0, 1);
};

/** Finds the comet whose gas the ship is in, and tells the pilot when that changes. */
export const updateRide = (world: World, events: WorldEvent[]): void => {
  let ride: Ride | null = null;
  // A ship in warp goes straight through without being touched.
  for (const comet of world.ship.drive === 'warp' ? [] : world.comets) {
    const gas = gasAt(comet, world.ship.position);
    const strength = clamp(gas / EDGE, 0, 1);
    if (strength === 0 || strength <= (ride?.strength ?? 0)) continue;
    const along = Math.max(0, dot(sub(world.ship.position, comet.place.position), comet.tail));
    ride = { comet, strength, velocity: add(comet.place.velocity, scale(comet.sweep, along)) };
  }
  const before = world.ride;
  world.ride = ride;
  if (ride?.comet !== before?.comet) {
    const place = (ride ?? before)!.comet.place;
    events.push({ type: 'comet', place, inside: ride !== null });
  }
};

/** The speed the ship has just from being carried, by the gas of a comet or down into a black hole. */
export const carriedBy = ({ ride, fall, ship }: World): Vec3 =>
  ride ? scale(ride.velocity, ride.strength) : fall && !ship.engineCut ? fall.velocity : vec();

/** Where to wait for a comet that is `seconds` away: in the tail, clear of the ice. */
export const tailSpot = (world: World, comet: Comet, seconds: number): Vec3 =>
  add(orbitPoint(comet.def, toVec(world.def.star.position), world.time + seconds), scale(comet.tail, comet.def.radius + 900));

/** Out in the tail there is mostly thin gas; the good stuff boils off close to the ice. */
export const tailRichness = (comet: Comet, point: Vec3): number =>
  clamp(1 - (distance(point, comet.place.position) - comet.def.radius) / comet.def.tail, 0, 1) * clamp(gasAt(comet, point) / EDGE, 0, 1);

export const TAIL_YIELDS: readonly GoodId[] = ['water', 'hydrogen', 'helium'];

/** Every point the ice passes through, for checking that its way is clear. */
export const orbitSamples = (def: CometDef, star: Vec3, count = 240): Vec3[] =>
  Array.from({ length: count }, (_, i) => orbitPoint({ ...def, startsAt: 0 }, star, (i / count) * def.minutes * 60));

/** Perpendicular enough to the line from the star for an orbit to have a direction. */
export const hasDirection = (def: CometDef, star: Vec3): boolean => {
  const near = sub(toVec(def.position), star);
  const onward = toVec(def.towards);
  return length(cross(near, onward)) > 0.05 * length(near) * length(onward);
};
