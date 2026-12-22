import { roomOf } from './hulls';
import { type Vec3, add, clamp, distance, dot, length, normalize, scale, sub } from './math';
import type { World, WorldEvent } from './world';

/** Weather from the star. It strips the shields off every ship that is not hiding from it. */
export interface Storm {
  phase: 'calm' | 'coming' | 'blowing';
  /** Seconds until the next phase. */
  left: number;
  sheltered: boolean;
}

/** Notice given before one arrives: enough to warp to the far side of something. */
export const STORM_NOTICE = 60;
/** The first in a system waits this long, whatever its file says, so nobody arrives in one. */
const FIRST_WAIT = 240;
/** Shield lost each second in the open. */
const STRIP_RATE = 45;

export const createStorm = ({ def, random }: Pick<World, 'def' | 'random'>): Storm | null =>
  def.storms ? { phase: 'calm', left: FIRST_WAIT + random() * def.storms.minutes * 60 * 0.5, sheltered: false } : null;

/** True if something big stands between a point and the star, or all round it. */
export const isSheltered = (world: World, point: Vec3): boolean => {
  const star = world.places[0]!;
  const toStar = sub(star.position, point);
  const range = length(toStar);
  const way = scale(toStar, 1 / range);
  return world.places.some((p) => {
    if (p.kind === 'derelict' || p.kind === 'freighter' || p.kind === 'ruin') return roomOf(p, point) >= 0;
    // Stations keep a field up for whoever is close.
    if (p.kind === 'station') return distance(p.position, point) < p.gravityRadius;
    if (p.kind !== 'planet' && p.kind !== 'sphere' && p.kind !== 'comet' && p.kind !== 'fortress') return false;
    const offset = sub(p.position, point);
    if (p.shell && length(offset) < p.radius) return true;
    const along = dot(offset, way);
    return along > 0 && along < range && Math.sqrt(Math.max(0, dot(offset, offset) - along * along)) < p.radius;
  });
};

/** The nearest spot in the shadow of something charted or in plain view, just outside its gravity's worst. */
export const nearestShelter = (world: World): { name: string; charted: boolean; id: string; point: Vec3 } | null => {
  const star = world.places[0]!;
  let best: { name: string; charted: boolean; id: string; point: Vec3 } | null = null;
  let nearest = Infinity;
  for (const p of world.places) {
    if (p.kind !== 'planet' && p.kind !== 'station') continue;
    if (p.enclosure !== null && p.enclosure !== world.sphere?.id) continue;
    const away = normalize(sub(p.position, star.position));
    const point = p.kind === 'planet' ? add(p.position, scale(away, p.radius * 1.25)) : p.position;
    const range = distance(point, world.ship.position);
    if (range >= nearest) continue;
    nearest = range;
    best = { name: p.name, charted: p.charted, id: p.id, point };
  }
  return best;
};

/** How hard it blows, from 0 to 1. It builds up and dies away over a few seconds. */
export const gale = ({ storm, def }: World): number => {
  if (storm?.phase !== 'blowing') return 0;
  return clamp(Math.min(storm.left, def.storms!.seconds - storm.left) / 4, 0, 1);
};

export const stepStorm = (world: World, dt: number, events: WorldEvent[]): void => {
  const { storm, def } = world;
  if (!storm || !def.storms) return;
  storm.left -= dt;
  if (storm.left <= 0) {
    if (storm.phase === 'calm') {
      storm.phase = 'coming';
      storm.left = STORM_NOTICE;
    } else if (storm.phase === 'coming') {
      storm.phase = 'blowing';
      storm.left = def.storms.seconds;
    } else {
      storm.phase = 'calm';
      storm.left = def.storms.minutes * 60 * (0.75 + world.random() * 0.5);
    }
    events.push({ type: 'storm', phase: storm.phase });
  }
  storm.sheltered = storm.phase !== 'calm' && isSheltered(world, world.ship.position);
  if (storm.phase !== 'blowing') return;
  const loss = STRIP_RATE * gale(world) * dt;
  const strip = (defences: { shield: number; sinceHit: number }): void => {
    defences.shield = Math.max(0, defences.shield - loss);
    // Nor will it come back until the storm has passed.
    defences.sinceHit = 0;
  };
  if (!storm.sheltered && world.relaunchIn <= 0) strip(world.defences);
  for (const raider of world.raiders) if (raider.alive && !isSheltered(world, raider.position)) strip(raider.defences);
};
