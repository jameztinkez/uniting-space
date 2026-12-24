import { GEAR, GEAR_IDS, gearKey } from '../sim/parts';
import { readSaved, save } from '../storage';
import { h } from './dom';

/** Flying and racing never happen at once, so they can use the same key for different things. The rest work in both. */
export type KeyGroup = 'flying' | 'racing' | 'screens';

export interface KeyAction {
  /** The group, and the key it stands for inside the game. */
  id: string;
  group: KeyGroup;
  name: string;
  /** What the game hears, whichever key was really pressed. */
  sends: string;
  keys: readonly string[];
}

const action = (group: KeyGroup, name: string, sends: string, ...keys: string[]): KeyAction => ({ id: `${group}:${sends}`, group, name, sends, keys: keys.length > 0 ? keys : [sends] });

export const KEY_ACTIONS: readonly KeyAction[] = [
  action('racing', 'Steer left', 'ArrowLeft', 'ArrowLeft', 'KeyA'),
  action('racing', 'Steer right', 'ArrowRight', 'ArrowRight', 'KeyD'),
  // Beside the 1, so that one hand boosts and uses equipment while the other steers and brakes. Some Macs call that key IntlBackslash.
  action('racing', 'Boost', 'ShiftLeft', 'Backquote', 'ShiftLeft', 'ShiftRight', 'IntlBackslash'),
  action('racing', 'Air brake', 'KeyX', 'ArrowDown', 'Space', 'KeyX', 'KeyS'),
  action('racing', 'Use slot 1', 'Digit1', 'Digit1', 'ControlRight'),
  action('racing', 'Use slot 2', 'Digit2', 'Digit2', 'Slash'),
  action('racing', 'Use slot 3', 'Digit3', 'Digit3', 'Quote'),
  // The key with # on it on a British keyboard.
  action('racing', 'Use slot 4', 'Digit4', 'Digit4', 'Backslash'),

  action('flying', 'Speed up', 'KeyW'),
  action('flying', 'Slow down', 'KeyS'),
  action('flying', 'Thruster', 'ShiftLeft', 'ShiftLeft', 'ShiftRight'),
  action('flying', 'Brake, then reverse', 'KeyX'),
  action('flying', 'Turn left', 'ArrowLeft'),
  action('flying', 'Turn right', 'ArrowRight'),
  action('flying', 'Turn up', 'ArrowUp'),
  action('flying', 'Turn down', 'ArrowDown'),
  action('flying', 'Strafe left', 'KeyA'),
  action('flying', 'Strafe right', 'KeyD'),
  action('flying', 'Strafe up', 'KeyR'),
  action('flying', 'Strafe down', 'KeyF'),
  action('flying', 'Roll left', 'KeyQ'),
  action('flying', 'Roll right', 'KeyE'),
  action('flying', 'Cut engine', 'KeyZ'),
  action('flying', 'Warp drive', 'KeyC'),
  action('flying', 'Lasers', 'KeyG'),
  action('flying', 'Torpedo', 'Digit8', 'Digit8', 'KeyB'),
  action('flying', 'Next enemy', 'Tab'),
  action('flying', 'Drop a mine', 'Digit1'),
  ...GEAR_IDS.map((id) => action('flying', GEAR[id].name, `Digit${gearKey(id)}`)),
  action('flying', 'Beam', 'KeyN'),
  action('flying', 'Scan', 'KeyV'),
  action('flying', 'Next place', 'KeyT'),
  action('flying', 'Autopilot', 'KeyP'),
  action('flying', 'Point at your story', 'KeyY'),
  action('flying', 'Dock', 'KeyL'),
  action('flying', 'Challenge a pilot', 'Enter', 'Enter', 'NumpadEnter'),
  action('flying', 'Turn down a challenge', 'Backspace'),
  action('flying', 'Mouse steering on, off', 'Space'),

  action('screens', 'Solar system map', 'KeyM'),
  action('screens', 'Galaxy map', 'KeyJ'),
  action('screens', 'Journal', 'Comma'),
  action('screens', 'Inventory', 'Digit9'),
  action('screens', 'Pause', 'KeyI', 'KeyI', 'Pause'),
  action('screens', 'Controls', 'KeyH'),
  action('screens', 'Settings', 'KeyO'),
  action('screens', 'Hide the display', 'Digit0'),
  action('screens', 'Full screen', 'KeyU'),
  action('screens', 'Sound on, off', 'KeyK'),
  action('screens', 'Music on, off', 'Semicolon'),
];

/** The most keys that can do the same thing. */
export const MOST_KEYS = 4;
const STORAGE_KEY = 'uniting-space-keys';
/** The keys for each action, by its id. */
export type Bindings = Readonly<Record<string, readonly string[]>>;

const clash = (a: KeyGroup, b: KeyGroup): boolean => a === b || a === 'screens' || b === 'screens';

export const DEFAULT_KEYS: Bindings = Object.fromEntries(KEY_ACTIONS.map((a) => [a.id, a.keys]));

/** Why a key cannot be used for something, or null if it can. */
export const refusal = (code: string, group: KeyGroup): string | null => {
  if (code === 'Escape') return 'Esc always pauses the game, so it has to stay as it is.';
  if (code === '' || code === 'Unidentified') return 'This browser does not say which key that is. Try another.';
  if (/^(Alt|Meta|OS|Context|F\d)/.test(code)) return 'Your computer or browser needs that key. Try another.';
  // Ctrl and W together close the page.
  if (code.startsWith('Control') && group !== 'racing') return 'Ctrl can close the page when you press it with other keys, so it only works in races.';
  return null;
};

/** Gives an action a key, in place of the one at `at`. Whatever used the key before loses it. */
export const bind = (bindings: Bindings, id: string, at: number, code: string): { bindings: Bindings; from: KeyAction | null } => {
  const target = KEY_ACTIONS.find((a) => a.id === id)!;
  const from = KEY_ACTIONS.find((a) => a !== target && clash(a.group, target.group) && bindings[a.id]!.includes(code)) ?? null;
  const next: Record<string, readonly string[]> = { ...bindings };
  for (const a of KEY_ACTIONS) if (a !== target && clash(a.group, target.group)) next[a.id] = bindings[a.id]!.filter((k) => k !== code);
  const keys: (string | null)[] = bindings[id]!.map((k) => (k === code ? null : k));
  keys[Math.min(at, keys.length)] = code;
  next[id] = keys.filter((k) => k !== null).slice(0, MOST_KEYS);
  return { bindings: next, from };
};

export const unbind = (bindings: Bindings, id: string, at: number): Bindings => ({ ...bindings, [id]: bindings[id]!.filter((_, i) => i !== at) });

/** What the game should hear when a key is pressed, or null if it does nothing. */
export const heard = (bindings: Bindings, code: string, racing: boolean): string | null =>
  // There is always a way to pause.
  code === 'Escape' ? code : KEY_ACTIONS.find((a) => a.group !== (racing ? 'flying' : 'racing') && bindings[a.id]!.includes(code))?.sends ?? null;

/** Keeps whatever makes sense in the saved keys, with the usual ones for everything else. */
export const mendKeys = (saved: { [id: string]: unknown }): Bindings => {
  let bindings = DEFAULT_KEYS;
  const changed = KEY_ACTIONS.filter((a) => Array.isArray(saved[a.id]));
  bindings = { ...bindings, ...Object.fromEntries(changed.map((a) => [a.id, []])) };
  for (const a of changed) {
    for (const code of saved[a.id] as unknown[]) {
      if (typeof code === 'string' && refusal(code, a.group) === null && bindings[a.id]!.length < MOST_KEYS) bindings = bind(bindings, a.id, MOST_KEYS, code).bindings;
    }
  }
  return bindings;
};

let current: Bindings = typeof localStorage === 'undefined' ? DEFAULT_KEYS : mendKeys(readSaved<Record<string, unknown>>(STORAGE_KEY));
const listeners: (() => void)[] = [];

export const keysNow = (): Bindings => current;

/** Changes the keys, and remembers those that are not the usual ones. */
export const setKeys = (bindings: Bindings): void => {
  current = bindings;
  save(STORAGE_KEY, Object.fromEntries(KEY_ACTIONS.filter((a) => bindings[a.id]!.join() !== a.keys.join()).map((a) => [a.id, bindings[a.id]!])));
  for (const tell of listeners) tell();
};

/** Calls back now, and whenever the keys or their names change. */
export const onKeys = (tell: () => void): void => {
  listeners.push(tell);
  tell();
};

/** What a key press means on a screen that is not a race. */
export const meaningOf = (code: string): string | null => heard(current, code, false);

// Names ------------------------------------------------------------------------------------------

const NAMES: Record<string, string> = {
  Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'Right Shift', ControlLeft: 'Ctrl', ControlRight: 'Right Ctrl', Enter: 'Enter', NumpadEnter: 'Num Enter', Backspace: 'Backspace',
  ArrowLeft: '\u2190', ArrowRight: '\u2192', ArrowUp: '\u2191', ArrowDown: '\u2193', Escape: 'Esc', CapsLock: 'Caps Lock', PageUp: 'Page Up', PageDown: 'Page Down',
  Slash: '/', Quote: '\'', Semicolon: ';', Comma: ',', Period: '.', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`', IntlBackslash: '\\',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .',
};
/** What is printed on the keys of this keyboard, where the browser will say. */
let printed: ReadonlyMap<string, string> | null = null;

/** The name of a key, as it is on the pilot's own keyboard if that is known. */
export const nameOfKey = (code: string, language = typeof navigator === 'undefined' ? '' : navigator.language, layout = printed): string => {
  const shown = /^(Key|Digit|Space)/.test(code) || !(code in NAMES) || NAMES[code]!.length === 1 && !code.startsWith('Arrow') ? layout?.get(code)?.trim() : undefined;
  if (shown) return shown.toUpperCase();
  if (code === 'Backslash') return language === 'en-US' ? '\\' : '#';
  return NAMES[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');
};

/** The name of the key that does something, given what it sends. The first of them, or the one at `at`. */
export const keyFor = (sends: string, group: 'flying' | 'racing' = 'flying', at = 0): string | null => {
  const found = KEY_ACTIONS.find((a) => a.sends === sends && a.group === group) ?? KEY_ACTIONS.find((a) => a.sends === sends && a.group === 'screens');
  const code = found && current[found.id]![at];
  return code ? nameOfKey(code) : null;
};

/** The same for a sentence, which needs something to say even when there is no key. */
export const press = (sends: string): string => keyFor(sends) ?? '(no key set)';

/** The key drawn as a key, for a button, or nothing if it has none. */
export const keyCap = (sends: string): HTMLElement | null => {
  const name = keyFor(sends);
  return name === null ? null : h('kbd', { textContent: name });
};

/** Asks the browser what is printed on the keys. Only some of them know. */
export const readKeyboard = async (): Promise<void> => {
  const { keyboard } = navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } };
  try {
    printed = (await keyboard?.getLayoutMap?.()) ?? null;
  } catch {
    // Not allowed here. The usual names will do.
  }
  if (printed) for (const tell of listeners) tell();
};
