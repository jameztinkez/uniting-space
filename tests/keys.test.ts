import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYS, KEY_ACTIONS, MOST_KEYS, bind, heard, mendKeys, nameOfKey, refusal, unbind } from '../src/ui/keys';
import { STILL, stir, wasMeant } from '../src/ui/steering';

describe('the usual keys', () => {
  it('each do one thing in a race, and one when flying', () => {
    for (const racing of [true, false]) {
      const keys = KEY_ACTIONS.filter((a) => a.group !== (racing ? 'flying' : 'racing')).flatMap((a) => a.keys);
      expect(new Set(keys).size).toBe(keys.length);
    }
    expect(new Set(KEY_ACTIONS.map((a) => a.id)).size).toBe(KEY_ACTIONS.length);
  });

  it('are all allowed', () => {
    for (const a of KEY_ACTIONS) for (const key of a.keys) expect(refusal(key, a.group), a.name).toBeNull();
  });

  it('mean something else in a race', () => {
    expect(heard(DEFAULT_KEYS, 'Space', false)).toBe('Space');
    expect(heard(DEFAULT_KEYS, 'Space', true)).toBe('KeyX');
    expect(heard(DEFAULT_KEYS, 'KeyA', false)).toBe('KeyA');
    expect(heard(DEFAULT_KEYS, 'KeyA', true)).toBe('ArrowLeft');
    expect(heard(DEFAULT_KEYS, 'KeyG', true)).toBeNull();
    expect(heard(DEFAULT_KEYS, 'KeyI', true)).toBe('KeyI');
  });

  it('let one hand boost beside the equipment, while the other steers and brakes', () => {
    for (const key of ['Backquote', 'IntlBackslash', 'ShiftLeft', 'ShiftRight']) expect(heard(DEFAULT_KEYS, key, true), key).toBe('ShiftLeft');
    for (const key of ['ArrowDown', 'Space', 'KeyX', 'KeyS']) expect(heard(DEFAULT_KEYS, key, true), key).toBe('KeyX');
    // Nothing changes when flying.
    expect(heard(DEFAULT_KEYS, 'ArrowDown', false)).toBe('ArrowDown');
    expect(heard(DEFAULT_KEYS, 'Backquote', false)).toBeNull();
  });

  it('put the racing equipment under both hands', () => {
    const slots = (keys: string[]): (string | null)[] => keys.map((k) => heard(DEFAULT_KEYS, k, true));
    expect(slots(['Digit1', 'Digit2', 'Digit3', 'Digit4'])).toEqual(['Digit1', 'Digit2', 'Digit3', 'Digit4']);
    expect(slots(['ControlRight', 'Slash', 'Quote', 'Backslash'])).toEqual(['Digit1', 'Digit2', 'Digit3', 'Digit4']);
    // Left Ctrl still belongs to the browser.
    expect(heard(DEFAULT_KEYS, 'ControlLeft', true)).toBeNull();
    expect(heard(DEFAULT_KEYS, 'ControlRight', false)).toBeNull();
  });
});

describe('choosing keys', () => {
  it('takes a key away from whatever had it', () => {
    const { bindings, from } = bind(DEFAULT_KEYS, 'flying:KeyV', 0, 'KeyC');
    expect(from?.name).toBe('Warp drive');
    expect(bindings['flying:KeyV']).toEqual(['KeyC']);
    expect(bindings['flying:KeyC']).toEqual([]);
    expect(heard(bindings, 'KeyC', false)).toBe('KeyV');
    expect(heard(bindings, 'KeyV', false)).toBeNull();
  });

  it('leaves racing alone when a flying key changes, but not the keys that work everywhere', () => {
    expect(bind(DEFAULT_KEYS, 'flying:KeyV', 0, 'Slash').from).toBeNull();
    expect(bind(DEFAULT_KEYS, 'racing:Digit1', 0, 'KeyM').from?.name).toBe('Solar system map');
    expect(bind(DEFAULT_KEYS, 'screens:KeyM', 0, 'Space').from?.name).toBe('Air brake');
    const { bindings } = bind(DEFAULT_KEYS, 'screens:KeyM', 0, 'Space');
    expect(heard(bindings, 'Space', false)).toBe('KeyM');
    expect(heard(bindings, 'Space', true)).toBe('KeyM');
  });

  it('adds keys up to a limit, and never the same one twice', () => {
    let { bindings } = bind(DEFAULT_KEYS, 'flying:KeyV', 1, 'Slash');
    expect(bindings['flying:KeyV']).toEqual(['KeyV', 'Slash']);
    ({ bindings } = bind(bindings, 'flying:KeyV', 2, 'KeyV'));
    expect(bindings['flying:KeyV']).toEqual(['Slash', 'KeyV']);
    for (const key of ['Period', 'Period']) ({ bindings } = bind(bindings, 'flying:KeyV', 9, key));
    expect(bindings['flying:KeyV']!.length).toBeLessThanOrEqual(MOST_KEYS);
    expect(unbind(bindings, 'flying:KeyV', 0)['flying:KeyV']!.length).toBe(bindings['flying:KeyV']!.length - 1);
  });

  it('always leaves a way to pause, and refuses keys the browser needs', () => {
    expect(heard(unbind(unbind(DEFAULT_KEYS, 'screens:KeyI', 0), 'screens:KeyI', 0), 'Escape', false)).toBe('Escape');
    for (const key of ['Escape', 'AltLeft', 'MetaLeft', 'F5', 'F11', '']) expect(refusal(key, 'racing')).not.toBeNull();
    expect(refusal('KeyF', 'racing')).toBeNull();
    expect(refusal('ControlLeft', 'racing')).toBeNull();
    expect(refusal('ControlLeft', 'flying')).not.toBeNull();
  });

  it('survives nonsense in the saved keys', () => {
    expect(mendKeys({})).toEqual(DEFAULT_KEYS);
    expect(mendKeys({ 'flying:KeyV': 'KeyV', 'nobody:KeyV': ['KeyV'], 'racing:Digit1': [4, 'F5', 'Period'] })).toEqual({ ...DEFAULT_KEYS, 'racing:Digit1': ['Period'] });
    const { bindings } = bind(DEFAULT_KEYS, 'flying:KeyV', 0, 'KeyC');
    const kept = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(bindings).filter(([id, keys]) => keys.join() !== DEFAULT_KEYS[id]!.join()))));
    expect(mendKeys(kept)).toEqual(bindings);
    const swapped = bind(bindings, 'flying:KeyC', 0, 'KeyV').bindings;
    expect(mendKeys({ 'flying:KeyV': swapped['flying:KeyV'], 'flying:KeyC': swapped['flying:KeyC'] })).toEqual(swapped);
  });

  it('names keys as they are printed', () => {
    expect(['KeyV', 'Digit1', 'ControlRight', 'Slash', 'Quote', 'Backslash', 'ArrowLeft'].map((k) => nameOfKey(k, 'en-GB', null))).toEqual(['V', '1', 'Right Ctrl', '/', '\'', '#', '\u2190']);
    expect(nameOfKey('Backslash', 'en-US', null)).toBe('\\');
    const french = new Map([['KeyA', 'q'], ['Backslash', '*']]);
    expect(nameOfKey('KeyA', 'fr', french)).toBe('Q');
    expect(nameOfKey('Backslash', 'fr', french)).toBe('*');
    expect(nameOfKey('Space', 'fr', new Map([['Space', ' ']]))).toBe('Space');
  });
});

describe('a mouse that is not being used', () => {
  const move = (steps: [number, number, number][]): boolean => wasMeant(steps.reduce((s, [dx, dy, time]) => stir(s, dx, dy, time), STILL));

  it('does nothing when it is knocked, or shakes', () => {
    expect(move([[20, 5, 0], [15, 5, 16]])).toBe(false);
    expect(move(Array.from({ length: 60 }, (_, i) => [i % 2 ? 12 : -12, 0, i * 16] as [number, number, number]))).toBe(false);
    // Knocked again and again, with a rest in between.
    expect(move(Array.from({ length: 10 }, (_, i) => [40, 0, i * 400] as [number, number, number]))).toBe(false);
  });

  it('steers again once it is moved on purpose', () => {
    expect(move(Array.from({ length: 12 }, (_, i) => [10, 2, i * 16] as [number, number, number]))).toBe(true);
  });
});
