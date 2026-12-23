import { readSaved, save } from '../storage';
import type { Tilt } from './tilt';

const STORAGE_KEY = 'uniting-space-touch';

/** Connects the tilt box in the settings, and sets it as it was left. */
export const bindTilt = (tilt: Tilt): void => {
  const box = document.getElementById('tilt') as HTMLInputElement;
  box.checked = tilt.enabled = readSaved<{ tilt: boolean }>(STORAGE_KEY).tilt !== false;
  box.addEventListener('change', () => {
    tilt.enabled = box.checked;
    save(STORAGE_KEY, { tilt: box.checked });
    void tilt.listen();
  });
};
