import { askAwake, inApp } from '../app';

/** Gives a phone's whole screen to the game, sideways. Where the browser will not, such as on an iPhone, nothing happens. */
export const fillPhone = async (): Promise<void> => {
  // The app has it all already.
  if (inApp) return;
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    await (screen.orientation as ScreenOrientation & { lock?: (to: string) => Promise<void> }).lock?.('landscape');
  } catch {
    // The game works without it.
  }
};

let awake: WakeLockSentinel | null = null;

/** Stops a phone's screen going dark while its pilot tilts it without touching it, and lets it again when they pause. */
export const keepAwake = async (on: boolean): Promise<void> => {
  if (inApp) return askAwake(on);
  const last = awake;
  awake = null;
  await last?.release().catch(() => {});
  if (on) awake = await navigator.wakeLock?.request('screen').catch(() => null) ?? null;
};

/** A browser answers almost at once. One that ignores the request never does. */
const PATIENCE = 1500;

/** Connects the full screen buttons. Returns the action for the full screen key. */
export const bindFullScreen = (onRefused: () => void): (() => void) => {
  if (inApp) return () => {};
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.full-screen')];
  const label = (text: string): void => {
    for (const button of buttons) button.textContent = text;
  };
  const show = (): void => label(document.fullscreenElement ? 'Leave full screen' : 'Full screen');
  const toggle = (): void => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      return;
    }
    const asked = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    const ignored = new Promise((_, reject) => setTimeout(reject, PATIENCE));
    Promise.race([asked ?? Promise.reject(), ignored]).catch(() => {
      if (document.fullscreenElement) return;
      label('Not available here');
      onRefused();
    });
  };
  for (const button of buttons) {
    button.hidden = false;
    button.addEventListener('click', () => {
      toggle();
      button.blur();
    });
  }
  document.addEventListener('fullscreenchange', show);
  show();
  return toggle;
};
