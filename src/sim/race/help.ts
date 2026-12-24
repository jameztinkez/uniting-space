import { clamp } from '../math';
import { RACER, type Racer, type Steering, speedOf } from './racer';
import type { Track } from './track';

/** How much the game helps to steer. A thumb on glass is slower and less exact than a key or a mouse. */
export const HELP = ['off', 'some', 'lots'] as const;
export type Help = (typeof HELP)[number];

/** The share of the steering that the game does, with the air brake off and on. */
const SHARE: Record<Help, { usual: number; braking: number }> = {
  off: { usual: 0, braking: 0 },
  some: { usual: 0.5, braking: 0.75 },
  lots: { usual: 0.8, braking: 0.95 },
};

/** How much of the pilot's own steering is left when the game does all it can. Whoever wants a wall can still have one. */
const OWN = 0.45;
/** The game leaves a racer alone until it is heading for this far out, as a share of the way to the wall. */
const ROOM = 0.6;
/** Off the ground it only straightens up a little, so that jumps stay the pilot's own. */
const IN_THE_AIR = 0.5;

/** The way somebody would steer to follow the bends and keep off the walls, from -1 to 1. It has no opinion on the quickest line. */
const guide = (racer: Racer, track: Track): number => {
  const speed = Math.max(40, speedOf(racer));
  const ahead = 26 + speed * 0.36;
  const now = track.at(racer.travelled + speed * 0.09);
  const edge = (track.at(racer.travelled + ahead).half - RACER.half) * ROOM;
  const target = clamp(racer.x, -edge, edge);
  const wanted = Math.atan2(target - racer.x, ahead);
  const most = RACER.turn * (0.6 + 0.4 * clamp(speed / RACER.top, 0, 1)) + racer.bite * RACER.brakeTurn;
  return clamp((now.bend * racer.along * (1 - RACER.help) + (wanted - racer.nose) * 4.2) / most, -1, 1);
};

/** Follows the bends for the pilot, eases them off the walls, and takes them round a corner while they hold the air brake. */
export const helped = (steering: Steering, racer: Racer, track: Track, help: Help): Steering => {
  if (help === 'off' || racer.lost > 0 || racer.spun > 0) return steering;
  const { usual, braking } = SHARE[help];
  const share = (steering.brake && !steering.boost ? braking : usual) * (racer.flying ? IN_THE_AIR : 1);
  return { ...steering, turn: clamp(steering.turn * (1 - share * (1 - OWN)) + guide(racer, track) * share, -1, 1) };
};
