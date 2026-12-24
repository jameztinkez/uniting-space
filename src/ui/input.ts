import { clamp } from '../sim/math';
import { type Controls, NO_CONTROLS } from '../sim/ship';
import { GEAR_IDS, type GearId, gearKey } from '../sim/parts';
import { heard, keysNow } from './keys';
import { AHEAD, CURVE, type Look, type MouseSettings, STILL, laterOf, loadMouseSettings, lookFrom, nudge, steerFrom, stir, thumbSteer, wasMeant } from './steering';
import { Tilt } from './tilt';

export type Command = 'next-target' | 'autopilot' | 'help' | 'settings' | 'mute' | 'music' | 'full-screen' | 'map' | 'galaxy' | 'journal' | 'story' | 'pause' | 'inventory' | 'display';

const LASER_KEY = 'KeyG';
const TORPEDO_KEYS = ['KeyB', 'Digit8'];
const BEAM_KEY = 'KeyN';
/** Keys that leave the autopilot in charge. */
const HANDS_OFF = new Set([LASER_KEY, ...TORPEDO_KEYS, BEAM_KEY]);

const gearFor = (code: string): GearId | null => GEAR_IDS.find((id) => `Digit${gearKey(id)}` === code) ?? null;

/** What steers a race from the keyboard. */
const STEERS = ['ArrowLeft', 'ArrowRight'];

const HELD = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'KeyX',
  LASER_KEY, ...TORPEDO_KEYS, BEAM_KEY, 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);

/** Touch screens and some browsers have no mouse to hold. */
const canHold = (): boolean => 'requestPointerLock' in HTMLElement.prototype && window.matchMedia('(any-pointer: fine)').matches;
const middle = (): { x: number; y: number } => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 });

/** A finger that lifts again this soon, in milliseconds, having moved no further than this, in pixels, was a tap. */
const TAP = { time: 350, slip: 10 };

/** Turns keyboard and mouse into ship controls. */
export class Input {
  /** Where the mouse is steering, -1 to 1 on each axis with y pointing up. */
  steer = { x: 0, y: 0 };
  mouseFlight = true;
  mouse: MouseSettings = loadMouseSettings();
  /** Mouse position in pixels, or null when it is not over the view. Weapons fire towards it. */
  pointer: { x: number; y: number } | null = null;
  /** Where the pilot is looking while the autopilot flies. */
  look: Look = AHEAD;
  /** True while the mouse looks around instead of steering. */
  looking = false;
  /** Ignores flight input until the player starts. */
  enabled = false;
  /** True while the pilot is using a touch screen, until they pick up a mouse or keyboard again. */
  touch = false;
  /** True during a race, where some keys mean something else. */
  racing = false;
  /** True once the pilot steers a race with the keys. Knocking the mouse then does nothing, until it is moved on purpose. */
  private byKeys = false;
  private stirred = STILL;
  readonly tilt = new Tilt();
  /** Called when the pilot taps something in the view. */
  onTap: (x: number, y: number) => void = () => {};
  /** The finger that steers: where it steers from, where it is, and whether it has moved enough to count. */
  private thumb: { id: number; from: { x: number; y: number }; at: { x: number; y: number }; since: number; moved: boolean } | null = null;
  /** A throttle picked on the slider, until it is read. */
  private slid: number | null = null;
  /** True while the slider is in reverse. */
  reversing = false;

  /** True while the browser keeps the mouse inside the game. `pointer` is then where it would be. */
  holding = false;
  /** Set while handing the mouse back on purpose. */
  private lettingGo = false;
  /** Whether this browser has ever agreed to it. */
  private canHoldHere = false;

  /** Where the mouse really is over the view, and how far `pointer` has been moved from it. Unused while holding it. */
  private seen: { x: number; y: number } | null = null;
  private shift = { x: 0, y: 0 };

  private readonly held = new Set<string>();
  /** What each key that is down stands for. Two keys can stand for the same thing. */
  private readonly down = new Map<string, string>();
  /** Keys pressed since the last read, so even the quickest tap counts once. */
  private readonly tapped = new Set<string>();
  /** Mouse buttons held since a press that began on the view: 1 is left, 2 is right, 3 is both. */
  private buttons = 0;
  /** Buttons pressed since the last read, so even the quickest click fires once. */
  private clicked = 0;
  private cut = false;
  private warp = false;
  private scan = false;
  private nextLock = false;
  private mine = false;
  private dock = false;
  private challenge = false;
  private decline = false;
  /** Racing equipment slots pressed, from 0, handed over one at a time. */
  private slots: number[] = [];
  /** Equipment keys pressed, handed over one at a time. */
  private gear: GearId[] = [];
  /** A flight key went down since the last read, so the pilot wants the controls back from the autopilot. */
  private manual = false;

  constructor(private readonly surface: HTMLElement, private readonly onCommand: (command: Command) => void) {
    window.addEventListener('keydown', (e) => {
      // Ctrl belongs to the browser, unless the pilot uses that one for something here.
      // In a race it fires things, and the browser has no use for it with an arrow.
      const ownCtrl = e.code.startsWith('Control') || this.ctrlDown || (this.racing && /^(Arrow|Shift|Space|Backquote|IntlBackslash)/.test(e.code));
      if (!this.enabled || (e.ctrlKey && !ownCtrl) || e.metaKey || e.altKey) return;
      // On a button that has the focus, Enter still means that button.
      if (e.code === 'Enter' && e.target instanceof HTMLButtonElement) return;
      const code = heard(keysNow(), e.code, this.racing);
      if (!code || !this.keyDown(code, e.repeat)) return;
      this.down.set(e.code, code);
      this.useTouch(false);
      e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      // A Mac never says that a key came up while Cmd was down, and it would steer for ever.
      if (e.code.startsWith('Meta')) this.letGo();
      const code = this.down.get(e.code);
      this.down.delete(e.code);
      if (code && ![...this.down.values()].includes(code)) this.keyUp(code);
    });
    window.addEventListener('blur', () => {
      this.letGo();
      this.buttons = 0;
      this.steer = { x: 0, y: 0 };
    });
    // On a phone or tablet the touch controls are there from the start. Elsewhere they wait for a finger.
    if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) this.useTouch(true);
    window.addEventListener('click', (e) => {
      if ((e as PointerEvent).pointerType === 'touch') this.useTouch(true);
    }, { capture: true });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return this.slideThumb(e);
      if (e.pointerType === 'mouse') this.useTouch(false);
      // Over a panel the mouse is pointing at something, not flying.
      const overView = this.holding || e.target === surface;
      // Pressing or releasing a second button while one is held reports as a move.
      if (this.buttons !== 0) this.press(e.buttons);
      if (this.racing && this.byKeys && !this.wakes(e)) {
        if (!this.holding) this.seen = overView ? { x: e.clientX, y: e.clientY } : null;
        this.centre();
        return;
      }
      if (this.looking && this.mouseFlight) {
        if (!this.holding) this.seen = overView ? { x: e.clientX, y: e.clientY } : null;
        if (overView) this.look = lookFrom(this.look, e.movementX, e.movementY, window.innerHeight, this.mouse);
        this.pointer = middle();
        this.centre();
        return;
      }
      if (this.holding) this.pointer = nudge(this.pointer ?? middle(), e.movementX, e.movementY, window.innerWidth, window.innerHeight);
      else {
        this.seen = overView ? { x: e.clientX, y: e.clientY } : null;
        this.pointer = this.seen && nudge(this.seen, this.shift.x, this.shift.y, window.innerWidth, window.innerHeight);
      }
      this.aimShip();
    });
    document.addEventListener('pointerlockchange', () => {
      this.holding = document.pointerLockElement === surface;
      this.canHoldHere ||= this.holding;
      this.shift = { x: 0, y: 0 };
      // The ship should not keep turning once the mouse is let go.
      if (!this.holding) this.pointer = null;
      else this.pointer ??= middle();
      this.aimShip();
      if (this.holding) {
        // The browser can take a moment to agree, and by then a menu may be open.
        if (!this.enabled) this.release();
        return;
      }
      // Nobody asked for the mouse back, so it was Escape or another window. Either way, nobody is flying.
      if (!this.lettingGo && this.enabled) onCommand('pause');
      this.lettingGo = false;
    });
    document.documentElement.addEventListener('pointerleave', (e) => {
      if (this.holding || e.pointerType === 'touch') return;
      this.shift = { x: 0, y: 0 };
      this.seen = null;
      this.steer = { x: 0, y: 0 };
      this.pointer = null;
    });
    surface.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return this.putThumb(e);
      const loose = !this.holding;
      this.hold();
      // Once the mouse has been let go, the first click only takes hold of the mouse again. Where that never works, it fires.
      if (loose && this.canHoldHere && this.enabled && this.mouseFlight) return;
      this.press(e.buttons);
    });
    window.addEventListener('pointerup', (e) => {
      this.buttons = 0;
      this.liftThumb(e, true);
    });
    window.addEventListener('pointercancel', (e) => {
      this.buttons = 0;
      this.liftThumb(e, false);
    });
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** True while the pilot holds a Ctrl key that does something here. */
  get ctrlDown(): boolean {
    return this.down.has('ControlLeft') || this.down.has('ControlRight');
  }

  /** Presses a key, or a button on the glass that stands for one. False if it means nothing here. */
  keyDown(code: string, repeat = false): boolean {
    if (!this.enabled) return false;
    if (this.racing && STEERS.includes(code)) this.steerByKeys();
    if (this.racing && /^Digit[1-4]$/.test(code)) {
      if (!repeat) this.slots.push(Number(code.at(-1)) - 1);
      return true;
    }
    const flying = HELD.has(code) && !HANDS_OFF.has(code);
    if (!repeat && (flying || code === 'KeyZ' || code === 'KeyC')) this.manual = true;
    // The slider would otherwise still be braking.
    if (['KeyC', 'KeyP', 'ShiftLeft'].includes(code)) this.reversing = false;
    if (HELD.has(code)) {
      // The latest goes last.
      if (!repeat) this.held.delete(code);
      this.held.add(code);
      this.tapped.add(code);
    }
    else if (code === 'Space') { if (!repeat) { this.setMouseFlight(!this.mouseFlight); if (this.mouseFlight) this.hold(); else this.release(); } }
    else if (code === 'KeyZ') { if (!repeat) this.cut = true; }
    else if (code === 'KeyC') { if (!repeat) this.warp = true; }
    else if (code === 'KeyV') { if (!repeat) this.scan = true; }
    else if (code === 'KeyL') { if (!repeat) this.dock = true; }
    else if (code === 'Enter' || code === 'NumpadEnter') { if (!repeat) this.challenge = true; }
    else if (code === 'Backspace') { if (!repeat) this.decline = true; }
    else if (code === 'Digit0') { if (!repeat) this.onCommand('display'); }
    else if (code === 'Digit9') { if (!repeat) this.onCommand('inventory'); }
    else if (code === 'Digit1') { if (!repeat) this.mine = true; }
    else if (gearFor(code)) { if (!repeat) this.gear.push(gearFor(code)!); }
    else if (code === 'Tab') { if (!repeat) this.nextLock = true; }
    else if (code === 'KeyT') this.onCommand('next-target');
    else if (code === 'KeyP') {
      // A flight key pressed after this one still wins, even within the same frame.
      if (!repeat) { this.manual = false; this.onCommand('autopilot'); }
    }
    else if (code === 'KeyM') { if (!repeat) this.onCommand('map'); }
    else if (code === 'KeyY') { if (!repeat) this.onCommand('story'); }
    else if (code === 'KeyJ') { if (!repeat) this.onCommand('galaxy'); }
    else if (code === 'Comma') { if (!repeat) this.onCommand('journal'); }
    else if (code === 'KeyK') { if (!repeat) this.onCommand('mute'); }
    else if (code === 'Semicolon') { if (!repeat) this.onCommand('music'); }
    else if (code === 'KeyH') { if (!repeat) this.onCommand('help'); }
    else if (code === 'KeyU') { if (!repeat) this.onCommand('full-screen'); }
    else if (code === 'KeyI' || code === 'Pause' || code === 'Escape') { if (!repeat) this.onCommand('pause'); }
    else if (code === 'KeyO') { if (!repeat) this.onCommand('settings'); }
    else return false;
    return true;
  }

  keyUp(code: string): void {
    this.held.delete(code);
  }

  private letGo(): void {
    this.held.clear();
    this.down.clear();
  }

  isDown(code: string): boolean {
    return this.held.has(code);
  }

  /** Lets go of the mouse steering, so that only the keys count. */
  private steerByKeys(): void {
    this.stirred = STILL;
    if (this.byKeys) return;
    this.byKeys = true;
    this.centre();
  }

  /** Whether this movement of the mouse was meant to steer. Never while a key is steering. */
  private wakes(e: PointerEvent): boolean {
    this.stirred = STEERS.some((key) => this.held.has(key)) ? STILL : stir(this.stirred, e.movementX, e.movementY, e.timeStamp);
    this.byKeys = !wasMeant(this.stirred);
    return !this.byKeys;
  }

  /** Moves the speed slider: 0 to 1 is forward, and anything less is reverse. */
  slideTo(at: number): void {
    if (!this.enabled) return;
    this.manual = true;
    this.reversing = at < 0;
    this.slid = Math.max(0, at);
  }

  /** Shows the touch controls, or puts them away again. */
  useTouch(on: boolean): void {
    if (this.touch === on) return;
    this.touch = on;
    document.body.classList.toggle('touch', on);
    this.held.clear();
    this.thumb = null;
    this.reversing = false;
    this.pointer = null;
    this.steer = { x: 0, y: 0 };
    if (!on) return;
    this.mouseFlight = true;
    this.release();
  }

  private putThumb(e: PointerEvent): void {
    this.useTouch(true);
    if (!this.enabled || this.thumb) return;
    const at = { x: e.clientX, y: e.clientY };
    this.thumb = { id: e.pointerId, from: at, at, since: e.timeStamp, moved: false };
  }

  private slideThumb(e: PointerEvent): void {
    const { thumb } = this;
    if (!thumb || thumb.id !== e.pointerId) return;
    const last = thumb.at;
    const at = { x: e.clientX, y: e.clientY };
    if (!thumb.moved && Math.hypot(at.x - thumb.from.x, at.y - thumb.from.y) <= TAP.slip) return;
    thumb.moved = true;
    thumb.at = at;
    if (this.looking) {
      this.look = lookFrom(this.look, at.x - last.x, at.y - last.y, window.innerHeight, this.mouse);
      thumb.from = at;
      return;
    }
    const { from, pointer } = thumbSteer(thumb.from, at, window.innerWidth, window.innerHeight, this.racing);
    thumb.from = from;
    this.pointer = pointer;
    this.aimShip();
  }

  /** With no thumb on the glass, the ship flies straight on. */
  private liftThumb(e: PointerEvent, onPurpose: boolean): void {
    const { thumb } = this;
    if (!thumb || thumb.id !== e.pointerId) return;
    this.thumb = null;
    this.pointer = null;
    this.aimShip();
    if (onPurpose && !thumb.moved && e.timeStamp - thumb.since < TAP.time) this.onTap(e.clientX, e.clientY);
  }

  /** Asks the browser to keep the mouse in the game. It only agrees right after a click or key press. */
  hold(): void {
    if (this.holding || !this.enabled || !this.mouseFlight || this.touch || !canHold()) return;
    // Refused for a second after Escape, for instance. Steering then works as it does without.
    void Promise.resolve(this.surface.requestPointerLock()).catch(() => {});
  }

  /** Hands the mouse back, for menus and panels. */
  release(): void {
    if (!this.holding) return;
    this.lettingGo = true;
    document.exitPointerLock();
  }

  /** Lets the mouse look around while something else flies, or gives it back the steering, facing ahead. */
  lookAround(on: boolean): void {
    if (this.looking === on) return;
    this.looking = on;
    this.look = AHEAD;
    if (on) this.reversing = false;
    this.centre();
  }

  /** Puts the aiming circle back in the middle, so the ship flies straight on until the mouse moves again. */
  centre(): void {
    // The thumb steers from where it is now, too.
    if (this.thumb) this.thumb.from = this.thumb.at;
    if (!this.mouseFlight || !this.pointer) return;
    this.pointer = middle();
    if (!this.holding && this.seen) this.shift = { x: this.pointer.x - this.seen.x, y: this.pointer.y - this.seen.y };
    this.aimShip();
  }

  private aimShip(): void {
    const { pointer } = this;
    this.steer = this.mouseFlight && pointer
      ? steerFrom(pointer.x, pointer.y, window.innerWidth, window.innerHeight, this.mouse, this.racing && this.touch ? CURVE.racing : CURVE.flying)
      : { x: 0, y: 0 };
  }

  /** Stops flying, for a screen that needs the mouse and keyboard. */
  pause(): void {
    this.release();
    this.enabled = false;
    this.held.clear();
    this.tapped.clear();
    this.thumb = null;
    this.reversing = false;
    this.gear = [];
    this.buttons = this.clicked = 0;
    this.steer = { x: 0, y: 0 };
    this.pointer = null;
  }

  /** Drops anything pressed but not yet acted on. Keys still held stay held. */
  forget(): void {
    this.byKeys = false;
    this.take();
    this.gear = [];
    this.slots = [];
  }

  /** The next racing equipment slot that was pressed, from 0. */
  takeSlot(): number | null {
    return this.slots.shift() ?? null;
  }

  /** Reads the controls. One-shot presses are handed over once, then forgotten. */
  take(): Controls {
    if (!this.enabled) return NO_CONTROLS;
    const buttons = this.buttons | this.clicked;
    this.clicked = 0;
    const axis = (plus: string, minus: string): number =>
      (this.racing ? laterOf(this.held, plus, minus) : (this.held.has(plus) ? 1 : 0) - (this.held.has(minus) ? 1 : 0));
    const slide = this.touch ? this.tilt.follow(this.racing) : { x: 0, y: 0 };
    const controls: Controls = {
      yaw: clamp(this.steer.x + axis('ArrowRight', 'ArrowLeft'), -1, 1),
      pitch: clamp(this.steer.y + axis('ArrowUp', 'ArrowDown'), -1, 1),
      roll: axis('KeyE', 'KeyQ'),
      strafeX: clamp(axis('KeyD', 'KeyA') + slide.x, -1, 1),
      strafeY: clamp(axis('KeyR', 'KeyF') + slide.y, -1, 1),
      throttleChange: axis('KeyW', 'KeyS'),
      thruster: this.held.has('ShiftLeft') || this.held.has('ShiftRight'),
      throttleTo: this.slid,
      brake: this.held.has('KeyX') || this.reversing,
      toggleEngineCut: this.cut,
      toggleWarp: this.warp,
      scan: this.scan,
      nextLock: this.nextLock,
      fireLaser: (buttons & 1) !== 0 || this.tapped.has(LASER_KEY) || this.held.has(LASER_KEY),
      fireTorpedo: (buttons & 2) !== 0 || TORPEDO_KEYS.some((key) => this.tapped.has(key) || this.held.has(key)),
      dropMine: this.mine,
      useBeam: this.held.has(BEAM_KEY),
      dock: this.dock,
      challenge: this.challenge,
      decline: this.decline,
      useGear: this.gear.shift() ?? null,
      autopilot: null,
      manual: this.manual,
      aim: null,
    };
    this.cut = this.warp = this.scan = this.nextLock = this.dock = this.challenge = this.decline = this.mine = this.manual = false;
    this.slid = null;
    this.tapped.clear();
    return controls;
  }

  private press(buttons: number): void {
    this.buttons = buttons;
    this.clicked |= buttons;
  }

  private setMouseFlight(on: boolean): void {
    this.mouseFlight = on;
    // With steering off the real pointer shows, so aim where that is.
    this.shift = { x: 0, y: 0 };
    if (!this.holding) this.pointer = this.seen;
    if (!on) this.steer = { x: 0, y: 0 };
  }
}
