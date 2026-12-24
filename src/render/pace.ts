/** Shares of full sharpness to draw at. Each is about a third fewer pixels than the one before. */
export const SHARPNESS = [1, 0.82, 0.67, 0.55] as const;

/** Judge the speed over this long, so a single hitch changes nothing. */
const WINDOW = 2.5;
const TOO_SLOW = 1 / 42;
/** The same on a phone, where steering with a thumb suffers sooner, and slow enough there to go two steps softer at once. */
const PHONE = { window: 1.2, tooSlow: 1 / 52, farTooSlow: 1 / 32 };
/** How long a phone waits before trying a softer picture again, after it made no difference. Whatever was slowing it down may be over. */
const SECOND_TRY = 20;
const FAST_ENOUGH = 1 / 56;
/** How long it must run well before trying a sharper picture. */
const PATIENCE = 25;
/** A softer picture must cut the time a frame takes to this share, or it is not worth it. */
const WORTHWHILE = 0.92;
/** Where the graphics chip can be timed: the most it may spend on a frame, and the time it has to stay under to be given more to do. */
const BUDGET = 0.016;
const COMFORT = 0.012;
/** The share of the time the chip may be busy before it is given less to do, if nobody would notice. This keeps computers cool. */
const BUSY = 0.5;
const TIMED_WINDOW = 0.8;
const TIMED_FRAMES = 6;
/** A frame longer than this is a pause, such as a hidden window, and says nothing about the graphics. */
const PAUSE = 0.3;

/** Trades sharpness for speed on computers that need it. Feed it every frame; it says how sharp to draw. */
export class Pace {
  private step = 0;
  /** The sharpest step not yet found too slow. */
  private best = 0;
  private time = 0;
  private frames = 0;
  private cost = 0;
  /** Every frame since the last judgement, timed or not. */
  private shown = 0;
  /** Set once the graphics chip can be timed. */
  private timed = false;
  private goodFor = 0;
  /** How long frames took, and how sharp they were, before stepping down. Kept until it is known whether that helped. */
  private before: { average: number; step: number } | null = null;
  /** Set once fewer pixels turn out to make no difference: something else is slow. */
  private pointless = false;
  private pointlessFor = 0;
  /** How often frames are meant to come, in frames a second. */
  limit = 60;
  /** The softest step that nobody would notice, to be used for keeping cool. Past it, only a slow game is worth a softer picture. */
  unnoticed = 0;
  /** Set on phones and tablets. Their screens are never slow, so a late frame always means too much to do. */
  phone = false;
  /** On a phone, how long frames took and how sharp they were before the first step down for being late. */
  private lateFrom: { average: number; step: number } | null = null;

  get sharpness(): number {
    return SHARPNESS[this.step]!;
  }

  /** Which of the steps it is at, from 0, the sharpest. */
  get at(): number {
    return this.step;
  }

  /** Goes to a step for somewhere new. Set the sharpness afterwards. */
  startAt(step: number): void {
    this.forgive();
    this.step = Math.min(step, SHARPNESS.length - 1);
    this.time = this.frames = this.cost = this.shown = this.goodFor = 0;
    this.before = null;
  }

  /**
   * Returns true when the sharpness has just changed. `cost` is how long the graphics chip took over a frame, if known.
   * That says more than the time between frames, which depends on the screen: a slow screen looks like a slow computer.
   */
  add(seconds: number, cost: number | null = null): boolean {
    if (seconds > PAUSE) {
      this.time = this.frames = this.cost = this.shown = 0;
      return false;
    }
    this.pointlessFor = this.pointless ? this.pointlessFor + seconds : 0;
    if (this.phone && this.pointlessFor > SECOND_TRY) this.pointless = false;
    if (cost !== null && !this.timed) {
      this.timed = true;
      this.time = this.frames = this.cost = this.shown = 0;
    }
    if (this.timed) return this.addTimed(seconds, cost);
    this.time += seconds;
    this.frames += 1;
    if (this.time < (this.phone ? PHONE.window : WINDOW)) return false;
    const average = this.time / this.frames;
    const { time } = this;
    this.time = this.frames = 0;
    const { before } = this;
    /** Frames held back on purpose are not slow ones. */
    const slack = 60 / this.limit;
    if (before && average >= before.average * WORTHWHILE) {
      // Screens show frames at fixed moments, so a step can save time and still miss the same moment. Go on to the end before giving up.
      if (this.step < SHARPNESS.length - 1) this.step += 1;
      else {
        this.pointless = true;
        this.step = before.step;
        this.before = null;
      }
      this.best = this.step;
      return true;
    }
    this.before = null;
    if (average > (this.phone ? PHONE.tooSlow : TOO_SLOW) * slack) {
      this.goodFor = 0;
      if (this.pointless || this.step === SHARPNESS.length - 1) return false;
      this.before = { average, step: this.step };
      this.step = Math.min(this.step + (this.phone && average > PHONE.farTooSlow * slack ? 2 : 1), SHARPNESS.length - 1);
      // Going back up would only bring the trouble back.
      this.best = Math.max(this.best, this.step);
      return true;
    }
    this.goodFor = average < FAST_ENOUGH * slack ? this.goodFor + time : 0;
    if (this.goodFor < PATIENCE || this.step <= this.best) return false;
    this.goodFor = 0;
    this.step -= 1;
    return true;
  }

  private addTimed(seconds: number, cost: number | null): boolean {
    this.time += seconds;
    this.shown += 1;
    if (cost !== null) {
      this.cost += cost;
      this.frames += 1;
    }
    if (this.time < TIMED_WINDOW || this.frames < TIMED_FRAMES) return false;
    const average = this.cost / this.frames;
    const { time, before, step } = this;
    const between = time / this.shown;
    /** What a frame may cost without making the computer hot. */
    const cool = (time / this.shown) * BUSY;
    this.time = this.frames = this.cost = this.shown = 0;
    this.before = null;
    // Phones are not good at timing their own chips, so there the frames themselves have the last word.
    if (this.phone) {
      const late = between > PHONE.tooSlow * (60 / this.limit);
      if (!late) this.lateFrom = null;
      else if (!this.pointless) {
        this.goodFor = 0;
        if (step < SHARPNESS.length - 1) {
          this.lateFrom ??= { average: between, step };
          this.step = this.best = step + 1;
          return true;
        }
        if (!this.lateFrom || between < this.lateFrom.average * WORTHWHILE) return false;
        this.pointless = true;
        this.step = this.best = this.lateFrom.step;
        this.lateFrom = null;
        return true;
      } else return false;
    }
    if (before && average >= before.average * WORTHWHILE) {
      this.pointless = true;
      this.step = this.best = before.step;
      return true;
    }
    /** What a frame should cost at another sharpness. */
    const at = (to: number): number => average * (SHARPNESS[to]! / SHARPNESS[step]!) ** 2;
    const last = SHARPNESS.length - 1;
    const tooMuch = (s: number): boolean => (s < last && at(s) > BUDGET) || (s < this.unnoticed && at(s) > cool);
    if (tooMuch(step) || average > BUDGET) {
      this.goodFor = 0;
      if (this.pointless || step === last) return false;
      this.before = { average, step };
      this.step += 1;
      while (tooMuch(this.step)) this.step += 1;
      this.best = this.step;
      return true;
    }
    const fits = step > this.best && at(step - 1) < COMFORT && (step > this.unnoticed || at(step - 1) < cool * 0.75);
    this.goodFor = fits ? this.goodFor + time : 0;
    if (this.goodFor < PATIENCE) return false;
    this.goodFor = 0;
    this.step -= 1;
    return true;
  }

  /** A new place may be easier to draw, so everything is worth another try. */
  forgive(): void {
    this.best = 0;
    this.pointless = false;
    this.lateFrom = null;
  }
}
