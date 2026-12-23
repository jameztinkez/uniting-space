import { type Vec3, add, distance, dot, length, normalize, scale, sub, vec } from './math';
import { broken, burst, cube } from './shapes';
import type { PlanetDef, StarDef, SystemDef, WarrenDef } from './system';
import type { Place, World } from './world';

/**
 * Big solid things that are not simply round: balls with tunnels through them, worlds in pieces, and cubes. All that
 * anything needs to know about one is how far a point is from the nearest solid part.
 */
export interface Carve {
  /** Metres to the nearest surface, with `offset` measured from the middle. Below zero, the point is in the solid. */
  free: (offset: Vec3) => number;
  /** The same, but only good within this distance of a point. It leaves out all that is too far off to matter there, so it is quicker. */
  freeAround?: (middle: Vec3, within: number) => (offset: Vec3) => number;
  /** Nothing outside this distance from the middle is solid. */
  reach: number;
  /** Touching it does damage. */
  burns: boolean;
  /** Ways through, for anything that has them. */
  tunnels: Tunnel[];
  /** How big a ball there is in the very middle, with room to fly round it. */
  heart?: number;
  /** Which parts of it burn, where that is not all of it. */
  hot?: (offset: Vec3) => boolean;
  /** The ways through are only the widest parts of gaps that run all through it. */
  open?: boolean;
  /** For planets: which way round the globe a point on the surface is, or null where the rock underneath shows. */
  skin?: (offset: Vec3) => Vec3 | null;
}

export interface Tunnel {
  /** Points along the middle of it. Tunnels that share a point join there. */
  path: Vec3[];
  /** From the middle to the wall. */
  bore: number;
}

export type CarvedPlace = Place & { carve: Carve };
export const isCarved = (p: Place): p is CarvedPlace => p.carve !== null;

/** How far a point is from a line between two others, and how far along the line that is, from 0 to 1. */
const nearestOn = (p: Vec3, a: Vec3, b: Vec3): { off: number; share: number } => {
  const [lx, ly, lz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const [ox, oy, oz] = [p.x - a.x, p.y - a.y, p.z - a.z];
  const share = Math.min(1, Math.max(0, (ox * lx + oy * ly + oz * lz) / Math.max(1, lx * lx + ly * ly + lz * lz)));
  return { off: Math.sqrt((ox - lx * share) ** 2 + (oy - ly * share) ** 2 + (oz - lz * share) ** 2), share };
};

/** A ball with tunnels through it. `heart` is the size of a smaller ball in the middle, for tunnels that lead to it. */
export const tunnelled = (radius: number, tunnels: Tunnel[], burns = false, heart = 0): Carve => {
  const legs = tunnels.flatMap(({ path, bore }) => path.slice(1).map((b, i) => ({ a: path[i]!, b, bore, way: sub(b, path[i]!), long: Math.max(1, distance(path[i]!, b) ** 2) })));
  type Leg = (typeof legs)[number];
  // Asked many times for every ship and every point of the drawing, so nothing in here makes anything new.
  const depthIn = ({ a, way, long, bore }: Leg, o: Vec3): number => {
    const [ox, oy, oz] = [o.x - a.x, o.y - a.y, o.z - a.z];
    let share = (ox * way.x + oy * way.y + oz * way.z) / long;
    share = share < 0 ? 0 : share > 1 ? 1 : share;
    const [x, y, z] = [ox - way.x * share, oy - way.y * share, oz - way.z * share];
    return bore - Math.sqrt(x * x + y * y + z * z);
  };
  const among = (some: Leg[]) => (o: Vec3): number => {
    let most = length(o) - radius;
    for (let i = 0; i < some.length; i++) {
      const depth = depthIn(some[i]!, o);
      if (depth > most) most = depth;
    }
    return heart > 0 ? Math.min(most, length(o) - heart) : most;
  };
  const free = among(legs);
  return {
    reach: radius, burns, tunnels, free, heart,
    freeAround: (middle, within) => {
      const least = free(middle) - within * 2;
      return among(legs.filter((leg) => depthIn(leg, middle) >= least));
    },
  };
};

type Diggable = StarDef | PlanetDef | WarrenDef;
const carved = new WeakMap<object, Carve>();
/** The shape of something in a system file, or null if it is simply round. */
export const carveOf = (def: Diggable): Carve | null => {
  const known = carved.get(def);
  if (known) return known;
  const made = shapeOf(def);
  if (made) carved.set(def, made);
  return made;
};

const dug = (tunnels: WarrenDef['tunnels']): Tunnel[] => tunnels.map(({ path, bore }) => ({ bore, path: path.map((p) => vec(...p)) }));

const shapeOf = (def: Diggable): Carve | null => {
  if ('made' in def) return tunnelled(def.radius, dug(def.tunnels), def.made === 'plasma');
  if ('shape' in def) return def.shape === 'cube' ? cube(def.radius) : def.shape === 'broken' ? broken(def.radius, def.heart, def.seed) : null;
  if (def.look === 'burst') return burst(def.radius, def.heart);
  if (def.look === 'dead') return tunnelled(def.radius, dug(def.tunnels), false, def.heart);
  return null;
};

/** Everything in a system that is not simply round. */
export const carvingsIn = (def: Pick<SystemDef, 'star' | 'planets' | 'warrens'> & { ground?: unknown }): { def: Diggable; carve: Carve }[] =>
  [...(def.ground ? [] : [def.star]), ...def.planets, ...def.warrens].flatMap((thing) => {
    const carve = carveOf(thing);
    return carve ? [{ def: thing, carve }] : [];
  });

/** The slope of the empty space: straight away from the nearest wall. */
export const awayFromWall = ({ free }: Carve, o: Vec3): Vec3 => {
  const e = 4;
  const way = vec(
    free(vec(o.x + e, o.y, o.z)) - free(vec(o.x - e, o.y, o.z)),
    free(vec(o.x, o.y + e, o.z)) - free(vec(o.x, o.y - e, o.z)),
    free(vec(o.x, o.y, o.z + e)) - free(vec(o.x, o.y, o.z - e)),
  );
  return length(way) < 1e-6 ? normalize(o) : normalize(way);
};

/** How far something `room` wide can go along `way` before it hits a wall, up to `reach`. Null if nothing is in the way. */
export const wallAhead = ({ free }: Carve, from: Vec3, way: Vec3, reach: number, room: number): number | null => {
  let along = 0;
  for (let i = 0; i < 80 && along < reach; i++) {
    const gap = free(add(from, scale(way, along))) - room;
    if (gap < 1) return along;
    along += Math.max(gap, 5);
  }
  return along < reach ? along : null;
};

/** True if something `room` wide could fly straight from one point to the other. */
export const isOpenBetween = (p: CarvedPlace, a: Vec3, b: Vec3, room: number): boolean => {
  const leg = sub(b, a);
  const long = length(leg);
  const { off } = nearestOn(p.position, a, b);
  return off > p.carve.reach + room || long < 1 || wallAhead(p.carve, sub(a, p.position), scale(leg, 1 / long), long, room) === null;
};

/** True if there is a wall of rock or plasma between two points. */
export const isWalled = (world: World, a: Vec3, b: Vec3): boolean =>
  world.places.some((p) => isCarved(p) && !isOpenBetween(p, a, b, 0));

/** The place whose tunnels a point is in. */
export const tunnelsAround = (places: Place[], point: Vec3): CarvedPlace | null =>
  places.find((p): p is CarvedPlace => isCarved(p) && p.carve.tunnels.length > 0 && distance(p.position, point) < p.carve.reach) ?? null;

// Finding the way -------------------------------------------------------------------------------

interface Crossing { index: number; at: Vec3; ways: { to: Crossing; bore: number }[] }
/** `far` is how long the shortest way is from each crossing to each other one, and `via` is where to go first. */
interface Network { legs: { a: Crossing; b: Crossing; bore: number }[]; mouths: Crossing[]; far: number[][]; via: (Crossing | null)[][] }

const networks = new WeakMap<Tunnel[], Network>();
/** Joins the tunnels up wherever they share a point. Those that end at the surface are the ways in. */
const networkOf = (carve: Carve): Network => {
  const known = networks.get(carve.tunnels);
  if (known) return known;
  const crossings: Crossing[] = [];
  const crossingAt = (at: Vec3): Crossing => {
    let found = crossings.find((c) => distance(c.at, at) < 1);
    if (!found) crossings.push((found = { index: crossings.length, at, ways: [] }));
    return found;
  };
  const legs = carve.tunnels.flatMap(({ path, bore }) => path.slice(1).map((p, i) => ({ a: crossingAt(path[i]!), b: crossingAt(p), bore })));
  for (const { a, b, bore } of legs) {
    a.ways.push({ to: b, bore });
    b.ways.push({ to: a, bore });
  }
  // Worked out once for every pair, because the autopilot asks sixty times a second.
  const far = crossings.map((a) => crossings.map((b) => (a === b ? 0 : Infinity)));
  const via: (Crossing | null)[][] = crossings.map(() => crossings.map(() => null));
  for (const a of crossings) for (const { to } of a.ways) {
    far[a.index]![to.index] = distance(a.at, to.at);
    via[a.index]![to.index] = to;
  }
  for (const { index: k } of crossings) for (const { index: i } of crossings) for (const { index: j } of crossings) {
    const long = far[i]![k]! + far[k]![j]!;
    if (long >= far[i]![j]!) continue;
    far[i]![j] = long;
    via[i]![j] = via[i]![k]!;
  }
  const made = { legs, far, via, mouths: crossings.filter((c) => length(c.at) > carve.reach - 1) };
  networks.set(carve.tunnels, made);
  return made;
};

/** True if a point in the tunnels can be reached from outside. */
export const isReachable = (carve: Carve, o: Vec3): boolean => {
  const network = networkOf(carve);
  return network.mouths.some((m) => pathBetween(network, m.at, o) !== null);
};

/** The points at the surface where the tunnels begin. */
export const mouthsOf = (carve: Carve): Vec3[] => networkOf(carve).mouths.map((m) => m.at);

/** The shortest way between two points in the middle of the tunnels, or null if none leads there. */
const pathBetween = ({ legs, far, via }: Network, from: Vec3, to: Vec3): Vec3[] | null => {
  const nearest = (p: Vec3): { leg: Network['legs'][number]; at: Vec3 } => {
    let best = { leg: legs[0]!, at: legs[0]!.a.at, depth: -Infinity };
    for (const leg of legs) {
      const { off, share } = nearestOn(p, leg.a.at, leg.b.at);
      if (leg.bore - off > best.depth) best = { leg, depth: leg.bore - off, at: add(leg.a.at, scale(sub(leg.b.at, leg.a.at), share)) };
    }
    return best;
  };
  const [start, end] = [nearest(from), nearest(to)];
  if (start.leg === end.leg) return [start.at, end.at];
  let [best, out, back]: [number, Crossing | null, Crossing | null] = [Infinity, null, null];
  for (const a of [start.leg.a, start.leg.b]) for (const b of [end.leg.a, end.leg.b]) {
    const long = distance(start.at, a.at) + far[a.index]![b.index]! + distance(b.at, end.at);
    if (long < best) [best, out, back] = [long, a, b];
  }
  if (!out || !back) return null;
  const path = [start.at];
  for (let c = out; ; c = via[c.index]![back.index]!) {
    path.push(c.at);
    if (c === back) break;
  }
  path.push(end.at);
  return path;
};

/** The point this far along a path. */
const pointAlong = (path: Vec3[], far: number): Vec3 => {
  let left = far;
  for (let i = 1; i < path.length; i++) {
    const long = distance(path[i - 1]!, path[i]!);
    if (left <= long && long > 0) return add(path[i - 1]!, scale(sub(path[i]!, path[i - 1]!), left / long));
    left -= long;
  }
  return path.at(-1)!;
};

/** How far along a path the closest point to somewhere is. */
const progressOn = (path: Vec3[], from: Vec3): number => {
  let [best, far, done] = [Infinity, 0, 0];
  for (let i = 1; i < path.length; i++) {
    const long = distance(path[i - 1]!, path[i]!);
    const { off, share } = nearestOn(from, path[i - 1]!, path[i]!);
    if (off < best) [best, far] = [off, done + long * share];
    done += long;
  }
  return far;
};

const lengthOf = (path: Vec3[]): number => path.slice(1).reduce((sum, p, i) => sum + distance(path[i]!, p), 0);

/** How many metres longer a way counts as when something is parked in it. */
const BLOCKED = 200_000;
/** How far out from a mouth ships line up. */
const PORCH = 1600;
/** Room to leave on each side when deciding whether to fly straight there. */
const ROOM = 70;

/** Where to steer to get through tunnels, or null if none are in the way. `inside` means walls are close. */
export const wayThroughTunnels = (world: World, { id, position: target }: Pick<Place, 'id' | 'position'>): { aim: Vec3; inside: boolean } | null => {
  const from = world.ship.position;
  // Out of the tunnels it is in first, and only then into any others.
  for (const p of [tunnelsAround(world.places, from), ...world.places]) {
    // Somebody who wants to see the thing itself is happy outside it.
    if (!p || !isCarved(p) || p.id === id || p.carve.tunnels.length === 0) continue;
    const { carve, position } = p;
    const [here, there] = [sub(from, position), sub(target, position)];
    const network = networkOf(carve);
    // Skimming over the outside is not being in a tunnel, however close it is.
    // The gaps in a broken world are wider than the ways through them, though.
    const amIn = ((carve.skin !== undefined || carve.open) && length(here) < carve.reach * 0.97) || length(here) < carve.reach + 200 && network.legs.some(({ a, b, bore }) => nearestOn(here, a.at, b.at).off < bore);
    const isIn = length(there) < carve.reach;
    if (!amIn && !isIn) continue;
    if (network.mouths.length === 0) continue;
    const straight = isOpenBetween(p, from, target, ROOM);
    if (straight && amIn === isIn) continue;
    const out = (m: Crossing, far: number): Vec3 => add(m.at, scale(normalize(m.at), far));
    // Something parked in a gap leaves no room to get by, so any other way is better.
    const parked = world.places.filter((x) => x.id !== id && (x.kind === 'derelict' || x.kind === 'station') && distance(x.position, position) < carve.reach + PORCH)
      .map((x) => ({ at: sub(x.position, position), berth: x.radius + ROOM }));
    const detour = (way: Vec3[]): number => BLOCKED * parked.filter(({ at, berth }) => way.some((b, i) => i > 0 && nearestOn(at, way[i - 1]!, b).off < berth && distance(here, at) > berth)).length;
    if (!amIn) {
      // Line up with whichever way in makes the shortest trip, then go straight down the middle of it.
      const trip = (m: Crossing): number => {
        const way = [out(m, PORCH), ...(pathBetween(network, m.at, there) ?? [vec(), vec(1e9)])];
        return distance(here, way[0]!) + lengthOf(way) + detour(way);
      };
      const lined = network.mouths.find((m) => {
        const axis = normalize(m.at);
        const along = dot(here, axis);
        return along > 0 && length(here) < carve.reach + PORCH * 1.6 && length(sub(here, scale(axis, along))) < m.ways[0]!.bore * 0.55;
      });
      const inwards = lined && pathBetween(network, lined.at, there);
      if (inwards) return { aim: add(position, pointAlong(inwards, 350)), inside: true };
      return { aim: add(position, out(network.mouths.reduce((a, b) => (trip(a) <= trip(b) ? a : b)), PORCH)), inside: false };
    }
    let path: Vec3[] | null = null;
    if (isIn) path = pathBetween(network, here, there);
    else {
      let best = Infinity;
      for (const m of network.mouths) {
        const way = pathBetween(network, here, m.at);
        const long = way ? lengthOf(way) + distance(out(m, PORCH), there) + detour([...way, out(m, PORCH)]) : Infinity;
        if (long < best) [best, path] = [long, [...way!, out(m, PORCH)]];
      }
    }
    if (!path) continue;
    // As far ahead along the middle as can be reached without touching a wall.
    const done = progressOn(path, here);
    let aim = pointAlong(path, done + 60);
    for (const far of [140, 260, 420, 650, 950]) {
      const next = pointAlong(path, done + far);
      if (!isOpenBetween(p, from, add(position, next), ROOM)) break;
      aim = next;
    }
    return { aim: add(position, roundHeart(carve.heart ?? 0, here, aim)), inside: true };
  }
  return null;
};

/** Bends the way past the ball in the middle, if it would go through it. */
const roundHeart = (heart: number, from: Vec3, to: Vec3): Vec3 => {
  const { off, share } = nearestOn(vec(), from, to);
  const berth = heart + ROOM + 90;
  if (heart === 0 || off > berth - 30) return to;
  const closest = add(from, scale(sub(to, from), share));
  // Dead ahead, any side will do.
  const side = off > 1 ? scale(closest, 1 / off) : perpendicular(sub(to, from));
  const past = scale(side, berth + 60);
  // Right up against it, first get some distance.
  return length(from) < berth ? add(from, scale(add(normalize(from), scale(normalize(sub(past, from)), 0.6)), 300)) : past;
};

const perpendicular = (way: Vec3): Vec3 => normalize(Math.abs(way.y) > Math.abs(way.x) ? vec(0, -way.z, way.y) : vec(-way.z, 0, way.x));
