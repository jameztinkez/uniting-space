import { type Vec3, add, distance, dot, length, normalize, scale, sub } from './math';
import type { Place, World } from './world';

/** A round hole in a shell. Its sides run straight through, along `axis` from the centre outwards. */
export interface Door {
  axis: Vec3;
  radius: number;
}

/** What makes a place hollow. Its outer surface is the place's own radius. */
export interface Shell {
  /** Radius of the inner surface. */
  inner: number;
  doors: Door[];
}

export type HollowPlace = Place & { shell: Shell };
export const isHollow = (p: Place): p is HollowPlace => p.shell !== null;

/** How far in front of a door ships line up, on either side. */
const APPROACH = 1500;

/** Splits an offset from the centre into distance along a door's axis and distance away from it. */
export const alongDoor = (offset: Vec3, door: Door): { along: number; aside: Vec3; off: number } => {
  const along = dot(offset, door.axis);
  const aside = sub(offset, scale(door.axis, along));
  return { along, aside, off: length(aside) };
};

/** The door whose opening a point lies in line with, `offset` being relative to the centre. */
export const doorAt = ({ doors }: Shell, offset: Vec3): Door | null =>
  doors.find((door) => {
    const { along, off } = alongDoor(offset, door);
    return along > 0 && off < door.radius;
  }) ?? null;

export const isInside = (p: HollowPlace, point: Vec3): boolean =>
  distance(p.position, point) < (p.shell.inner + p.radius) / 2;

/** The hollow place a point is inside, if any. */
export const shellAround = (places: Place[], point: Vec3): HollowPlace | null =>
  places.find((p): p is HollowPlace => isHollow(p) && isInside(p, point)) ?? null;

/** True if the wall of a shell stands between two points. */
export const walledOff = (world: World, a: Vec3, b: Vec3): boolean =>
  shellAround(world.places, a) !== shellAround(world.places, b);

/** A point lined up with a door, just outside the shell or just inside it. */
export const doorstep = (p: HollowPlace, door: Door, outside: boolean): Vec3 =>
  add(p.position, scale(door.axis, outside ? p.radius + APPROACH : p.shell.inner - APPROACH));

/** The point outside the door nearest to `from`. */
export const nearestDoorstep = (p: HollowPlace, from: Vec3): Vec3 =>
  p.shell.doors.map((door) => doorstep(p, door, true)).reduce((a, b) => (distance(a, from) < distance(b, from) ? a : b));

/** Where to steer to get through a shell, or null if nothing stands in the way of flying straight there. */
export const wayThrough = (world: World, target: Place): { aim: Vec3; inDoorway: boolean; around: HollowPlace } | null => {
  const from = world.ship.position;
  for (const p of world.places) {
    if (!isHollow(p) || p === target) continue;
    const entering = target.enclosure === p.id;
    const offset = sub(from, p.position);
    const range = length(offset);
    const { inner, doors } = p.shell;
    // Keep to the middle of the doorway until well clear of the wall on the far side.
    if (entering ? range < inner - 600 : range > p.radius + 600) continue;
    const doorway = doors.find((door) => {
      const { along, off } = alongDoor(offset, door);
      return along > 0 && off < door.radius * 0.6;
    });
    if (doorway && range > inner - APPROACH * 1.6 && range < p.radius + APPROACH * 1.6) {
      const { along } = alongDoor(offset, doorway);
      return { aim: add(p.position, scale(doorway.axis, along + (entering ? -1000 : 1000))), inDoorway: true, around: p };
    }
    if (entering ? range < inner : range > p.radius) continue;
    const detour = (door: Door): number =>
      distance(from, doorstep(p, door, entering)) + distance(doorstep(p, door, !entering), target.position);
    const door = doors.reduce((a, b) => (detour(a) <= detour(b) ? a : b));
    return { aim: doorstep(p, door, entering), inDoorway: false, around: p };
  }
  return null;
};

/** Where a straight path from `from` first meets a ball around the origin, or null if it misses. From inside, where it leaves. */
export const meetsBall = (from: Vec3, direction: Vec3, radius: number): Vec3 | null => {
  const along = -dot(from, direction);
  const spare = radius ** 2 - (dot(from, from) - along * along);
  if (spare < 0) return null;
  const half = Math.sqrt(spare);
  const reach = length(from) > radius ? along - half : along + half;
  return reach < 0 ? null : add(from, scale(direction, reach));
};

export const doorOf = (towards: readonly [number, number, number], radius: number): Door => ({
  axis: normalize({ x: towards[0], y: towards[1], z: towards[2] }), radius,
});
