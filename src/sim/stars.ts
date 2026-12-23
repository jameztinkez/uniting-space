import { type Vec3, add, clamp, distance, dot, length, scale, sub } from './math';
import type { Thread } from './stories';
import { type StarDef, type SystemDef, heatReach, toVec } from './system';
import type { Place, World, WorldEvent } from './world';

/** Seconds that a lamp stays on, then off, and how long it takes to change over. */
export const LAMP = { on: 80, off: 32, change: 0.7 };

/** Seconds from one beat of a living star to the next. */
export const BEAT = 2.6;

/** True for stars that beat. */
export const isBeating = ({ look }: Pick<StarDef, 'look'>): boolean => look === 'pulse' || look === 'heart';

/** How far through a heartbeat it is: two thumps close together, each from 0 to 1, then a rest. */
export const beatAt = (time: number): number => {
  const thump = (t: number): number => (t < 0 ? 0 : t < 0.07 ? t / 0.07 : Math.exp(-(t - 0.07) * 5.5));
  const at = time % BEAT;
  return Math.max(thump(at), 0.7 * thump(at - 0.36));
};

/** How brightly a star burns at this time, from 0 to 1. Its heat goes with its light. */
export const shineOf = (star: Pick<StarDef, 'look'>, time: number): number => {
  if (star.look === 'dead') return 0;
  if (isBeating(star)) return 0.78 + 0.22 * beatAt(time);
  if (star.look !== 'lamp') return 1;
  const at = time % (LAMP.on + LAMP.off);
  // It is on when pilots arrive for the first time.
  return at < LAMP.on ? clamp(time < LAMP.on ? 1 : at / LAMP.change, 0, 1) : clamp(1 - (at - LAMP.on) / LAMP.change, 0, 1);
};

/** What a machine has left of a star, and whether it is still at work. */
export interface Tap { left: number; runs: boolean }

/** How far the draining of a star has gone for this pilot, or null if nobody is draining it. */
export const tapOf = (system: Pick<SystemDef, 'id' | 'star' | 'stories'>, threads: Record<string, Thread>): Tap | null => {
  const { tap } = system.star;
  if (!tap) return null;
  const steps = system.stories.find((s) => s.id === tap.story)?.steps ?? [];
  const reached = steps.findIndex((s) => s.id === threads[`${system.id}/${tap.story}`]?.step);
  const before = steps.slice(0, reached + 1).reverse();
  for (const { id } of before) {
    const share = tap.shares.find((s) => s.step === id);
    if (share) return { left: share.left, runs: share.runs };
  }
  return { left: 1, runs: true };
};

/** Seconds for a star to grow or shrink by its whole width. */
const CHANGE = 45;
/** How wide the stream of fire is, from its middle, and how far off it can be felt. */
export const STREAM = { wide: 150, hot: 420 };

/** Sets the size of a star that is being drained, and everything that goes with it. */
export const sizeStar = (place: Place, radius: number, margin: number): void => {
  place.radius = radius;
  place.heatRadius = radius + heatReach(radius);
  place.gravityRadius = place.heatRadius + margin;
};

/** Lets the star grow or shrink towards the size it should be. */
export const stepTap = (world: World, dt: number, margin: number, events: WorldEvent[]): void => {
  const { tap, def } = world;
  if (!tap) return;
  const wanted = tapOf(def, world.pilot.stories)!;
  if (wanted.left !== world.tapTo) {
    events.push({ type: 'tap', growing: wanted.left > tap.left });
    world.tapTo = wanted.left;
  }
  tap.runs = wanted.runs;
  if (tap.left === wanted.left) return;
  tap.left += clamp(wanted.left - tap.left, -dt / CHANGE, dt / CHANGE);
  sizeStar(world.places.find((p) => p.id === def.star.id)!, def.star.radius * tap.left, margin);
};

/** How hot the stream makes a point: 1 inside it, and 0 well away from it. */
export const heatOfStream = (world: World, point: Vec3): number => {
  const { tap, def: { star } } = world;
  if (!tap?.runs || !star.tap) return 0;
  const from = toVec(star.position);
  const way = sub(world.places.find((p) => p.id === star.tap!.to)!.position, from);
  const along = clamp(dot(sub(point, from), way) / dot(way, way), 0, 1);
  // It ends in the mouth of the funnel.
  if (along > 1 - 170 / length(way)) return 0;
  return clamp((STREAM.hot - distance(point, add(from, scale(way, along)))) / (STREAM.hot - STREAM.wide), 0, 1);
};
