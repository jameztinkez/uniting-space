/** Shares of full sharpness to draw at. Each is about a third fewer pixels than the one before. */
export const SHARPNESS = [1, 0.82, 0.67, 0.55] as const;

/** Judge the speed over this long, so a single hitch changes nothing. */
const WINDOW = 2.5;
const TOO_SLOW = 1 / 42;
const FAST_ENOUGH = 1 / 56;
/** How long it must run well before trying a sharper picture. */
const PATIENCE = 25;
/** A softer picture must cut the time a frame takes to this share, or it is not worth it. */
const WORTHWHILE = 0.92;
/** A frame longer than this is a pause, such as a hidden window, and says nothing about the graphics. */
const PAUSE = 0.3;

/** Trades sharpness for speed on computers that need it. Feed it every frame; it says how sharp to draw. */
export class Pace {
  private step = 0;
  /** The sharpest step not yet found too slow. */
  private best = 0;
  private time = 0;
  private frames = 0;
  private goodFor = 0;
  /** How long frames took before the last step down, until it is known whether that helped. */
  private before: number | null = null;
  /** Set once fewer pixels turn out to make no difference: something else is slow. */
  private pointless = false;

  get sharpness(): number {
    return SHARPNESS[this.step]!;
  }

  /** Returns true when the sharpness has just changed. */
  add(seconds: number): boolean {
    if (seconds > PAUSE) {
      this.time = this.frames = 0;
      return false;
    }
    this.time += seconds;
    this.frames += 1;
    if (this.time < WINDOW) return false;
    const average = this.time / this.frames;
    const { time } = this;
    this.time = this.frames = 0;
    const helped = this.before === null || average < this.before * WORTHWHILE;
    this.before = null;
    if (!helped) {
      this.pointless = true;
      this.step -= 1;
      return true;
    }
    if (average > TOO_SLOW) {
      this.goodFor = 0;
      if (this.pointless || this.step === SHARPNESS.length - 1) return false;
      this.before = average;
      this.step += 1;
      // Going back up would only bring the trouble back.
      this.best = Math.max(this.best, this.step);
      return true;
    }
    this.goodFor = average < FAST_ENOUGH ? this.goodFor + time : 0;
    if (this.goodFor < PATIENCE || this.step <= this.best) return false;
    this.goodFor = 0;
    this.step -= 1;
    return true;
  }

  /** A new place may be easier to draw, so everything is worth another try. */
  forgive(): void {
    this.best = 0;
    this.pointless = false;
  }
}
