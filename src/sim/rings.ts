import { isAttacking, leadPoint, targets } from './combat';
import { type Armed, canSee, carryGuns, createGuns, fireAtPlayer, mendGuns, wasLeftAlone } from './guns';
import { RING } from './hulls';
import { type Vec3, add, distance, length, normalize, scale, sub, vec } from './math';
import type { SystemDef } from './system';
import type { Place, World, WorldEvent } from './world';

/**
 * A robot shaped like a ring, open for ships to fly through. Friendly ones shoot whoever is attacking the player.
 * Hostile ones shoot the player, until all their eyes are gone. Nothing in the hole can be seen from an eye.
 */
export interface Ring extends Armed {
  friendly: boolean;
  /** Seconds until a friendly ring can fire again. */
  cooldown: number;
  /** Seconds since a friendly ring last had someone to shoot at. */
  quietFor: number;
}

export const GUARD = { range: 2600, laserSpeed: 1600, laserDamage: 16, interval: 0.32 } as const;
/** After this long without a target, a friendly ring counts the next one as a new fight. */
const CALM_AFTER = 15;

const EYES = [0, 1, 2, 3, 4, 5].map((i) => {
  const angle = (i * Math.PI) / 3 + Math.PI / 6;
  const side = i % 2 ? 1 : -1;
  return { at: vec(Math.cos(angle) * RING.radius, Math.sin(angle) * RING.radius, side * RING.tube), up: vec(0, 0, side) };
});

export const createRings = (def: SystemDef, places: Place[]): Ring[] =>
  def.rings.map((source) => {
    const ring: Ring = {
      place: places.find((p) => p.id === source.id)!,
      friendly: source.mood === 'friendly',
      guns: createGuns(source, 'eye', EYES),
      firing: false,
      unseenFor: 0,
      cooldown: 0,
      quietFor: CALM_AFTER,
    };
    mendGuns(ring);
    return ring;
  });

const isWhole = (ring: Ring): boolean => ring.guns.every((g) => g.alive);

/** Settles the rings after the player has been in another system for `seconds`. */
export const mendAfterAbsence = (world: World, seconds: number): void => {
  for (const ring of world.rings) if (!isWhole(ring) && wasLeftAlone(world, ring, seconds)) mendGuns(ring);
};

export const stepRings = (world: World, dt: number, events: WorldEvent[]): void => {
  for (const ring of world.rings) {
    carryGuns(ring);
    if (ring.friendly) {
      guard(world, ring, dt, events);
      continue;
    }
    if (!isWhole(ring) && wasLeftAlone(world, ring, dt)) mendGuns(ring);
    if (fireAtPlayer(world, ring, dt, events)) events.push({ type: 'ring', place: ring.place, phase: 'firing' });
  }
};

/** Shoots the nearest attacker with whichever eye faces it best. */
const guard = (world: World, ring: Ring, dt: number, events: WorldEvent[]): void => {
  ring.cooldown = Math.max(0, ring.cooldown - dt);
  ring.quietFor += dt;
  if (world.relaunchIn > 0) return;
  const { place, guns } = ring;
  const range = (at: Vec3): number => distance(at, place.position);
  const target = targets(world)
    .filter((t) => t.alive && isAttacking(world, t) && range(t.position) < GUARD.range)
    .sort((a, b) => range(a.position) - range(b.position))[0];
  if (!target) return;
  if (ring.quietFor > CALM_AFTER) events.push({ type: 'ring', place, phase: 'defending' });
  ring.quietFor = 0;

  const facing = guns.flatMap((gun) => {
    const way = normalize(leadPoint(sub(target.position, gun.position), sub(target.velocity, gun.velocity), GUARD.laserSpeed));
    if (!canSee(ring, gun, way)) return [];
    gun.aim = way;
    return [{ gun, way, away: length(sub(target.position, gun.position)) }];
  }).sort((a, b) => a.away - b.away)[0];
  if (!facing || ring.cooldown > 0) return;
  ring.cooldown = GUARD.interval;
  const position = add(facing.gun.position, scale(facing.way, 14));
  world.bolts.push({
    from: 'ring',
    position,
    previousPosition: position,
    carry: place.velocity,
    own: scale(facing.way, GUARD.laserSpeed),
    life: (GUARD.range * 1.4) / GUARD.laserSpeed,
    damage: GUARD.laserDamage,
    homing: target,
  });
  events.push({ type: 'shot', weapon: 'laser', from: 'ring', position });
};
