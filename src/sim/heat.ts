import { absorb, destroyPlayer, destroyRaider } from './combat';
import { type Vec3, clamp, distance } from './math';
import type { World, WorldEvent } from './world';

/** Damage each second at the surface of a star. It falls away with the square of the height above it. */
const SURFACE_DAMAGE = 45;

/** How hot it is somewhere: 0 where the heat starts to hurt, 1 at the surface of a star. */
export const heatAt = (world: World, point: Vec3): number => {
  let hottest = 0;
  for (const p of world.places) {
    if (p.heatRadius === 0) continue;
    const height = distance(p.position, point) - p.radius;
    hottest = Math.max(hottest, clamp(1 - height / (p.heatRadius - p.radius), 0, 1));
  }
  return hottest;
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
