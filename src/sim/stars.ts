import { clamp } from './math';
import type { StarDef } from './system';

/** Seconds that a lamp stays on, then off, and how long it takes to change over. */
export const LAMP = { on: 80, off: 32, change: 0.7 };

/** How brightly a star burns at this time, from 0 to 1. Its heat goes with its light. */
export const shineOf = (star: Pick<StarDef, 'look'>, time: number): number => {
  if (star.look === 'dead') return 0;
  if (star.look !== 'lamp') return 1;
  const at = time % (LAMP.on + LAMP.off);
  // It is on when pilots arrive for the first time.
  return at < LAMP.on ? clamp(time < LAMP.on ? 1 : at / LAMP.change, 0, 1) : clamp(1 - (at - LAMP.on) / LAMP.change, 0, 1);
};
