import { type Vec3, distance } from './math';
import type { Place, World } from './world';

/** Every wormhole sits in a bubble that no weapon works in, or through. Ships come out of a wormhole inside it. */
export const BUBBLE_RADIUS = 1000;

/** The wormhole whose bubble covers this point, if any. */
export const bubbleAt = (world: World, point: Vec3): Place | null =>
  world.places.find((p) => p.kind === 'wormhole' && distance(p.position, point) < BUBBLE_RADIUS) ?? null;
