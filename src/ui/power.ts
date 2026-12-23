import { readSaved, save } from '../storage';

const STORAGE_KEY = 'uniting-space-graphics';

/** Connects the power saving box in the settings, and says at once how it was left. */
export const bindPowerSaving = (onChange: (saving: boolean) => void): void => {
  const box = document.getElementById('save-power') as HTMLInputElement;
  box.checked = readSaved<{ savePower: boolean }>(STORAGE_KEY).savePower === true;
  onChange(box.checked);
  box.addEventListener('change', () => {
    save(STORAGE_KEY, { savePower: box.checked });
    onChange(box.checked);
    // Hand the keyboard back to the ship.
    box.blur();
  });
};
