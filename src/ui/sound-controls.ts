import type { Sound } from '../audio/sound';

/** Connects the volume sliders, the switch for the music and the labels. Returns the actions for their keys. */
export const bindSoundControls = (sound: Sound): { mute(): void; music(): void } => {
  const find = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
  const [slider, musicSlider, musicOn] = [find<HTMLInputElement>('volume'), find<HTMLInputElement>('music-volume'), find<HTMLInputElement>('music')];
  const show = (): void => {
    const { volume, muted, music, musicVolume } = sound.settings;
    slider.value = String(Math.round(volume * 100));
    find('volume-value').textContent = muted ? 'muted' : `${slider.value}%`;
    find('sound-state').textContent = muted ? 'sound off' : 'sound on';
    musicOn.checked = music;
    musicSlider.value = String(Math.round(musicVolume * 100));
    find('music-value').textContent = music ? `${musicSlider.value}%` : 'off';
    find('music-state').textContent = music ? 'music on' : 'music off';
  };
  const change = (settings: Parameters<Sound['change']>[0]): void => {
    sound.change(settings);
    show();
  };
  slider.addEventListener('input', () => change({ volume: Number(slider.value) / 100, muted: false }));
  // Nobody turns up music that they want off.
  musicSlider.addEventListener('input', () => change({ musicVolume: Number(musicSlider.value) / 100, music: true }));
  musicOn.addEventListener('change', () => change({ music: musicOn.checked }));
  // Hand the keyboard back to the ship once they are let go.
  for (const control of [slider, musicSlider, musicOn]) control.addEventListener('change', () => control.blur());
  show();
  return { mute: () => change({ muted: !sound.settings.muted }), music: () => change({ music: !sound.settings.music }) };
};
