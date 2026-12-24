import { readSaved, save, savedNumber } from '../storage';

export interface MouseSettings {
  /** How strongly the ship turns for a given mouse movement. 1 is standard. */
  sensitivity: number;
  /** How far the mouse can stray from the centre before the ship turns, as a share of a full turn. */
  deadZone: number;
  /** Push the mouse forward to dive, like an aircraft stick. */
  invertY: boolean;
}

export const MOUSE_DEFAULTS: MouseSettings = { sensitivity: 1, deadZone: 0.07, invertY: false };
export const SENSITIVITY = { min: 0.3, max: 3 };
export const DEAD_ZONE = { min: 0, max: 0.3 };

const STORAGE_KEY = 'uniting-space-mouse';
/** At standard sensitivity a full turn is this far from the centre, as a share of the shorter screen side. */
const FULL_TURN_AT = 0.38;
/** How gently steering starts near the centre. Aiming needs that. A thumb in a race needs an answer at once, and 1 is a straight line. */
export const CURVE = { flying: 1.4, racing: 1 } as const;

/** Turns a mouse position into steering from -1 to 1 on each axis, with y pointing up. */
export const steerFrom = (
  x: number, y: number, width: number, height: number, settings: MouseSettings, curve: number = CURVE.flying,
): { x: number; y: number } => {
  const { sensitivity, deadZone, invertY } = settings;
  const reach = Math.min(width, height) * FULL_TURN_AT;
  const dx = (x - width / 2) / reach;
  const dy = (height / 2 - y) / reach;
  const pull = Math.hypot(dx, dy);
  if (pull <= deadZone || pull === 0) return { x: 0, y: 0 };
  // Full strength at the rim.
  const strength = Math.min(1, ((pull - deadZone) / (1 - deadZone)) * sensitivity) ** curve;
  return { x: (dx / pull) * strength, y: (dy / pull) * strength * (invertY ? -1 : 1) };
};

/** How far a thumb slides for a full turn, in pixels, on a small screen and on a big one. */
const THUMB_REACH = { share: 0.18, least: 55, most: 110 };
/** The same in a race, compared with flying. Any further and the racer feels slow to answer. */
const RACE_REACH = 0.9;

/**
 * Turns a thumb sliding on the glass into a mouse position. It steers from wherever it landed. Past a full turn that point
 * comes along behind, so that sliding back turns back at once. Racers only go left and right, so in a race up and down
 * mean nothing.
 */
export const thumbSteer = (
  from: { x: number; y: number }, at: { x: number; y: number }, width: number, height: number, racing = false,
): { from: { x: number; y: number }; pointer: { x: number; y: number } } => {
  const side = Math.min(width, height);
  const reach = Math.min(THUMB_REACH.most, Math.max(THUMB_REACH.least, side * THUMB_REACH.share)) * (racing ? RACE_REACH : 1);
  const [dx, dy] = [at.x - from.x, racing ? 0 : at.y - from.y];
  const far = Math.max(1, Math.hypot(dx, dy) / reach);
  const [x, y] = [dx / far, dy / far];
  const scale = (side * FULL_TURN_AT) / reach;
  return { from: { x: at.x - x, y: at.y - y }, pointer: { x: width / 2 + x * scale, y: height / 2 + y * scale } };
};

/**
 * Which way two opposite keys steer: 1, -1 or 0. `held` is in the order that the keys went down. With both down the later
 * one counts, so that turning back works even before the other finger is up.
 */
export const laterOf = (held: Iterable<string>, plus: string, minus: string): number =>
  [...held].reduce((way, key) => (key === plus ? 1 : key === minus ? -1 : way), 0);

/** Which way the pilot is looking from the ship, in radians: right and up from straight ahead. */
export interface Look {
  yaw: number;
  pitch: number;
}

export const AHEAD: Readonly<Look> = { yaw: 0, pitch: 0 };
/** How far the view turns when the mouse moves the height of the window. */
const LOOK_RATE = 2.4;
/** Just short of straight up and down, where the view would spin. */
const LOOK_LIMIT = 1.45;

/** Turns the view by a movement of the mouse, with `dy` pointing down as on screen. */
export const lookFrom = ({ yaw, pitch }: Look, dx: number, dy: number, height: number, { sensitivity, invertY }: MouseSettings): Look => {
  const rate = (LOOK_RATE / Math.max(1, height)) * sensitivity;
  return { yaw: yaw + dx * rate, pitch: Math.min(LOOK_LIMIT, Math.max(-LOOK_LIMIT, pitch - dy * rate * (invertY ? -1 : 1))) };
};

/** Moves the held mouse, keeping it on the view. */
export const nudge = (
  at: { x: number; y: number }, dx: number, dy: number, width: number, height: number,
): { x: number; y: number } => ({
  x: Math.min(width, Math.max(0, at.x + dx)),
  y: Math.min(height, Math.max(0, at.y + dy)),
});

/** How far the mouse has gone in one movement, in pixels, and when it was last seen moving, in milliseconds. */
export interface Stir {
  x: number;
  y: number;
  time: number;
}

export const STILL: Readonly<Stir> = { x: 0, y: 0, time: -Infinity };
/** A mouse has to go this far, in pixels, without stopping for this long, in milliseconds, to have been moved on purpose. */
const ON_PURPOSE = { far: 90, pause: 200 };

/** Adds to a movement of the mouse, or starts a new one if it had stopped. */
export const stir = (last: Stir, dx: number, dy: number, time: number): Stir =>
  (time - last.time > ON_PURPOSE.pause ? { x: dx, y: dy, time } : { x: last.x + dx, y: last.y + dy, time });

/** Whether somebody meant to move the mouse, rather than knocking it. */
export const wasMeant = ({ x, y }: Stir): boolean => Math.hypot(x, y) >= ON_PURPOSE.far;

export const loadMouseSettings = (): MouseSettings => {
  const saved = readSaved<MouseSettings>(STORAGE_KEY);
  return {
    sensitivity: savedNumber(saved.sensitivity, SENSITIVITY.min, SENSITIVITY.max, MOUSE_DEFAULTS.sensitivity),
    deadZone: savedNumber(saved.deadZone, DEAD_ZONE.min, DEAD_ZONE.max, MOUSE_DEFAULTS.deadZone),
    invertY: saved.invertY === true,
  };
};

export const saveMouseSettings = (settings: MouseSettings): void => void save(STORAGE_KEY, settings);
