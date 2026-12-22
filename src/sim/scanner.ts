import { distance } from './math';
import type { Place, World, WorldEvent } from './world';

/** Everything within this distance is revealed and highlighted. */
export const SCAN_RANGE = 25_000;
/** Hidden places this far out only show up as a hint about where to look. */
const FAINT_RANGE = 70_000;
export const SCAN_COOLDOWN = 6;

export const stepScanner = (world: World, wanted: boolean, dt: number, events: WorldEvent[]): void => {
  world.scanCooldown = Math.max(0, world.scanCooldown - dt);
  if (!wanted || world.scanCooldown > 0) return;
  world.scanCooldown = SCAN_COOLDOWN;

  const range = (p: Place): number => distance(p.position, world.ship.position) - p.radius;
  const nearby = world.places.filter((p) => range(p) < SCAN_RANGE).sort((a, b) => range(a) - range(b));
  const revealed = nearby.filter((p) => p.hidden && !p.detected && !p.charted);
  for (const p of revealed) p.detected = true;

  const faint = world.places.find((p) => p.hidden && !p.detected && !p.charted && range(p) < FAINT_RANGE);
  const landmarks = world.places.filter((p) => !p.hidden);
  const landmark = faint
    ? landmarks.reduce((best, p) =>
        distance(p.position, faint.position) < distance(best.position, faint.position) ? p : best)
    : null;
  events.push({ type: 'scan', nearby, revealed, faintNear: landmark });
};
