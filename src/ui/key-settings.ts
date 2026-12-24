import { h } from './dom';
import { DEFAULT_KEYS, KEY_ACTIONS, type KeyAction, type KeyGroup, MOST_KEYS, bind, keyFor, keysNow, nameOfKey, onKeys, readKeyboard, refusal, setKeys, unbind } from './keys';

const GROUPS: [KeyGroup, string][] = [['racing', 'Racing'], ['flying', 'Flying'], ['screens', 'Everywhere']];

/** Keeps the names of keys on the page right: `racing:Digit1:1` is the second key for the first slot. */
const nameKeys = (): void => {
  for (const node of document.querySelectorAll<HTMLElement>('kbd[data-does]')) {
    const [group, sends, at] = node.dataset.does!.split(':') as ['flying' | 'racing', string, string | undefined];
    const name = keyFor(sends, group, Number(at ?? 0));
    node.textContent = name ?? '';
    node.hidden = name === null;
  }
};

/** The panel for choosing which key does what. */
export const setUpKeys = (onOpen: () => void): void => {
  const box = document.getElementById('keys') as HTMLDialogElement;
  const says = h('p', { className: 'says', role: 'status' });
  const list = h('div', { className: 'list' });
  /** The key being chosen, or null. */
  let waiting: { action: KeyAction; at: number } | null = null;

  const focusOn = ({ action, at }: { action: KeyAction; at: number }): void =>
    list.querySelector<HTMLElement>(`[data-id="${action.id}"][data-at="${at}"]`)?.focus();

  const draw = (): void => {
    const bindings = keysNow();
    const keyButton = (action: KeyAction, at: number): HTMLElement => {
      const code = bindings[action.id]![at];
      const chosen = waiting?.action === action && waiting.at === at;
      const name = code ? nameOfKey(code) : null;
      const button = h('button', {
        type: 'button', className: chosen ? 'waiting' : name ? '' : 'add', textContent: chosen ? 'Press a key' : name ?? '+',
        ariaLabel: chosen ? `Press a key for ${action.name}` : name ? `${action.name}: ${name}. Change it` : `Add a key for ${action.name}`,
        onclick: () => {
          waiting = chosen ? null : { action, at };
          says.textContent = chosen ? '' : `Press the key you want for ${action.name}, or click again to leave it as it is.`;
          draw();
          focusOn({ action, at });
        },
      });
      button.dataset.id = action.id;
      button.dataset.at = String(at);
      return button;
    };
    list.replaceChildren(...GROUPS.map(([group, title]) => h('section', {}, h('h4', { textContent: title }), ...KEY_ACTIONS.filter((a) => a.group === group).map((a) => {
      const keys = bindings[a.id]!;
      const count = Math.min(MOST_KEYS, keys.length + 1);
      const clear = waiting?.action === a && keys[waiting.at] ? h('button', { type: 'button', className: 'clear', textContent: 'Clear', onclick: () => {
        const { at } = waiting!;
        waiting = null;
        setKeys(unbind(keysNow(), a.id, at));
        says.textContent = '';
        focusOn({ action: a, at: 0 });
      } }) : null;
      return h('div', { className: `row${keys.length === 0 ? ' none' : ''}` }, h('span', { textContent: a.name }), h('span', { className: 'choices' }, clear, ...Array.from({ length: count }, (_, at) => keyButton(a, at))));
    }))));
  };

  // Before anything else hears it, so that no key does its usual job while the pilot is choosing.
  window.addEventListener('keydown', (e) => {
    if (!box.open) return;
    // The game behind the panel hears nothing at all.
    e.stopImmediatePropagation();
    if (!waiting) return;
    e.preventDefault();
    if (e.repeat) return;
    const { action, at } = waiting;
    if (e.code !== 'Escape') {
      const problem = refusal(e.code, action.group);
      if (problem) {
        says.textContent = problem;
        return;
      }
      const { bindings, from } = bind(keysNow(), action.id, at, e.code);
      says.textContent = from ? `${nameOfKey(e.code)} was for ${from.name}. Now it is for ${action.name}${bindings[from.id]!.length === 0 ? `, and ${from.name} has no key` : ''}.` : '';
      waiting = null;
      setKeys(bindings);
    } else {
      waiting = null;
      says.textContent = '';
      draw();
    }
    focusOn({ action, at });
  }, { capture: true });
  // Esc closes a dialog, unless a key is being chosen.
  box.addEventListener('cancel', (e) => {
    if (waiting) e.preventDefault();
  });
  box.addEventListener('close', () => {
    waiting = null;
    says.textContent = '';
  });

  box.replaceChildren(
    h('h2', { textContent: 'Keys' }),
    h('p', { textContent: 'Click a key to change it, or + to add another. The same key can do one thing in a race and something else when you fly.' }),
    says, list,
    h('div', { className: 'choices' },
      h('button', { type: 'button', textContent: 'Back to the usual keys', onclick: () => {
        waiting = null;
        setKeys(DEFAULT_KEYS);
        says.textContent = 'All the keys are back as they were.';
      } }),
      h('button', { type: 'button', className: 'done', textContent: 'Done', onclick: () => box.close() })));

  for (const button of document.querySelectorAll('.change-keys')) {
    button.addEventListener('click', () => {
      onOpen();
      draw();
      box.showModal();
    });
  }
  onKeys(() => {
    nameKeys();
    if (box.open) draw();
  });
  void readKeyboard();
};
