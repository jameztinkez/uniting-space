import { type Vec3, clamp, length, normalize, vec } from '../sim/math';

/** Degrees of tilt before the ship slides at all, and for sliding as fast as it can. */
const STILL = 4;
const FULL = 20;
/** How quickly it follows the hand, as a share of the way for each step of the game. Hands shake a little. */
const FOLLOW = 0.2;
/** The same when all we have is what the device feels, which picks up every bump as well. */
const FOLLOW_FELT = 0.1;
/** What a device at rest feels, in metres per second squared. Much more or less than this is a knock, not a tilt. */
const GRAVITY = 9.8;
/** How long a device gets to say how it is held before we decide that it can't, in milliseconds. */
const PATIENCE = 2000;

/** Higher needs less tilt for the same slide. */
export const TILT_SENSITIVITY = { min: 0.5, max: 2.5, usual: 1 };

const RADIANS = Math.PI / 180;

/**
 * Which way is up, seen from the screen: x to its right, y to its top and z out of it. `beta` and `gamma` are what the
 * browser reports, and `turned` is how far the picture is turned on the device. All are in degrees.
 */
export const upFrom = (beta: number, gamma: number, turned: number): Vec3 => {
  const [b, g, t] = [beta * RADIANS, gamma * RADIANS, turned * RADIANS];
  const [x, y] = [-Math.cos(b) * Math.sin(g), Math.sin(b)];
  return vec(x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t), Math.cos(b) * Math.cos(g));
};

/** The same from what the device feels, for those that can't report how they are turned. Null while it is being knocked about. */
export const upFelt = (x: number, y: number, z: number, turned: number): Vec3 | null => {
  const felt = length(vec(x, y, z));
  if (Math.abs(felt - GRAVITY) > GRAVITY / 2) return null;
  const t = turned * RADIANS;
  return normalize(vec(x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t), z));
};

const ease = (degrees: number): number => Math.sign(degrees) * clamp((Math.abs(degrees) - STILL) / (FULL - STILL), 0, 1);

/** How the ship should slide, -1 to 1 to the right and up, once the device has tilted away from level. */
export const slideFrom = (up: Vec3, level: Vec3, sensitivity = 1): { x: number; y: number } => {
  const side = (v: Vec3): number => -Math.asin(clamp(v.x, -1, 1)) / RADIANS;
  // From lying on a table to standing up. Tipping the top away from you makes this smaller.
  const lean = (v: Vec3): number => Math.atan2(v.y, v.z) / RADIANS;
  const back = ((lean(up) - lean(level) + 540) % 360) - 180;
  // `+ 0` turns -0 into 0.
  return { x: ease((side(up) - side(level)) * sensitivity) + 0, y: ease(-back * sensitivity) + 0 };
};

type AsksFirst = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };

/** Slides the ship as the device is tilted. However it is held when flying starts counts as level. */
export class Tilt {
  /** The pilot can switch it off. */
  enabled = true;
  /** Whether it steers in races too, where it would otherwise pull against the thumb. */
  races = false;
  sensitivity = TILT_SENSITIVITY.usual;
  /** Called when we find out whether this device can say how it is held. */
  onFound: (works: boolean) => void = () => {};
  /** The latest reading, and the steadier version that the ship follows. */
  private latest: Vec3 | null = null;
  private up: Vec3 | null = null;
  private flat: Vec3 | null = null;
  private listening = false;
  /** Where readings come from: how the device is turned, which is best, or else what it feels. */
  private source: 'turned' | 'felt' | null = null;

  /** Starts listening. An iPhone asks its owner first, and only just after a tap. */
  async listen(): Promise<void> {
    if (this.listening || !(this.enabled || this.races) || !('DeviceOrientationEvent' in window)) return;
    this.listening = true;
    const ask = (DeviceOrientationEvent as AsksFirst).requestPermission;
    const answer = ask ? await ask.call(DeviceOrientationEvent).catch(() => 'denied') : 'granted';
    if (answer !== 'granted') {
      this.listening = false;
      return;
    }
    window.addEventListener('deviceorientation', ({ beta, gamma }) => {
      if (beta !== null && gamma !== null) this.read(upFrom(beta, gamma, screen.orientation?.angle ?? 0));
    });
    // Many cheaper tablets, such as Amazon's, have no gyroscope, and browsers then don't say how they are turned.
    window.addEventListener('devicemotion', ({ accelerationIncludingGravity: felt }) => {
      if (this.source === 'turned' || !felt || felt.x === null || felt.y === null || felt.z === null) return;
      const up = upFelt(felt.x, felt.y, felt.z, screen.orientation?.angle ?? 0);
      if (up) this.read(up, 'felt');
    });
    setTimeout(() => {
      if (!this.source) this.onFound(false);
    }, PATIENCE);
    // Turning the picture round changes which way everything points.
    screen.orientation?.addEventListener('change', () => this.level());
  }

  /** Takes however the device is being held as level. */
  level(): void {
    this.up = this.flat = null;
  }

  /** Which way up the device is now. */
  read(up: Vec3, source: 'turned' | 'felt' = 'turned'): void {
    if (source !== this.source) {
      // The two don't agree exactly, so what was level for one isn't for the other.
      this.level();
      this.source = source;
      this.onFound(true);
    }
    this.latest = up;
  }

  /** Whether tilting does anything now. */
  counts(racing: boolean): boolean {
    return racing ? this.races : this.enabled;
  }

  /** How the ship should slide, for one step of the game. A device held still sends no readings, so this keeps up by itself. */
  follow(racing = false): { x: number; y: number } {
    const { latest } = this;
    if (!this.counts(racing) || !latest) return { x: 0, y: 0 };
    const last = this.up ?? latest;
    const share = this.source === 'felt' ? FOLLOW_FELT : FOLLOW;
    const next = vec(last.x + (latest.x - last.x) * share, last.y + (latest.y - last.y) * share, last.z + (latest.z - last.z) * share);
    // Turned right over between two readings, there is no way between.
    this.up = length(next) > 0.01 ? normalize(next) : latest;
    this.flat ??= this.up;
    return slideFrom(this.up, this.flat, this.sensitivity);
  }
}
