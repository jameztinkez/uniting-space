import { clamp } from '../sim/math';
import { type Controls, NO_CONTROLS } from '../sim/ship';

export type Command = 'next-target' | 'help' | 'mute';

const LASER_KEY = 'KeyG';
const TORPEDO_KEY = 'KeyB';

const HELD = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'KeyX',
  LASER_KEY, TORPEDO_KEY, 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);
const DEAD_ZONE = 0.07;

/** Turns keyboard and mouse into ship controls. */
export class Input {
  /** Where the mouse is steering, -1 to 1 on each axis with y pointing up. */
  steer = { x: 0, y: 0 };
  mouseFlight = true;
  /** Mouse position in pixels, or null when it is not over the view. Weapons fire towards it. */
  pointer: { x: number; y: number } | null = null;
  /** Ignores flight input until the player starts. */
  enabled = false;

  private readonly held = new Set<string>();
  /** Mouse buttons held since a press that began on the view: 1 is left, 2 is right, 3 is both. */
  private buttons = 0;
  /** Buttons pressed since the last read, so even the quickest click fires once. */
  private clicked = 0;
  private cut = false;
  private warp = false;
  private scan = false;
  private nextLock = false;

  constructor(surface: HTMLElement, onCommand: (command: Command) => void) {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
      if (HELD.has(e.code)) this.held.add(e.code);
      else if (e.code === 'Space') { if (!e.repeat) this.setMouseFlight(!this.mouseFlight); }
      else if (e.code === 'KeyZ') { if (!e.repeat) this.cut = true; }
      else if (e.code === 'KeyC') { if (!e.repeat) this.warp = true; }
      else if (e.code === 'KeyV') { if (!e.repeat) this.scan = true; }
      else if (e.code === 'Tab') { if (!e.repeat) this.nextLock = true; }
      else if (e.code === 'KeyT') onCommand('next-target');
      else if (e.code === 'KeyM') { if (!e.repeat) onCommand('mute'); }
      else if (e.code === 'KeyH') { if (!e.repeat) onCommand('help'); }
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
      const overView = e.target === surface;
      // Pressing or releasing a second button while one is held reports as a move.
      if (this.buttons !== 0) this.press(e.buttons);
      this.pointer = overView ? { x: e.clientX, y: e.clientY } : null;
      this.steer = this.mouseFlight && overView ? steerFrom(e.clientX, e.clientY) : { x: 0, y: 0 };
    });
    document.documentElement.addEventListener('pointerleave', () => {
      this.steer = { x: 0, y: 0 };
      this.pointer = null;
    });
    surface.addEventListener('pointerdown', (e) => this.press(e.buttons));
    window.addEventListener('pointerup', () => {
      this.buttons = 0;
    });
    window.addEventListener('pointercancel', () => {
      this.buttons = 0;
    });
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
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
      fireLaser: (buttons & 1) !== 0 || this.held.has(LASER_KEY),
      fireTorpedo: (buttons & 2) !== 0 || this.held.has(TORPEDO_KEY),
      aim: null,
    };
    this.cut = this.warp = this.scan = this.nextLock = false;
    return controls;
  }

  private press(buttons: number): void {
    this.buttons = buttons;
    this.clicked |= buttons;
  }

  private setMouseFlight(on: boolean): void {
    this.mouseFlight = on;
    if (!on) this.steer = { x: 0, y: 0 };
  }
}

const steerFrom = (x: number, y: number): { x: number; y: number } => {
  const reach = Math.min(window.innerWidth, window.innerHeight) * 0.38;
  const dx = (x - window.innerWidth / 2) / reach;
  const dy = (window.innerHeight / 2 - y) / reach;
  const pull = Math.hypot(dx, dy);
  if (pull < DEAD_ZONE) return { x: 0, y: 0 };
  // Gentle near the centre for aiming, full strength at the rim.
  const strength = Math.min(1, (pull - DEAD_ZONE) / (1 - DEAD_ZONE)) ** 1.4;
  return { x: (dx / pull) * strength, y: (dy / pull) * strength };
};
