import type { Input } from './input';
import { DEAD_ZONE, MOUSE_DEFAULTS, type MouseSettings, SENSITIVITY, saveMouseSettings } from './steering';

const field = (id: string): HTMLInputElement => document.getElementById(id) as HTMLInputElement;

/** Connects the mouse settings in the settings panel. */
export const bindMouseControls = (input: Input): void => {
  const sensitivity = field('sensitivity');
  const deadZone = field('dead-zone');
  const invert = field('invert');
  const reset = document.getElementById('reset-mouse') as HTMLButtonElement;
  const sensitivityValue = document.getElementById('sensitivity-value')!;
  const deadZoneValue = document.getElementById('dead-zone-value')!;

  sensitivity.min = String(SENSITIVITY.min);
  sensitivity.max = String(SENSITIVITY.max);
  deadZone.min = String(DEAD_ZONE.min * 100);
  deadZone.max = String(DEAD_ZONE.max * 100);

  const show = (): void => {
    const { mouse } = input;
    sensitivity.value = String(mouse.sensitivity);
    deadZone.value = String(Math.round(mouse.deadZone * 100));
    invert.checked = mouse.invertY;
    sensitivityValue.textContent = `${mouse.sensitivity.toFixed(1)}×`;
    deadZoneValue.textContent = `${Math.round(mouse.deadZone * 100)}%`;
  };
  const change = (settings: Partial<MouseSettings>): void => {
    input.mouse = { ...input.mouse, ...settings };
    saveMouseSettings(input.mouse);
    show();
  };

  sensitivity.addEventListener('input', () => change({ sensitivity: Number(sensitivity.value) }));
  deadZone.addEventListener('input', () => change({ deadZone: Number(deadZone.value) / 100 }));
  invert.addEventListener('change', () => change({ invertY: invert.checked }));
  reset.addEventListener('click', () => {
    change(MOUSE_DEFAULTS);
    reset.blur();
  });
  // Hand the keyboard back to the ship once a setting is let go.
  for (const control of [sensitivity, deadZone, invert]) control.addEventListener('change', () => control.blur());
  show();
};
