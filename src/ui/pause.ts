/** Letting go of the mouse with Escape pauses the game. Some browsers then report the same key press as well. */
const SAME_PRESS = 250;
const KEYS = ['KeyI', 'Pause', 'Escape'];

/** The screen shown while the game is paused, over a still picture of the flight. */
export class PauseScreen {
  private readonly root = document.getElementById('paused')!;
  private readonly go = document.getElementById('continue') as HTMLButtonElement;
  private openedAt = 0;

  constructor(private readonly onContinue: () => void) {
    this.go.addEventListener('click', () => this.onContinue());
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey || !KEYS.includes(e.code)) return;
      e.preventDefault();
      // The flight controls listen to the same keys, and would pause again at once.
      e.stopImmediatePropagation();
      if (!e.repeat && performance.now() - this.openedAt > SAME_PRESS) this.onContinue();
    }, { capture: true });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.openedAt = performance.now();
    this.root.hidden = false;
    document.body.classList.add('paused');
    this.go.focus();
  }

  close(): void {
    this.root.hidden = true;
    document.body.classList.remove('paused');
  }
}
