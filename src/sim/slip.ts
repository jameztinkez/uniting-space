import type { Carve } from './carved';
import { scale } from './math';
import type { World, WorldEvent } from './world';

/**
 * An explosion that somebody stopped. Every so often time gets away from them for a few seconds, and all the walls of
 * fire move: out one time, and back the next.
 */
export const SLIP = { every: 46, lasts: 4, warning: 4, swell: 0.045 };

/** How far through a slip it is, from 0 to 1, or null while everything stands still. */
export const slipAt = (time: number): number | null => {
  const into = (time % SLIP.every) - (SLIP.every - SLIP.lasts);
  return into > 0 ? into / SLIP.lasts : null;
};

/** How big the explosion is at this time. It is 1 across to begin with. */
export const swellAt = (time: number): number => {
  const share = slipAt(time) ?? 0;
  const eased = share * share * (3 - 2 * share);
  const outwards = Math.floor(time / SLIP.every) % 2 === 0;
  return 1 + SLIP.swell * (outwards ? eased : 1 - eased);
};

/**
 * The same shape, only a little bigger. The ways through stay as they are: the gaps move straight outwards, so the
 * middle of one is still the middle, and working them all out again would take too long to do in flight.
 */
export const swollen = (carve: Carve, by: number): Carve => {
  if (by === 1) return carve;
  const grow = (free: Carve['free']): Carve['free'] => ({ x, y, z }) => free({ x: x / by, y: y / by, z: z / by }) * by;
  return {
    ...carve,
    reach: carve.reach * by,
    free: grow(carve.free),
    freeAround: carve.freeAround && ((middle, within) => grow(carve.freeAround!(scale(middle, 1 / by), within / by))),
    heart: carve.heart && carve.heart * by,
  };
};

/** Lets time go, now and then, and stops it again. */
export const stepSlip = (world: World, dt: number, events: WorldEvent[]): void => {
  if (world.def.star.look !== 'burst' || world.ground) return;
  const star = world.places.find((p) => p.id === world.def.star.id)!;
  const passed = (at: number): boolean => (world.time - dt) % SLIP.every < at && world.time % SLIP.every >= at;
  if (passed(SLIP.every - SLIP.lasts - SLIP.warning)) events.push({ type: 'slip', phase: 'soon' });
  if (passed(SLIP.every - SLIP.lasts)) events.push({ type: 'slip', phase: 'now' });
  const by = swellAt(world.time);
  if (by === world.swell) return;
  world.swell = by;
  star.carve = swollen(world.still!, by);
};
