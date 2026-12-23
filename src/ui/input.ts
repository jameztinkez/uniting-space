import { clamp } from '../sim/math';
import { type Controls, NO_CONTROLS } from '../sim/ship';
import { GEAR_IDS, type GearId, gearKey } from '../sim/parts';
import { AHEAD, type Look, type MouseSettings, loadMouseSettings, lookFrom, nudge, steerFrom } from './steering';

export type Command = 'next-target' | 'autopilot' | 'help' | 'settings' | 'mute' | 'full-screen' | 'map' | 'galaxy' | 'story' | 'pause' | 'inventory' | 'display';

const LASER_KEY = 'KeyG';
const TORPEDO_KEYS = ['KeyB', 'Digit8'];
const BEAM_KEY = 'KeyN';
/** Keys that leave the autopilot in charge. */
const HANDS_OFF = new Set([LASER_KEY, ...TORPEDO_KEYS, BEAM_KEY]);

const gearFor = (code: string): GearId | null => GEAR_IDS.find((id) => `Digit${gearKey(id)}` === code) ?? null;

const HELD = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'KeyX',
  LASER_KEY, ...TORPEDO_KEYS, BEAM_KEY, 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);

/** Touch screens and some browsers have no mouse to hold. */
const canHold = (): boolean => 'requestPointerLock' in HTMLElement.prototype && window.matchMedia('(any-pointer: fine)').matches;
const middle = (): { x: number; y: number } => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 });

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
  /** Equipment keys pressed, handed over one at a time. */
  private gear: GearId[] = [];
  /** A flight key went down since the last read, so the pilot wants the controls back from the autopilot. */
  private manual = false;

  constructor(private readonly surface: HTMLElement, onCommand: (command: Command) => void) {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
      const flying = HELD.has(e.code) && !HANDS_OFF.has(e.code);
      if (!e.repeat && (flying || e.code === 'KeyZ' || e.code === 'KeyC')) this.manual = true;
      if (HELD.has(e.code)) {
        this.held.add(e.code);
        this.tapped.add(e.code);
      }
      else if (e.code === 'Space') { if (!e.repeat) { this.setMouseFlight(!this.mouseFlight); if (this.mouseFlight) this.hold(); else this.release(); } }
      else if (e.code === 'KeyZ') { if (!e.repeat) this.cut = true; }
      else if (e.code === 'KeyC') { if (!e.repeat) this.warp = true; }
      else if (e.code === 'KeyV') { if (!e.repeat) this.scan = true; }
      else if (e.code === 'KeyL') { if (!e.repeat) this.dock = true; }
      // On a button that has the focus, Enter still means that button.
      else if (e.code === 'Enter' && e.target instanceof HTMLButtonElement) return;
      else if (e.code === 'Enter' || e.code === 'NumpadEnter') { if (!e.repeat) this.challenge = true; }
      else if (e.code === 'Backspace') { if (!e.repeat) this.decline = true; }
      else if (e.code === 'Digit0') { if (!e.repeat) onCommand('display'); }
      else if (e.code === 'Digit9') { if (!e.repeat) onCommand('inventory'); }
      else if (e.code === 'Digit1') { if (!e.repeat) this.mine = true; }
      else if (gearFor(e.code)) { if (!e.repeat) this.gear.push(gearFor(e.code)!); }
      else if (e.code === 'Tab') { if (!e.repeat) this.nextLock = true; }
      else if (e.code === 'KeyT') onCommand('next-target');
      else if (e.code === 'KeyP') {
        // A flight key pressed after this one still wins, even within the same frame.
        if (!e.repeat) { this.manual = false; onCommand('autopilot'); }
      }
      else if (e.code === 'KeyM') { if (!e.repeat) onCommand('map'); }
      else if (e.code === 'KeyY') { if (!e.repeat) onCommand('story'); }
      else if (e.code === 'KeyJ') { if (!e.repeat) onCommand('galaxy'); }
      else if (e.code === 'KeyK') { if (!e.repeat) onCommand('mute'); }
      else if (e.code === 'KeyH') { if (!e.repeat) onCommand('help'); }
      else if (e.code === 'KeyU') { if (!e.repeat) onCommand('full-screen'); }
      else if (e.code === 'KeyI' || e.code === 'Pause' || e.code === 'Escape') { if (!e.repeat) onCommand('pause'); }
      else if (e.code === 'KeyO') { if (!e.repeat) onCommand('settings'); }
      else return;
      e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => {
      this.held.clear();
      this.buttons = 0;
      this.steer = { x: 0, y: 0 };
    });
    window.addEventListener('pointermove', (e) => {
      // Over a panel the mouse is pointing at something, not flying.
      const overView = this.holding || e.target === surface;
      // Pressing or releasing a second button while one is held reports as a move.
      if (this.buttons !== 0) this.press(e.buttons);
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
    document.documentElement.addEventListener('pointerleave', () => {
      if (this.holding) return;
      this.shift = { x: 0, y: 0 };
      this.seen = null;
      this.steer = { x: 0, y: 0 };
      this.pointer = null;
    });
    surface.addEventListener('pointerdown', (e) => {
      const loose = !this.holding;
      this.hold();
      // Once the mouse has been let go, the first click only takes hold of the mouse again. Where that never works, it fires.
      if (loose && this.canHoldHere && this.enabled && this.mouseFlight) return;
      this.press(e.buttons);
    });
    window.addEventListener('pointerup', () => {
      this.buttons = 0;
    });
    window.addEventListener('pointercancel', () => {
      this.buttons = 0;
    });
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Asks the browser to keep the mouse in the game. It only agrees right after a click or key press. */
  hold(): void {
    if (this.holding || !this.enabled || !this.mouseFlight || !canHold()) return;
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
    this.centre();
  }

  /** Puts the aiming circle back in the middle, so the ship flies straight on until the mouse moves again. */
  centre(): void {
    if (!this.mouseFlight || !this.pointer) return;
    this.pointer = middle();
    if (!this.holding && this.seen) this.shift = { x: this.pointer.x - this.seen.x, y: this.pointer.y - this.seen.y };
    this.aimShip();
  }

  private aimShip(): void {
    const { pointer } = this;
    this.steer = this.mouseFlight && pointer
      ? steerFrom(pointer.x, pointer.y, window.innerWidth, window.innerHeight, this.mouse)
      : { x: 0, y: 0 };
  }

  /** Stops flying, for a screen that needs the mouse and keyboard. */
  pause(): void {
    this.release();
    this.enabled = false;
    this.held.clear();
    this.tapped.clear();
    this.gear = [];
    this.buttons = this.clicked = 0;
    this.steer = { x: 0, y: 0 };
    this.pointer = null;
  }

  /** Drops anything pressed but not yet acted on. Keys still held stay held. */
  forget(): void {
    this.take();
    this.gear = [];
  }

  /** Reads the controls. One-shot presses are handed over once, then forgotten. */
  take(): Controls {
    if (!this.enabled) return NO_CONTROLS;
    const buttons = this.buttons | this.clicked;
    this.clicked = 0;
    const axis = (plus: string, minus: string): number =>
      (this.held.has(plus) ? 1 : 0) - (this.held.has(minus) ? 1 : 0);
    const controls: Controls = {
      yaw: clamp(this.steer.x + axis('ArrowRight', 'ArrowLeft'), -1, 1),
      pitch: clamp(this.steer.y + axis('ArrowUp', 'ArrowDown'), -1, 1),
      roll: axis('KeyE', 'KeyQ'),
      strafeX: axis('KeyD', 'KeyA'),
      strafeY: axis('KeyR', 'KeyF'),
      throttleChange: axis('KeyW', 'KeyS'),
      thruster: this.held.has('ShiftLeft') || this.held.has('ShiftRight'),
      brake: this.held.has('KeyX'),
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
