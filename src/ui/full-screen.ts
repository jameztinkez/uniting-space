/** A browser answers almost at once. One that ignores the request never does. */
const PATIENCE = 1500;

/** Connects the full screen buttons. Returns the action for the full screen key. */
export const bindFullScreen = (onRefused: () => void): (() => void) => {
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
      label('Full screen only works in a normal browser tab');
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
