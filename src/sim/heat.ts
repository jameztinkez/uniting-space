import { absorb, destroyPlayer, destroyRaider } from './combat';
import { type Vec3, clamp, distance, sub } from './math';
import { isCarved } from './carved';
import { heatOfStream } from './stars';
import type { World, WorldEvent } from './world';

/** Damage each second at the surface of a star. It falls away with the square of the height above it. */
const SURFACE_DAMAGE = 45;

/** How hot it is somewhere: 0 where the heat starts to hurt, 1 at the surface of a star. */
export const heatAt = (world: World, point: Vec3): number => {
  let hottest = 0;
  for (const p of world.places) {
    if (p.kind !== 'star' || p.heatRadius === 0) continue;
    const height = distance(p.position, point) - p.radius;
    const shine = p.id === world.def.star.id ? world.shine : 1;
    hottest = Math.max(hottest, clamp(1 - height / (p.heatRadius - p.radius), 0, 1) * shine);
  }
  return Math.max(hottest, heatOfStream(world, point));
};

/** Burns every ship too close to a star. No shield bought at a station keeps heat out. */
export const stepHeat = (world: World, dt: number, events: WorldEvent[]): void => {
  const damageAt = (heat: number): number => SURFACE_DAMAGE * heat * heat * dt;
  const before = world.heat;
  world.heat = world.relaunchIn > 0 ? 0 : heatAt(world, world.ship.position);
  if (world.heat > 0) {
    if (before === 0) events.push({ type: 'heat' });
    absorb(world.defences, damageAt(world.heat));
    if (world.defences.hull <= 0) destroyPlayer(world, events);
  }
  for (const raider of world.raiders) {
    if (!raider.alive) continue;
    const heat = heatAt(world, raider.position);
    if (heat === 0) continue;
    absorb(raider.defences, damageAt(heat));
    if (raider.defences.hull <= 0) destroyRaider(world, raider, events);
  }
};

/** Damage for touching something that burns, and how long before it can hurt again. */
const SCORCH = 16;
const SCORCH_EVERY = 0.35;

/** Walls of plasma throw a ship back and burn it. Raiders have flown here for years, and know better than to touch them. */
export const stepScorch = (world: World, dt: number, events: WorldEvent[]): void => {
  world.scorchedFor = Math.max(0, world.scorchedFor - dt);
  if (world.scorchedFor > 0 || world.relaunchIn > 0) return;
  const { position } = world.ship;
  const wall = world.places.find((p) => {
    if (!isCarved(p) || (!p.carve.burns && !p.carve.hot) || distance(p.position, position) > p.carve.reach + 40) return false;
    const offset = sub(position, p.position);
    return p.carve.free(offset) < 32 && (p.carve.burns || p.carve.hot!(offset));
  });
  if (!wall) return;
  world.scorchedFor = SCORCH_EVERY;
  absorb(world.defences, SCORCH);
  events.push({ type: 'scorched', place: wall });
  if (world.defences.hull <= 0) destroyPlayer(world, events);
};
