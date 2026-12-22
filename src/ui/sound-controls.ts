import type { Sound } from '../audio/sound';

/** Connects the volume slider and the mute label. Returns the action for the mute key. */
export const bindSoundControls = (sound: Sound): (() => void) => {
  const slider = document.getElementById('volume') as HTMLInputElement;
  const value = document.getElementById('volume-value')!;
  const state = document.getElementById('sound-state')!;
  const show = (): void => {
    slider.value = String(Math.round(sound.settings.volume * 100));
    value.textContent = sound.settings.muted ? 'muted' : `${slider.value}%`;
    state.textContent = sound.settings.muted ? 'sound off' : 'sound on';
  };
  slider.addEventListener('input', () => {
    sound.change({ volume: Number(slider.value) / 100, muted: false });
    show();
  });
  // Hand the keyboard back to the ship once the slider is let go.
  slider.addEventListener('change', () => slider.blur());
  show();
  return () => {
    sound.change({ muted: !sound.settings.muted });
    show();
  };
};
