import { readSaved, save } from '../storage';
import type { Tilt } from './tilt';
import type { TouchControls } from './touch';

const STORAGE_KEY = 'uniting-space-touch';

/** Connects the settings that only matter on a touch screen, and sets them as they were left. */
export const bindTouchSettings = (tilt: Tilt, touch: TouchControls): void => {
  const [tilts, keeps] = ['tilt', 'keep-firing'].map((id) => document.getElementById(id) as HTMLInputElement) as [HTMLInputElement, HTMLInputElement];
  const saved = readSaved<{ tilt: boolean; keepFiring: boolean }>(STORAGE_KEY);
  tilts.checked = tilt.enabled = saved.tilt !== false;
  keeps.checked = touch.keepFiring = saved.keepFiring === true;
  const change = (): void => {
    tilt.enabled = tilts.checked;
    touch.keepFiring = keeps.checked;
    save(STORAGE_KEY, { tilt: tilts.checked, keepFiring: keeps.checked });
  };
  keeps.addEventListener('change', change);
  tilts.addEventListener('change', () => {
    change();
    void tilt.listen();
  });
};
