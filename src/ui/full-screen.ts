/** Connects the full screen buttons. Returns the action for the full screen key. */
export const bindFullScreen = (): (() => void) => {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.full-screen')];
  const toggle = (): void => {
    // Either can be turned down by the browser. Then nothing changes, and the button still says so.
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  };
  const show = (): void => {
    for (const button of buttons) button.textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen';
  };
  for (const button of buttons) {
    button.hidden = !document.fullscreenEnabled;
    button.addEventListener('click', () => {
      toggle();
      button.blur();
    });
  }
  document.addEventListener('fullscreenchange', show);
  show();
  return toggle;
};
