import { GATE } from './hulls';
import { distance, lookRotation } from './math';
import type { Pilot } from './pilot';
import { type SystemDef, type WormholeDef, arrivalPoint } from './system';
import type { Place, World, WorldEvent } from './world';

/** How close a pilot has to bring the key, and how close one without it is told so. */
const NOTICE_RANGE = 2200;
const OPENING_TIME = 6;

/** How a pilot's record shows that a gate has been opened. */
export const openedMark = (system: string, gate: string): string => `${system}/${gate}/open`;

export const isSealed = (p: Place): boolean => p.seal !== null && p.seal.open < 1;

/** What turns a wormhole into an ancient gate: the stone round it, and the seal if this pilot has yet to open it. */
export const stonework = (def: SystemDef, wormhole: WormholeDef, pilot: Pilot): Partial<Place> => {
  const { gate } = wormhole;
  if (!gate) return {};
  const open = !gate.key || pilot.taken.includes(openedMark(def.id, wormhole.id));
  return {
    hull: GATE,
    // Ships come out along its axis.
    orientation: lookRotation(arrivalPoint(def, wormhole).heading),
    seal: gate.key ? { key: gate.key, hint: gate.hint ?? null, open: open ? 1 : 0 } : null,
  };
};

export const stepGates = (world: World, dt: number, events: WorldEvent[]): void => {
  const { pilot, ship } = world;
  for (const place of world.places) {
    if (!place.seal || !isSealed(place)) continue;
    const near = world.relaunchIn <= 0 && distance(place.position, ship.position) < NOTICE_RANGE;
    if (place.seal.open > 0) {
      // Once started it goes on, even if the pilot backs away.
      place.seal.open = Math.min(1, place.seal.open + dt / OPENING_TIME);
      if (place.seal.open < 1) continue;
      pilot.taken.push(openedMark(world.def.id, place.id));
      events.push({ type: 'gate', place, phase: 'open' });
    } else if (near && pilot.keys.some((k) => k.id === place.seal!.key)) {
      place.seal.open = dt / OPENING_TIME;
      events.push({ type: 'gate', place, phase: 'opening' });
    } else if (near && world.refusedBy !== place) {
      world.refusedBy = place;
      events.push({ type: 'gate', place, phase: 'sealed' });
    } else if (!near && world.refusedBy === place) {
      world.refusedBy = null;
    }
  }
};
