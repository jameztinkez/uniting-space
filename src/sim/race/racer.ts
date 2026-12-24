import { approach, clamp } from '../math';
import { WALL, inTube } from './land';
import { PAD, type Spot, type Track } from './track';

/** How racers handle. Speeds are in metres per second. */
export const RACER = {
  top: 235, boostTop: 305, padTop: 290,
  /** How hard it pulls away from standing still. */
  pull: 92,
  /** Turning, in radians a second, and how much sharper with the air brake on. */
  turn: 1, brakeTurn: 0.85,
  /** Seconds for the air brake to bite, so that a tap only nudges the nose. */
  brakeBite: 0.16,
  /** The share of a bend that the track itself steers round, so that long ones are not hard work. */
  help: 0.15,
  brakeDrag: 62,
  /** Seconds for a slide to die away: gripping, with the air brake on, off the ground, and on the boost, which goes where the nose points. */
  grip: 0.13, slide: 0.62, float: 3, snap: 0.04,
  /** How much quicker the nose turns in the air, where nothing holds it, and how far it can swing there. */
  airTurn: 1.35, airSwing: 1.2,
  /** Every jump comes with at least this much boost, so that there is always a way back to the track. */
  airTank: 0.3,
  /** The bottom of a racer is this far below its middle, for getting over walls. */
  belly: 0.9,
  /** How far the nose can swing from the way it is going, in radians, before it gets harder to swing any further. */
  swing: 0.65,
  /** Extra speed for boosting out of a good slide, and how far round the nose must be for all of it. */
  launch: 42, launchAt: 0.5, launchTop: 320,
  /** How high it hovers, and how far up the track still holds on to it. */
  hover: 1.7, reach: 5.5,
  gravity: 62,
  /** The most the track can hold a racer down over a crest. */
  hold: 105,
  /** Half as wide as a racer, for walls and for other racers, and its length. */
  half: 3, length: 9,
} as const;

/** Shares of a full tank: what boosting uses in a second, what comes back in a second, and in a second of sliding, and what a pad gives. */
export const TANK = { use: 0.42, refill: 0.045, slide: 0.26, pad: 0.14 } as const;

/** What missing the track costs, in seconds, how many of those are spent falling, and how high above the track it is put back. */
export const MISS = { costs: 2, falls: 0.75, from: 15 } as const;

export interface Steering {
  /** -1 to 1, right above zero. */
  turn: number;
  boost: boolean;
  brake: boolean;
  /** The equipment slot to use, from 0. */
  use?: number | null;
}

export const HANDS_OFF: Steering = { turn: 0, boost: false, brake: false };

/** One craft in a race. Where it is, is measured along the track, to the right of its middle and up from it. */
export interface Racer {
  travelled: number;
  x: number;
  height: number;
  climb: number;
  /** Which way its nose points: radians to the right of the way the track goes. */
  nose: number;
  /** How fast it goes along the track, and to the right across it. */
  along: number;
  across: number;
  /** How far the controls have moved, which takes a moment. */
  turn: number;
  tank: number;
  boosting: boolean;
  braking: boolean;
  /** How far the air brake has come on, 0 to 1. */
  bite: number;
  /** How far the nose points away from the way it is going: radians, right above zero. */
  slide: number;
  /** Seconds left of the push from a pad. */
  pushed: number;
  /** Set when it touches a wall, and dies away. */
  scrape: number;
  side: -1 | 0 | 1;
  /** True from leaving the ground until landing. */
  flying: boolean;
  /** Seconds until it can race again after missing the track, and how far round it had got. */
  lost: number;
  back: number;
  /** Seconds of spinning left after being hit, and seconds without engines. */
  spun: number;
  dead: number;
}

export type RacerEvent = { type: 'pad' } | { type: 'wall'; hard: number } | { type: 'landed'; hard: number } | { type: 'empty' } | { type: 'launch'; good: number }
  | { type: 'jumped' } | { type: 'lost'; into: 'gap' | 'rock' | 'building' } | { type: 'returned' };

export const createRacer = (travelled: number, x: number): Racer => ({
  travelled, x, height: RACER.hover, climb: 0, nose: 0, along: 0, across: 0, turn: 0, tank: 0.6, boosting: false, braking: false, bite: 0, slide: 0, pushed: 0, scrape: 0, side: 0, flying: false, lost: 0, back: 0, spun: 0, dead: 0,
});

export const speedOf = ({ along, across }: Racer): number => Math.hypot(along, across);

/** Takes a racer out of the race for a moment, because it missed the track or flew into something. */
export const loseRacer = (racer: Racer, into: 'gap' | 'rock' | 'building'): RacerEvent => {
  Object.assign(racer, { lost: MISS.costs, back: racer.travelled, flying: false, boosting: false, braking: false, pushed: 0, scrape: 0, spun: 0, dead: 0 });
  if (into !== 'gap') Object.assign(racer, { along: racer.along * -0.12, across: racer.across * -0.12, climb: 0 });
  return { type: 'lost', into };
};

/** True while a racer that missed the track is still on its way down. */
export const isFalling = ({ lost }: Racer): boolean => lost > MISS.costs - MISS.falls;

/** Falls, and is then lowered on to the middle of the track where it left it, and sent off at a good speed. */
const stepLost = (r: Racer, dt: number): RacerEvent[] => {
  const falling = isFalling(r);
  r.lost = Math.max(0, r.lost - dt);
  const left = MISS.costs - MISS.falls;
  if (falling && r.lost > left) {
    r.along *= Math.exp(-dt / 0.6);
    r.climb -= RACER.gravity * dt;
    r.travelled += r.along * dt;
    r.x += r.across * dt;
    r.height += r.climb * dt;
    return [];
  }
  Object.assign(r, { travelled: r.back, x: 0, height: RACER.hover + (MISS.from - RACER.hover) * (r.lost / left) ** 2, climb: 0, nose: 0, along: 0, across: 0, turn: 0, slide: 0, flying: false });
  if (r.lost === 0) Object.assign(r, { along: RACER.top * 0.85, pushed: 0.9 });
  return falling ? [{ type: 'returned' }] : [];
};

/** `best` makes a racer faster or slower than the others. */
export const stepRacer = (racer: Racer, spot: Spot, track: Track, steering: Steering, dt: number, best = 1): RacerEvent[] => {
  const events: RacerEvent[] = [];
  const r = racer;
  if (r.lost > 0) return stepLost(r, dt);
  const { flying } = r;
  const before = r.travelled;

  // Nobody can steer while they spin.
  const helpless = r.spun > 0;
  const stalled = helpless || r.dead > 0;
  r.spun = Math.max(0, r.spun - dt);
  r.dead = Math.max(0, r.dead - dt);
  r.turn = approach(r.turn, helpless ? 0 : clamp(steering.turn, -1, 1), 0.075, dt);
  if (helpless) r.nose *= Math.exp(-dt / 0.4);
  const wasBoosting = r.boosting;
  r.boosting = steering.boost && !stalled && r.tank > (r.boosting ? 0 : 0.06);
  // The boost lets go of the brake, so nobody has to be quick with both.
  r.braking = steering.brake && !r.boosting && !helpless;
  r.bite = r.braking ? approach(r.bite, 1, RACER.brakeBite, dt) : 0;
  const sliding = clamp((Math.abs(r.slide) - 0.12) / 0.3, 0, 1);
  r.tank = clamp(r.tank + (r.boosting ? -TANK.use : TANK.refill + (r.braking && !flying ? sliding * TANK.slide : 0)) * dt, 0, 1);
  if (wasBoosting && steering.boost && r.tank === 0) events.push({ type: 'empty' });
  r.pushed = Math.max(0, r.pushed - dt);
  r.scrape = Math.max(0, r.scrape - dt * 2.5);

  // How far round the bend this step goes. The inside of a bend is shorter.
  const pace = r.along / Math.max(0.3, 1 - spot.bend * r.x);
  const round = spot.bend * pace * dt;
  const speed = speedOf(r);
  const bite = 0.6 + 0.4 * clamp(speed / RACER.top, 0, 1);
  // The further round it already is, the harder it is to swing.
  const eased = r.turn * r.slide > 0 ? 1 - clamp((Math.abs(r.slide) - (flying ? RACER.airSwing : RACER.swing)) / 0.4, 0, 1) : 1;
  r.nose += r.turn * (RACER.turn + r.bite * RACER.brakeTurn) * (flying ? RACER.airTurn : bite) * eased * dt - round * (flying ? 1 : 1 - RACER.help);
  [r.along, r.across] = [r.along + round * r.across, r.across - round * r.along];

  // Split into how fast it goes the way it points, and how fast it slides sideways.
  const [c, s] = [Math.cos(r.nose), Math.sin(r.nose)];
  let ahead = r.along * c + r.across * s;
  let slide = -r.along * s + r.across * c;
  const was = Math.hypot(ahead, slide);
  slide *= Math.exp(-dt / (r.boosting ? RACER.snap : flying ? RACER.float : r.braking ? RACER.slide : RACER.grip));
  // Most of the speed lost from sliding goes into going forwards, or bends would feel like mud.
  ahead += (Math.sqrt(Math.max(0, was * was - slide * slide)) - Math.abs(ahead)) * 0.93;
  if (r.boosting && !wasBoosting) {
    const good = clamp(Math.abs(r.slide) / RACER.launchAt, 0, 1);
    if (good > 0.3) {
      ahead = Math.max(ahead, Math.min(RACER.launchTop, ahead + RACER.launch * good));
      events.push({ type: 'launch', good });
    }
  }

  const top = (r.pushed > 0 ? Math.max(RACER.padTop, r.boosting ? RACER.boostTop : 0) : r.boosting ? RACER.boostTop : RACER.top) * best;
  const pull = RACER.pull * (r.boosting || r.pushed > 0 ? 1.9 : 1) * (flying ? 0.5 : 1);
  if (helpless) ahead -= Math.max(0, ahead - RACER.top * 0.38) * 2.4 * dt;
  else if (stalled) ahead *= Math.exp(-dt / 2.1);
  else ahead += (ahead < top ? pull * (1 - (Math.max(0, ahead) / top) ** 2.4) : -(ahead - top) * 0.85) * dt;
  if (r.braking) ahead -= Math.min(RACER.brakeDrag, Math.max(0, ahead - 55)) * (0.55 + 0.45 * (1 - Math.abs(r.turn))) * dt;
  [r.along, r.across] = [Math.max(0, ahead * c - slide * s), ahead * s + slide * c];
  r.slide = speed > 20 ? Math.atan2(-slide, Math.max(1, ahead)) : 0;

  // Up and down: a cushion of air below, and a pull that keeps hold until a crest is taken too fast.
  const { holds } = track.def;
  const rise = holds ? Math.max(-spot.dip * pace * pace, -90) : -spot.dip * pace * pace;
  if (!flying) {
    const held = Math.max(-RACER.hold, 130 * (RACER.hover - r.height) - 15 * r.climb);
    r.climb += (held + rise) * dt;
  } else r.climb += (rise - RACER.gravity) * dt;
  r.height += r.climb * dt;
  r.travelled += (r.along / Math.max(0.3, 1 - spot.bend * r.x)) * dt;
  r.x += r.across * dt;
  const edge = spot.half - RACER.half;
  // Off the ground, nothing stops it from going over the wall. Not in a tube, which has a roof.
  const covered = holds || inTube(track, r.travelled);
  if (covered) r.height = Math.min(r.height, RACER.reach);
  const over = !covered && r.height > WALL + RACER.belly;
  if (!flying && (r.height > RACER.reach || (over && Math.abs(r.x) > edge))) {
    r.flying = true;
    r.tank = Math.max(r.tank, RACER.airTank);
    events.push({ type: 'jumped' });
  } else if (flying && (Math.abs(r.x) > edge ? !over : r.height <= RACER.reach)) {
    r.flying = false;
    // The top of the wall is wide enough to slip back in from.
    if (Math.abs(r.x) > spot.half + 1.5) return [...events, loseRacer(r, 'gap')];
    events.push({ type: 'landed', hard: -r.climb });
  }
  if (r.height < 0.5) {
    r.height = 0.5;
    r.climb = Math.max(0, r.climb);
  }
  if (Math.abs(r.x) > edge && !r.flying) {
    const side = Math.sign(r.x) as -1 | 1;
    r.x = side * edge;
    const into = r.across * side;
    if (into > 0) {
      if (into > 14) events.push({ type: 'wall', hard: into });
      r.along *= 1 - clamp(into / 420, 0, 0.3);
      r.across = into > 14 ? -r.across * 0.3 : 0;
      // The wall turns the nose back along it.
      if (r.nose * side > 0) r.nose *= Math.exp(-dt / 0.05) * (into > 14 ? 0.35 : 1);
      r.along -= Math.min(r.along, 70 * dt);
      r.scrape = 1;
      r.side = side;
    }
  }

  for (const pad of track.pads) {
    const at = (((pad.at - before) % track.length) + track.length) % track.length;
    if (at > r.travelled - before || Math.abs(r.x - pad.x) > PAD.half + 1 || r.height > 5) continue;
    r.pushed = 0.9;
    r.along += 26;
    r.tank = Math.min(1, r.tank + TANK.pad);
    events.push({ type: 'pad' });
  }
  return events;
};
