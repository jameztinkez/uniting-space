import { HELP, type Help } from '../sim/race/help';
import { readSaved, save, savedNumber } from '../storage';
import { TILT_SENSITIVITY, type Tilt } from './tilt';
import type { TouchControls } from './touch';

const STORAGE_KEY = 'uniting-space-touch';

const field = (id: string): HTMLInputElement => document.getElementById(id) as HTMLInputElement;

/** What can be set, besides what the tilting and the buttons keep for themselves. */
export interface TouchSettings {
  raceHelp: Help;
}

/** Connects the settings that only matter on a touch screen, and sets them as they were left. */
export const bindTouchSettings = (tilt: Tilt, touch: TouchControls): TouchSettings => {
  const settings: TouchSettings = { raceHelp: 'some' };
  const [tilts, sensitivity, keeps] = [field('tilt'), field('tilt-sensitivity'), field('keep-firing')];
  const [helps, tiltsRaces] = [document.getElementById('race-help') as HTMLSelectElement, field('tilt-races')];
  const value = document.getElementById('tilt-sensitivity-value')!;
  const missing = document.getElementById('tilt-missing')!;
  const { min, max, usual } = TILT_SENSITIVITY;
  sensitivity.min = String(min);
  sensitivity.max = String(max);

  const saved = readSaved<{ tilt: boolean; tiltSensitivity: number; keepFiring: boolean; raceHelp: Help; tiltRaces: boolean }>(STORAGE_KEY);
  tilts.checked = saved.tilt !== false;
  sensitivity.value = String(savedNumber(saved.tiltSensitivity, min, max, usual));
  keeps.checked = saved.keepFiring === true;
  helps.value = HELP.find((h) => h === saved.raceHelp) ?? 'some';
  tiltsRaces.checked = saved.tiltRaces === true;

  const use = (): void => {
    tilt.enabled = tilts.checked;
    tilt.sensitivity = Number(sensitivity.value);
    touch.keepFiring = keeps.checked;
    tilt.races = tiltsRaces.checked;
    settings.raceHelp = helps.value as Help;
    value.textContent = `${tilt.sensitivity.toFixed(1)}×`;
  };
  const change = (): void => {
    use();
    save(STORAGE_KEY, { tilt: tilt.enabled, tiltSensitivity: tilt.sensitivity, keepFiring: touch.keepFiring, raceHelp: settings.raceHelp, tiltRaces: tilt.races });
  };
  sensitivity.addEventListener('input', change);
  keeps.addEventListener('change', change);
  helps.addEventListener('change', change);
  for (const box of [tilts, tiltsRaces]) box.addEventListener('change', () => {
    change();
    void tilt.listen();
  });
  tilt.onFound = (works) => {
    missing.hidden = works;
  };
  use();
  return settings;
};
