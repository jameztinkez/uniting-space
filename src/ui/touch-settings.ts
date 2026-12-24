import { readSaved, save, savedNumber } from '../storage';
import { TILT_SENSITIVITY, type Tilt } from './tilt';
import type { TouchControls } from './touch';

const STORAGE_KEY = 'uniting-space-touch';

const field = (id: string): HTMLInputElement => document.getElementById(id) as HTMLInputElement;

/** Connects the settings that only matter on a touch screen, and sets them as they were left. */
export const bindTouchSettings = (tilt: Tilt, touch: TouchControls): void => {
  const [tilts, sensitivity, keeps] = [field('tilt'), field('tilt-sensitivity'), field('keep-firing')];
  const value = document.getElementById('tilt-sensitivity-value')!;
  const missing = document.getElementById('tilt-missing')!;
  const { min, max, usual } = TILT_SENSITIVITY;
  sensitivity.min = String(min);
  sensitivity.max = String(max);

  const saved = readSaved<{ tilt: boolean; tiltSensitivity: number; keepFiring: boolean }>(STORAGE_KEY);
  tilts.checked = saved.tilt !== false;
  sensitivity.value = String(savedNumber(saved.tiltSensitivity, min, max, usual));
  keeps.checked = saved.keepFiring === true;

  const use = (): void => {
    tilt.enabled = tilts.checked;
    tilt.sensitivity = Number(sensitivity.value);
    touch.keepFiring = keeps.checked;
    value.textContent = `${tilt.sensitivity.toFixed(1)}×`;
  };
  const change = (): void => {
    use();
    save(STORAGE_KEY, { tilt: tilt.enabled, tiltSensitivity: tilt.sensitivity, keepFiring: touch.keepFiring });
  };
  sensitivity.addEventListener('input', change);
  keeps.addEventListener('change', change);
  tilts.addEventListener('change', () => {
    change();
    void tilt.listen();
  });
  tilt.onFound = (works) => {
    missing.hidden = works;
  };
  use();
};
