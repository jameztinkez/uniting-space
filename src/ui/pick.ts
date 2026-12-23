import { type Target, enemies } from '../sim/combat';
import { type Vec3, angleBetween, length, normalize, sub } from '../sim/math';
import { type Place, type World, knownPlaces } from '../sim/world';

/** How far a finger may miss by, as an angle. Fingers are fat, and ships are small. */
const MISS = 0.075;

/** What the pilot tapped, given the way it lies from the ship: an enemy if there is one there, or else a place. */
export const pickAt = (world: World, way: Vec3): { enemy: Target } | { place: Place } | null => {
  const from = world.ship.position;
  const missBy = (at: Vec3): number => angleBetween(normalize(way), normalize(sub(at, from)));
  const enemy = enemies(world).filter((t) => t.alive && missBy(t.position) < MISS).sort((a, b) => missBy(a.position) - missBy(b.position))[0];
  if (enemy) return { enemy };
  const spots = knownPlaces(world).flatMap((place) => {
    const range = length(sub(place.position, from));
    // Something all around the ship is not something to point at.
    if (range <= place.radius) return [];
    const size = Math.max(MISS, Math.asin(place.radius / range));
    return missBy(place.position) < size ? [{ place, size, miss: missBy(place.position) }] : [];
  });
  // A small thing in front of a big one is the harder to hit, so it was meant.
  const [best] = spots.sort((a, b) => a.size - b.size || a.miss - b.miss);
  return best ? { place: best.place } : null;
};
