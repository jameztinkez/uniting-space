import { distance } from './math';
import { shatter } from './raiders';
import type { Place, World, WorldEvent } from './world';

/** Everything within this distance is revealed and highlighted. */
export const SCAN_RANGE = 40_000;
/** Hidden places this far out only show up as a hint about where to look. */
const FAINT_RANGE = 130_000;
export const SCAN_COOLDOWN = 6;

export const stepScanner = (world: World, wanted: boolean, dt: number, events: WorldEvent[]): void => {
  world.scanCooldown = Math.max(0, world.scanCooldown - dt);
  if (!wanted || world.scanCooldown > 0) return;
  world.scanCooldown = SCAN_COOLDOWN;

  const range = (p: Place): number => distance(p.position, world.ship.position) - p.radius;
  // Nothing gets through the wall of a sphere, either way, except the sphere's own outline.
  const walled = (p: Place): boolean => !p.shell && p.enclosure !== (world.sphere?.id ?? null);
  const seen = world.places.filter((p) => range(p) < SCAN_RANGE && !walled(p)).sort((a, b) => range(a) - range(b));
  const nearby = seen.filter((p) => !p.image);
  // Plasma smothers the scanner, so what a cloud hides only shows from inside it.
  const revealed = nearby.filter((p) => p.hidden && !p.detected && !p.charted && (!p.cloud || p.cloud === world.cloud?.id));
  for (const p of revealed) p.detected = true;
  for (const p of nearby) if (p.debris) p.detected = true;

  const faint = world.places
    .filter((p) => p.hidden && !p.detected && !p.charted && range(p) < FAINT_RANGE)
    .sort((a, b) => range(a) - range(b))[0];
  const landmarks = world.places.filter((p) => !p.hidden && !p.enclosure);
  const landmark = faint
    ? landmarks.find((p) => p.id === (faint.enclosure ?? faint.cloud)) ?? landmarks.reduce((best, p) =>
        distance(p.position, faint.position) < distance(best.position, faint.position) ? p : best)
    : null;
  events.push({ type: 'scan', nearby, revealed, faintNear: landmark });

  // The scanner is not fooled by light.
  const places = seen.filter((p) => p.image && !p.charted);
  for (const p of places) p.charted = true;
  const ships = world.raiders.filter((r) => r.image && r.alive && distance(r.position, world.ship.position) < SCAN_RANGE);
  for (const r of ships) shatter(r, events);
  if (places.length + ships.length > 0) events.push({ type: 'image', places, ships: ships.length });
};
