import {
  type Quat,
  type Vec3,
  add,
  approach,
  clamp,
  dot,
  fromRotationVector,
  length,
  mul,
  normalizeQuat,
  rotate,
  scale,
  sub,
  vec,
} from './math';
import type { GearId } from './parts';

/** Everything a ship part could one day change lives here. Distances are metres, times are seconds. */
export interface ShipStats {
  maxSpeed: number;
  reverseSpeed: number;
  thrusterSpeed: number;
  strafeSpeed: number;
  /** Time constant for reaching the speed you asked for. */
  engineResponse: number;
  brakeResponse: number;
  /** Time constant for moving sideways when asked to. Turning needs none: under power the ship goes where it points. */
  strafeResponse: number;
  /** Acceleration available while the engine is cut and the ship is coasting. */
  coastAcceleration: number;
  pitchRate: number;
  yawRate: number;
  rollRate: number;
  turnResponse: number;
  thrusterCapacity: number;
  thrusterDrain: number;
  thrusterRecharge: number;
  warpSpeed: number;
  warpChargeTime: number;
  warpSpoolTime: number;
  /** Fraction of normal turn rate available in warp. */
  warpTurnFactor: number;
  /** Time constant for shedding warp speed with the engine running, on a normal exit or when gravity ends the warp. */
  warpExitTime: number;
  /** Slowing while coasting faster than the thruster can push: a steady part, plus a part that grows with speed. */
  coastDrag: { steady: number; perSpeed: number };

  shield: number;
  shieldRecharge: number;
  /** Seconds without a hit before the shield starts to recharge. */
  shieldDelay: number;
  hull: number;
  /** Units of cargo it can carry. */
  holdSize: number;
  /** Lasers draw on this; it refills by itself. */
  weaponPower: number;
  weaponRecharge: number;
  laser: LaserStats;
  torpedo: TorpedoStats;
  mineCapacity: number;
}

export interface LaserStats {
  damage: number;
  /** Relative to the ship that fired. */
  speed: number;
  range: number;
  /** Seconds between shots. */
  interval: number;
  power: number;
}

export interface TorpedoStats {
  damage: number;
  speed: number;
  /** Radians per second it can turn while homing. */
  turnRate: number;
  life: number;
  interval: number;
  capacity: number;
}

export const STARTER_SHIP: ShipStats = {
  maxSpeed: 500,
  reverseSpeed: 120,
  thrusterSpeed: 1000,
  strafeSpeed: 160,
  engineResponse: 0.4,
  brakeResponse: 0.3,
  strafeResponse: 0.12,
  coastAcceleration: 100,
  pitchRate: 1.15,
  yawRate: 1.25,
  rollRate: 2.2,
  turnResponse: 0.2,
  thrusterCapacity: 100,
  thrusterDrain: 14,
  thrusterRecharge: 10,
  warpSpeed: 5000,
  warpChargeTime: 3,
  warpSpoolTime: 1.4,
  warpTurnFactor: 0.3,
  warpExitTime: 0.12,
  coastDrag: { steady: 0.1, perSpeed: 4e-5 },

  shield: 100,
  shieldRecharge: 14,
  shieldDelay: 4,
  hull: 100,
  holdSize: 30,
  weaponPower: 100,
  weaponRecharge: 18,
  laser: { damage: 8, speed: 1400, range: 1500, interval: 0.13, power: 3.5 },
  torpedo: { damage: 150, speed: 700, turnRate: 2.2, life: 9, interval: 1.5, capacity: 6 },
  mineCapacity: 6,
};

export type Drive = 'normal' | 'charging' | 'warp';

export interface ShipState {
  position: Vec3;
  velocity: Vec3;
  orientation: Quat;
  /** Where the ship was one step ago, for smooth drawing and accurate hits. */
  previousPosition: Vec3;
  previousOrientation: Quat;
  /** Turn rate in the ship's own frame, radians per second. */
  angularVelocity: Vec3;
  /** Sideways and upward speed the pilot has asked for, while under power. */
  slide: Vec3;
  throttle: number;
  engineCut: boolean;
  drive: Drive;
  /** 0 to 1 while the warp drive charges. */
  warpCharge: number;
  thrusterEnergy: number;
  thrusterActive: boolean;
  /** Set when the thruster runs dry; it must partly recharge before it fires again. */
  thrusterLockout: boolean;
}

export interface Controls {
  /** -1 to 1. Positive yaw turns right, positive pitch noses up, positive roll drops the right wing. */
  yaw: number;
  pitch: number;
  roll: number;
  strafeX: number;
  strafeY: number;
  throttleChange: number;
  /** One-shot: a throttle to go straight to, 0 to 1. */
  throttleTo?: number | null;
  thruster: boolean;
  brake: boolean;
  /** One-shot actions: true for a single step only. */
  toggleEngineCut: boolean;
  toggleWarp: boolean;
  scan: boolean;
  nextLock: boolean;
  fireLaser: boolean;
  fireTorpedo: boolean;
  dropMine: boolean;
  /** Runs the beam that mines, or pulls in wreckage if there is any. */
  useBeam: boolean;
  /** One-shot: come in to land at the station nearby. */
  dock: boolean;
  /** Set along with `autopilot`: fly into the place, not just up to it. */
  flyInto?: boolean;
  /** One-shot: challenge the pilot nearby, or accept their challenge. */
  challenge: boolean;
  /** One-shot: turn a challenge down, or run from a duel. */
  decline: boolean;
  /** One-shot: equipment to use, or switch on and off. */
  useGear: GearId | null;
  /** One-shot: the id of a place to fly to by autopilot. The same place again turns it off. */
  autopilot: string | null;
  /** One-shot: the pilot touched a flight control, which takes over from the autopilot. */
  manual: boolean;
  /** Point to shoot at, relative to the ship. Null shoots straight ahead. */
  aim: Vec3 | null;
}

export const NO_CONTROLS: Readonly<Controls> = {
  yaw: 0,
  pitch: 0,
  roll: 0,
  strafeX: 0,
  strafeY: 0,
  throttleChange: 0,
  thruster: false,
  brake: false,
  toggleEngineCut: false,
  toggleWarp: false,
  scan: false,
  nextLock: false,
  fireLaser: false,
  fireTorpedo: false,
  dropMine: false,
  useBeam: false,
  dock: false,
  challenge: false,
  decline: false,
  useGear: null,
  autopilot: null,
  manual: false,
  aim: null,
};

export type ShipEvent =
  | 'warp-charging'
  | 'warp-engaged'
  | 'warp-cancelled'
  | 'warp-exit'
  | 'warp-blocked'
  | 'warp-interrupted'
  | 'engine-cut'
  | 'engine-restored';

const THROTTLE_RATE = 0.9;
const ARRIVAL_THROTTLE = 0.3;
const THRUSTER_RESTART = 0.2;
const LEVEL_RATE = 0.9;
/** Time constants for losing speed to debris, engine cut or not: warp speed at once, the rest unless you keep thrusting. */
const DEBRIS_STOP_TIME = 0.35;
const DEBRIS_DRAG_TIME = 3;
const DEBRIS_SPEED = 260;
/** Time constant for a drifting ship to settle into the gas around it. Ships much faster than the gas punch through. */
const STREAM_TIME = 0.9;
const STREAM_SPEED = 1000;
const NO_DRAG = { steady: 0, perSpeed: 0 };

/** Moving gas that carries a ship along: everything the ship does is then relative to it. */
export interface Stream {
  velocity: Vec3;
  /** 0 to 1. How firmly it holds a ship that is only drifting. */
  grip: number;
  /** Gravity rather than gas: speed a drifting ship gains each second, instead of settling in. */
  pull?: Vec3;
}

export const createShip = (position: Vec3, orientation: Quat, stats: ShipStats): ShipState => ({
  position,
  orientation,
  previousPosition: position,
  previousOrientation: orientation,
  velocity: vec(),
  angularVelocity: vec(),
  slide: vec(),
  throttle: 0,
  engineCut: false,
  drive: 'normal',
  warpCharge: 0,
  thrusterEnergy: stats.thrusterCapacity,
  thrusterActive: false,
  thrusterLockout: false,
});

export const forwardOf = (ship: ShipState): Vec3 => rotate(ship.orientation, vec(0, 0, 1));

/**
 * Advances the ship by one step, changing it in place. `gravityLocked` stops the warp drive working;
 * `hindrance` stops the main engine too: 'debris' drags on the ship, 'adrift' leaves it coasting.
 */
export const stepShip = (
  ship: ShipState,
  controls: Controls,
  stats: ShipStats,
  gravityLocked: boolean,
  dt: number,
  hindrance: 'debris' | 'adrift' | null = null,
  stream?: Stream,
): ShipEvent[] => {
  const events: ShipEvent[] = [];
  ship.previousPosition = ship.position;
  ship.previousOrientation = ship.orientation;
  // Adrift under gravity alone, a ship simply falls. Nothing drags on it, so it can swing past and away.
  const falling = stream?.pull && (ship.engineCut || hindrance !== null) ? stream.pull : null;
  if (stream && !falling) ship.velocity = sub(ship.velocity, stream.velocity);
  updateDrive(ship, controls, stats, gravityLocked, dt, events);
  updateThruster(ship, controls, stats, dt);
  updateRotation(ship, controls, stats, dt);
  updateVelocity(ship, controls, falling ? { ...stats, coastDrag: NO_DRAG } : stats, dt, hindrance);
  if (falling) ship.velocity = add(ship.velocity, scale(falling, dt));
  else if (stream) {
    if (!stream.pull && (ship.engineCut || hindrance)) {
      const time = STREAM_TIME * Math.max(1, (length(ship.velocity) / STREAM_SPEED) ** 2);
      ship.velocity = scale(ship.velocity, Math.exp((-dt / time) * stream.grip));
    }
    ship.velocity = add(ship.velocity, stream.velocity);
  }
  ship.position = add(ship.position, scale(ship.velocity, dt));
  return events;
};

const updateDrive = (
  ship: ShipState,
  controls: Controls,
  stats: ShipStats,
  gravityLocked: boolean,
  dt: number,
  events: ShipEvent[],
): void => {
  const leaveWarp = (duringWarp: ShipEvent, duringCharge: ShipEvent): void => {
    events.push(ship.drive === 'warp' ? duringWarp : duringCharge);
    ship.drive = 'normal';
    ship.warpCharge = 0;
  };

  if (controls.toggleEngineCut) {
    if (ship.drive !== 'normal') leaveWarp('warp-exit', 'warp-cancelled');
    ship.engineCut = !ship.engineCut;
    events.push(ship.engineCut ? 'engine-cut' : 'engine-restored');
  }

  if (controls.toggleWarp) {
    if (ship.drive !== 'normal') {
      leaveWarp('warp-exit', 'warp-cancelled');
    } else if (gravityLocked) {
      events.push('warp-blocked');
    } else {
      ship.drive = 'charging';
      ship.engineCut = false;
      ship.warpCharge = 0;
      events.push('warp-charging');
    }
  }

  if (ship.drive !== 'normal' && controls.brake) leaveWarp('warp-exit', 'warp-cancelled');
  if (ship.drive !== 'normal' && gravityLocked) {
    // Losing a charge must not cost the speed you were coasting at.
    if (ship.drive === 'charging' && length(ship.velocity) > stats.thrusterSpeed) ship.engineCut = true;
    const arriving = ship.drive === 'warp';
    leaveWarp('warp-interrupted', 'warp-interrupted');
    // Something large is close ahead, so come in gently.
    if (arriving) ship.throttle = ARRIVAL_THROTTLE;
  }

  if (ship.drive === 'charging') {
    ship.warpCharge = Math.min(1, ship.warpCharge + dt / stats.warpChargeTime);
    if (ship.warpCharge >= 1) {
      ship.drive = 'warp';
      events.push('warp-engaged');
    }
  }

  if (ship.drive !== 'normal') ship.throttle = 1;
  else if (controls.brake) ship.throttle = 0;
  else ship.throttle = clamp((controls.throttleTo ?? ship.throttle) + controls.throttleChange * THROTTLE_RATE * dt, 0, 1);
};

const updateThruster = (ship: ShipState, controls: Controls, stats: ShipStats, dt: number): void => {
  if (ship.thrusterEnergy >= stats.thrusterCapacity * THRUSTER_RESTART) ship.thrusterLockout = false;
  ship.thrusterActive =
    controls.thruster && !ship.thrusterLockout && ship.thrusterEnergy > 0 && ship.drive !== 'warp';
  const rate = ship.thrusterActive ? -stats.thrusterDrain : stats.thrusterRecharge;
  ship.thrusterEnergy = clamp(ship.thrusterEnergy + rate * dt, 0, stats.thrusterCapacity);
  if (ship.thrusterEnergy === 0) ship.thrusterLockout = true;
};

const updateRotation = (ship: ShipState, controls: Controls, stats: ShipStats, dt: number): void => {
  const agility = ship.drive === 'warp' ? stats.warpTurnFactor : 1;
  let roll = -controls.roll * stats.rollRate;
  if (controls.roll === 0 && !ship.engineCut) {
    // Ease the wings level with the system plane, fading out when flying near vertical.
    const right = rotate(ship.orientation, vec(1, 0, 0));
    const up = rotate(ship.orientation, vec(0, 1, 0));
    const horizontal = Math.hypot(right.y, up.y);
    roll = -Math.atan2(right.y, up.y) * LEVEL_RATE * horizontal * horizontal;
  }
  const w = ship.angularVelocity;
  ship.angularVelocity = vec(
    approach(w.x, -controls.pitch * stats.pitchRate * agility, stats.turnResponse, dt),
    approach(w.y, controls.yaw * stats.yawRate * agility, stats.turnResponse, dt),
    approach(w.z, roll, stats.turnResponse, dt),
  );
  ship.orientation = normalizeQuat(
    mul(ship.orientation, fromRotationVector(scale(ship.angularVelocity, dt))),
  );
};

/**
 * Speed after coasting for `dt`. The faster you go the harder it slows, easing off towards
 * `floor`. This is the exact solution, so it does not depend on the step size.
 */
export const coastDown = (speed: number, floor: number, drag: ShipStats['coastDrag'], dt: number): number => {
  const excess = speed - floor;
  if (excess <= 0 || drag.steady === 0) return speed;
  const fade = Math.exp(-drag.steady * dt);
  return floor + (drag.steady * excess * fade) / (drag.steady + drag.perSpeed * excess * (1 - fade));
};

const updateVelocity = (
  ship: ShipState,
  controls: Controls,
  stats: ShipStats,
  dt: number,
  hindrance: 'debris' | 'adrift' | null,
): void => {
  const right = rotate(ship.orientation, vec(1, 0, 0));
  const up = rotate(ship.orientation, vec(0, 1, 0));
  const forward = rotate(ship.orientation, vec(0, 0, 1));
  let x = dot(ship.velocity, right);
  let y = dot(ship.velocity, up);
  let z = dot(ship.velocity, forward);
  // Charging keeps the momentum too, so you can go from coasting straight back into warp.
  const coasting =
    hindrance !== null || ship.engineCut || (ship.drive === 'charging' && length(ship.velocity) > stats.thrusterSpeed);

  if (ship.drive === 'warp') {
    x = y = 0;
    z = approach(Math.max(0, z), stats.warpSpeed, stats.warpSpoolTime, dt);
  } else if (coasting) {
    const push = stats.coastAcceleration * dt;
    x += controls.strafeX * push;
    y += controls.strafeY * push;
    z += ((ship.thrusterActive ? 1 : 0) - (controls.brake ? 1 : 0)) * push;
  } else {
    const target = ship.thrusterActive
      ? stats.thrusterSpeed
      : controls.brake
        ? -stats.reverseSpeed
        : ship.throttle * stats.maxSpeed;
    // Under power there is no inertia to fight: all speed is along the nose at once, plus what the pilot strafes.
    x = ship.slide.x = approach(ship.slide.x, controls.strafeX * stats.strafeSpeed, stats.strafeResponse, dt);
    y = ship.slide.y = approach(ship.slide.y, controls.strafeY * stats.strafeSpeed, stats.strafeResponse, dt);
    z = approach(Math.max(z, controls.brake ? -stats.reverseSpeed : 0), target, controls.brake ? stats.brakeResponse : stats.engineResponse, dt);
  }

  if (coasting || ship.drive === 'warp') ship.slide = vec();
  let velocity = add(add(scale(right, x), scale(up, y)), scale(forward, z));
  const speed = length(velocity);
  const most = hindrance === 'debris' ? DEBRIS_SPEED : stats.thrusterSpeed;
  if (ship.drive !== 'warp' && speed > most) {
    const limited =
      hindrance === 'debris'
        ? approach(speed, most, DEBRIS_STOP_TIME, dt)
        : coasting
        ? coastDown(speed, stats.thrusterSpeed, stats.coastDrag, dt)
        : approach(speed, stats.maxSpeed, stats.warpExitTime, dt);
    velocity = scale(velocity, limited / speed);
  }
  ship.velocity = hindrance === 'debris' ? scale(velocity, Math.exp(-dt / DEBRIS_DRAG_TIME)) : velocity;
};
