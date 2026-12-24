import { readSaved, save } from '../storage';

const STORAGE_KEY = 'uniting-space-graphics';

export interface GraphicsSettings {
  /** Draws half as often. */
  savePower: boolean;
  /** Draws races as simply as it can. */
  simpleRaces: boolean;
  showFrameRate: boolean;
}

const BOXES: Record<keyof GraphicsSettings, string> = { savePower: 'save-power', simpleRaces: 'simple-races', showFrameRate: 'show-frame-rate' };

/** Connects the boxes in the settings that say how the game is drawn, and says at once how they were left. */
export const bindGraphics = (onChange: (settings: GraphicsSettings) => void): void => {
  const saved = readSaved<GraphicsSettings>(STORAGE_KEY);
  const settings: GraphicsSettings = { savePower: saved.savePower === true, simpleRaces: saved.simpleRaces === true, showFrameRate: saved.showFrameRate === true };
  onChange(settings);
  for (const key of Object.keys(BOXES) as (keyof GraphicsSettings)[]) {
    const box = document.getElementById(BOXES[key]) as HTMLInputElement;
    box.checked = settings[key];
    box.addEventListener('change', () => {
      settings[key] = box.checked;
      save(STORAGE_KEY, settings);
      onChange(settings);
      // Hand the keyboard back to the ship.
      box.blur();
    });
  }
};

/** Says how many frames a second the game manages, the longest wait between two, and how sharply it is drawing. */
export class FrameRate {
  private readonly root = document.getElementById('frame-rate')!;
  private time = 0;
  private frames = 0;
  private longest = 0;

  show(on: boolean): void {
    this.root.hidden = !on;
    this.root.textContent = '';
    this.time = this.frames = this.longest = 0;
  }

  add(seconds: number, sharpness: number): void {
    if (this.root.hidden) return;
    this.time += seconds;
    this.frames += 1;
    this.longest = Math.max(this.longest, seconds);
    if (this.time < 1) return;
    this.root.textContent = `${Math.round(this.frames / this.time)} fps, longest wait ${Math.round(this.longest * 1000)} ms, picture ${Math.round(sharpness * 100)}%`;
    this.time = this.frames = this.longest = 0;
  }
}
