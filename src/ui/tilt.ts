import { type Vec3, clamp, length, normalize, vec } from '../sim/math';

/** Degrees of tilt before the ship slides at all, and for sliding as fast as it can. */
const STILL = 4;
const FULL = 20;
/** How quickly it follows the hand, as a share of the way for each step of the game. Hands shake a little. */
const FOLLOW = 0.2;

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

const ease = (degrees: number): number => Math.sign(degrees) * clamp((Math.abs(degrees) - STILL) / (FULL - STILL), 0, 1);

/** How the ship should slide, -1 to 1 to the right and up, once the device has tilted away from level. */
export const slideFrom = (up: Vec3, level: Vec3): { x: number; y: number } => {
  const side = (v: Vec3): number => -Math.asin(clamp(v.x, -1, 1)) / RADIANS;
  // From lying on a table to standing up. Tipping the top away from you makes this smaller.
  const lean = (v: Vec3): number => Math.atan2(v.y, v.z) / RADIANS;
  const back = ((lean(up) - lean(level) + 540) % 360) - 180;
  // `+ 0` turns -0 into 0.
  return { x: ease(side(up) - side(level)) + 0, y: ease(-back) + 0 };
};

type AsksFirst = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };

/** Slides the ship as the device is tilted. However it is held when flying starts counts as level. */
export class Tilt {
  /** The pilot can switch it off. */
  enabled = true;
  /** The latest reading, and the steadier version that the ship follows. */
  private latest: Vec3 | null = null;
  private up: Vec3 | null = null;
  private flat: Vec3 | null = null;
  private listening = false;

  /** Starts listening. An iPhone asks its owner first, and only just after a tap. */
  async listen(): Promise<void> {
    if (this.listening || !this.enabled || !('DeviceOrientationEvent' in window)) return;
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
    // Turning the picture round changes which way everything points.
    screen.orientation?.addEventListener('change', () => this.level());
  }

  /** Takes however the device is being held as level. */
  level(): void {
    this.up = this.flat = null;
  }

  /** Which way up the device is now. */
  read(up: Vec3): void {
    this.latest = up;
  }

  /** How the ship should slide, for one step of the game. A device held still sends no readings, so this keeps up by itself. */
  follow(): { x: number; y: number } {
    const { latest } = this;
    if (!this.enabled || !latest) return { x: 0, y: 0 };
    const last = this.up ?? latest;
    const next = vec(last.x + (latest.x - last.x) * FOLLOW, last.y + (latest.y - last.y) * FOLLOW, last.z + (latest.z - last.z) * FOLLOW);
    // Turned right over between two readings, there is no way between.
    this.up = length(next) > 0.01 ? normalize(next) : latest;
    this.flat ??= this.up;
    return slideFrom(this.up, this.flat);
  }
}
