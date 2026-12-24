import type { World } from '../sim/world';
import { length } from '../sim/math';
import { write } from './dom';
import type { Input } from './input';
import { press } from './keys';

/** On the speed slider, how much of it is for going forward. The rest, at the bottom, is reverse. */
const FORWARD = 0.8;
/** A thumb this close to the stop line means stop. */
const NOTCH = 0.05;

/** A thumb that moves less than this many pixels on the slider is tapping it. */
const TAP = 8;
/** How fast to go when the slider is tapped before the ship has been anywhere. */
const CRUISE = 0.5;

/** What a place on the slider means, from 0 at the bottom to 1 at the top: 0 to 1 is forward, and -1 is reverse. */
export const speedAt = (height: number): number => {
  const line = 1 - FORWARD;
  if (height < line - NOTCH) return -1;
  return Math.min(1, Math.max(0, (height - line - NOTCH) / (FORWARD - NOTCH * 2)));
};

/** Where on the slider a speed belongs. */
export const heightOf = (throttle: number, reversing: boolean): number => (reversing ? (1 - FORWARD) / 2 : 1 - FORWARD + (throttle === 0 ? 0 : NOTCH + throttle * (FORWARD - NOTCH * 2)));

/** What a tap on the slider does, with speeds as `speedAt` gives them: stop, or carry on at the last speed. */
export const tapSpeed = (now: number, last: number): number => (now === 0 ? last : 0);

/** True while the pilot is using a touch screen. */
export const onTouch = (): boolean => document.body.classList.contains('touch');

/** Rewords what the game says about a key for a pilot who has buttons instead. */
export const withoutKeys = (text: string): string => text.replace('Press V', onTouch() ? 'Scan' : `Press ${press('KeyV')}`);

const el = (id: string): HTMLElement => document.getElementById(id)!;

/** The buttons on the glass. Each one stands for a key, so it does just what that key does. */
export class TouchControls {
  /** Whether a tap on the laser button keeps them firing until the next tap. Otherwise they fire while it is held. */
  keepFiring = false;
  /** Which key each finger is holding down. */
  private readonly fingers = new Map<number, string>();
  /** Where the thumb came down on the slider, and whether it has moved enough to be dragging it. */
  private grip: { y: number; drags: boolean } | null = null;
  /** How fast the ship is set to go, and the last speed that was not a stop. */
  private speed = 0;
  private lastSpeed = CRUISE;
  private warping = false;
  private readonly lever = el('lever');
  private readonly knob = el('knob');
  private readonly goal = el('goal');

  constructor(private readonly input: Input) {
    for (const button of document.querySelectorAll<HTMLElement>(':is(#touch, #race) [data-key]')) this.asKey(button, button.dataset.key!);
    el('fire').addEventListener('pointerdown', (e) => {
      if (!this.keepFiring) this.press('KeyG', e.pointerId);
      else if (input.isDown('KeyG')) input.keyUp('KeyG');
      else input.keyDown('KeyG');
    });
    const lift = (e: PointerEvent): void => {
      const code = this.fingers.get(e.pointerId);
      this.fingers.delete(e.pointerId);
      if (code && ![...this.fingers.values()].includes(code)) input.keyUp(code);
    };
    // The button may be gone by the time the finger lifts, so listen everywhere.
    window.addEventListener('pointerup', lift);
    window.addEventListener('pointercancel', lift);
    const slide = (e: PointerEvent): void => {
      const { top, height } = this.lever.getBoundingClientRect();
      input.slideTo(speedAt(1 - (e.clientY - top) / height));
    };
    this.lever.addEventListener('pointerdown', (e) => {
      if (this.grip) return;
      this.lever.setPointerCapture(e.pointerId);
      this.grip = { y: e.clientY, drags: false };
    });
    this.lever.addEventListener('pointermove', (e) => {
      const { grip } = this;
      if (!grip || !this.lever.hasPointerCapture(e.pointerId)) return;
      grip.drags ||= Math.abs(e.clientY - grip.y) >= TAP;
      if (grip.drags) slide(e);
    });
    this.lever.addEventListener('pointerup', (e) => {
      if (this.grip && !this.grip.drags && this.lever.hasPointerCapture(e.pointerId)) this.tapLever();
    });
    // This comes after a lift, and also when the browser takes the finger away.
    this.lever.addEventListener('lostpointercapture', () => (this.grip = null));
    // Whatever the ship says sits just above the equipment, however tall that is.
    const gear = el('gadgets');
    new ResizeObserver(() => document.body.style.setProperty('--gear-height', `${gear.offsetHeight}px`)).observe(gear);
    // Holding a button down is not a request for a menu.
    for (const id of ['hud', 'race']) el(id).addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Makes a button press a key for as long as a finger is on it. */
  asKey(button: HTMLElement, code: string): void {
    button.addEventListener('pointerdown', (e) => this.press(code, e.pointerId));
  }

  /** Switches off lasers that a tap left firing. A finger still on the button knows what it is doing. */
  ceaseFire(): void {
    if (this.input.touch && this.keepFiring) this.input.keyUp('KeyG');
  }

  private tapLever(): void {
    const { input } = this;
    // Stopping at warp means coming out of it.
    if (this.warping) {
      input.keyDown('KeyC');
      input.keyUp('KeyC');
    }
    input.slideTo(this.warping ? 0 : tapSpeed(this.speed, this.lastSpeed));
  }

  private press(code: string, finger: number): void {
    if (this.input.keyDown(code)) this.fingers.set(finger, code);
  }

  /** `target` is what the autopilot would fly to. */
  update(world: World, target: string | null): void {
    const { input } = this;
    if (!input.touch) return;
    const { ship, stats, arms } = world;
    this.speed = input.reversing ? -1 : ship.throttle;
    this.warping = ship.drive !== 'normal';
    // Neither the autopilot's speeds nor those a thumb passes through on the way to a stop are ones to go back to.
    if (this.speed !== 0 && !this.warping && !world.autopilot && !this.grip) this.lastSpeed = this.speed;
    this.knob.style.bottom = `${heightOf(ship.throttle, input.reversing) * 100}%`;
    this.lever.classList.toggle('back', input.reversing);
    write(this.knob, Math.round(length(ship.velocity)).toLocaleString('en-GB'));
    this.light('fire', input.isDown('KeyG'), arms.power / stats.weaponPower);
    write(el('fire'), this.keepFiring && input.isDown('KeyG') ? 'Lasers on' : 'Lasers');
    this.light('boost', ship.thrusterActive, ship.thrusterEnergy / stats.thrusterCapacity);
    this.light('next-enemy', world.lock !== null);
    this.light('torpedo', false);
    write(el('torpedo'), `Torpedo ${arms.torpedoes}`);
    el('torpedo').classList.toggle('spent', arms.torpedoes === 0);
    this.light('warp', ship.drive === 'warp', ship.drive === 'charging' ? ship.warpCharge : 0);
    write(el('warp'), ship.drive === 'normal' ? 'Warp' : 'Stop warp');
    el('warp').classList.toggle('spent', ship.drive === 'normal' && !world.ground && (world.gravitySource !== null || world.jammed > 0));
    this.light('cut', ship.engineCut);
    write(el('cut'), ship.engineCut ? 'Start engine' : 'Cut engine');
    this.goal.hidden = target === null && world.autopilot === null;
    write(el('goal-name'), target ?? '');
    write(el('goal-action'), world.autopilot ? 'Stop autopilot' : 'Fly there');
    this.goal.classList.toggle('lit', world.autopilot !== null);
    if (input.pointer) el('drag-hint').hidden = true;
  }

  /** Shows whether something is on, and how full it is. */
  private light(id: string, on: boolean, full = 0): void {
    const button = el(id);
    button.classList.toggle('lit', on);
    const fill = `${Math.round(full * 50) * 2}%`;
    if (button.style.getPropertyValue('--full') !== fill) button.style.setProperty('--full', fill);
  }
}
