import { clamp } from '../sim/math';
import { h } from '../ui/dom';
import type { Path } from './draft';
import type { Field } from './form';

export interface FormEvents {
  /** The player settled on a value. Undefined takes it out of the file. */
  onSet(path: Path, value: unknown): void;
  /** A position is being changed on something that stands on the ground, whose height is not up to the player. */
  isGrounded: boolean;
}

const idOf = (path: Path): string => `f-${path.join('-')}`;
/** Marks a control, so that the same one can have the focus again after the form is drawn afresh. */
const tag = <T extends HTMLElement>(node: T, path: Path, part = ''): T => {
  node.id = idOf(path) + part;
  return node;
};

const row = (field: Field, path: Path, ...controls: (Node | null)[]): HTMLElement => {
  const label = h('label', { htmlFor: idOf(path), textContent: field.label });
  return h('div', { className: `field is-${field.kind}` }, label, ...controls, note(field));
};
const block = (field: Field, ...inside: (Node | null)[]): HTMLElement => h('fieldset', { className: `field is-${field.kind}` }, h('legend', { textContent: field.label }), note(field), ...inside);
const note = (field: Field): HTMLElement | null => (field.note ? h('p', { className: 'note', textContent: field.note }) : null);

const stepFor = (min: number, max: number, whole: boolean): number => (max - min > 5000 ? 100 : whole || max - min > 20 ? 1 : 0.01);

/** A number box, with a slider beside it where there is a sensible range. */
const numberBox = (path: Path, part: string, name: string, value: number, [min, max, step]: [number, number, number], settle: (n: number) => void, slide = true): HTMLElement => {
  const box = tag(h('input', { type: 'number', min: String(min), max: String(max), step: String(step), value: String(value), ariaLabel: name }), path, part);
  const take = (text: string): void => {
    const n = Number(text);
    const next = text.trim() === '' || Number.isNaN(n) ? value : clamp(step === 1 ? Math.round(n) : n, min, max);
    box.value = String(next);
    if (next !== value) settle(next);
  };
  box.addEventListener('change', () => take(box.value));
  if (!slide) return h('span', { className: 'number' }, box);
  const slider = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value), ariaLabel: name });
  tag(slider, path, `${part}-slider`);
  slider.addEventListener('input', () => { box.value = slider.value; });
  slider.addEventListener('change', () => take(slider.value));
  return h('span', { className: 'number' }, slider, box);
};

const degrees = (radians: number): number => Math.round((radians * 180) / Math.PI);

export const renderField = (field: Field, parent: Path, holder: unknown, events: FormEvents): HTMLElement => {
  const path = field.key === '' ? parent : [...parent, field.key];
  const value = field.key === '' ? holder : (holder as Record<string, unknown>)[field.key];
  const set = (next: unknown): void => events.onSet(path, next);
  switch (field.kind) {
    case 'text': {
      const props = { value: String(value ?? ''), maxLength: field.most };
      const box: HTMLInputElement | HTMLTextAreaElement = field.long ? h('textarea', { ...props, rows: field.most > 200 ? 4 : 2 }) : h('input', { type: 'text', ...props });
      box.addEventListener('change', () => {
        const text = box.value.trim();
        if (text === '' && value === undefined) return;
        if (text === '' && field.must) box.value = String(value ?? '');
        else set(text);
      });
      return row(field, path, tag(box, path));
    }
    case 'number': return row(field, path, numberBox(path, '', field.label, Number(value ?? field.min), [field.min, field.max, stepFor(field.min, field.max, field.whole)], set));
    case 'seed': return row(field, path, h('span', { className: 'number' }, numberBox(path, '', field.label, Number(value), [0, 0xffffffff, 1], set, false),
      tag(h('button', { type: 'button', textContent: 'Shuffle', onclick: () => set(Math.floor(Math.random() * 100_000)) }), path, '-shuffle')));
    case 'yes-no': {
      const box = tag(h('input', { type: 'checkbox', checked: Boolean(value) }), path);
      box.addEventListener('change', () => set(box.checked));
      return h('div', { className: 'field is-yes-no' }, h('label', {}, box, field.label), note(field));
    }
    case 'colour': {
      const box = tag(h('input', { type: 'color', value: String(value) }), path);
      box.addEventListener('change', () => set(box.value));
      return row(field, path, box);
    }
    case 'choice': {
      const chosen = value === undefined ? '' : String(value);
      const all = [...(field.none === null ? [] : [{ value: '', label: field.none }]), ...field.options];
      // Something that has been taken out since is shown for what it is.
      if (!all.some((o) => o.value === chosen)) all.unshift({ value: chosen, label: chosen === '' ? 'Choose' : `${chosen}, which is gone` });
      const box = tag(h('select', {}, ...all.map((o) => h('option', { value: o.value, textContent: o.label, selected: o.value === chosen }))), path);
      box.addEventListener('change', () => set(box.value === '' ? undefined : box.value));
      return row(field, path, box);
    }
    case 'many': {
      const chosen = (value ?? []) as string[];
      const boxes = field.options.map((o) => {
        const on = chosen.includes(o.value);
        const box = tag(h('input', { type: 'checkbox', checked: on, disabled: on ? chosen.length <= field.least : chosen.length >= field.most }), path, `-${o.value}`);
        box.addEventListener('change', () => set(on ? chosen.filter((v) => v !== o.value) : [...chosen, o.value]));
        return h('label', { className: 'chip' }, box, o.label);
      });
      return block(field, boxes.length > 0 ? h('div', { className: 'chips' }, ...boxes) : h('p', { className: 'note', textContent: 'There are none yet.' }));
    }
    case 'pair': {
      const [low, high] = value as [number, number];
      const range: [number, number, number] = [field.min, field.max, 1];
      return block(field, numberBox(path, '-low', 'Smallest', low, range, (n) => set([n, high])), numberBox(path, '-high', 'Largest', high, range, (n) => set([low, n])));
    }
    case 'point': {
      const point = value as [number, number, number];
      const axes = [[0, 'Across'], [2, 'Up the chart'], [1, 'Height']] as const;
      return block(field, h('div', { className: 'axes' }, ...axes.filter(([axis]) => axis !== 1 || !events.isGrounded).map(([axis, name]) => h('label', {}, name,
        numberBox(path, `-${axis}`, `${field.label}, ${name.toLowerCase()}`, point[axis], [-250_000, 250_000, 100], (n) => set(point.map((old, i) => (i === axis ? n : old))), false)))));
    }
    case 'direction': {
      const [x, y, z] = value as [number, number, number];
      const flat = Math.hypot(x, z);
      const [turn, lift] = [(degrees(Math.atan2(x, z)) + 360) % 360, degrees(Math.atan2(y, flat))];
      const point = (t: number, l: number): void => {
        const [a, b] = [(t * Math.PI) / 180, (l * Math.PI) / 180];
        set([Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)].map((n) => Math.round(n * 1000) / 1000));
      };
      return block(field, h('label', {}, 'Compass', numberBox(path, '-turn', `${field.label}, compass degrees`, turn, [0, 359, 1], (n) => point(n, lift))),
        h('label', {}, 'Up or down', numberBox(path, '-lift', `${field.label}, degrees up or down`, lift, [-90, 90, 1], (n) => point(turn, n))));
    }
    case 'group': {
      if (field.start === null) return block(field, ...field.fields.map((f) => renderField(f, path, value, events)));
      const box = tag(h('input', { type: 'checkbox', checked: value !== undefined }), path);
      box.addEventListener('change', () => set(box.checked ? field.start : undefined));
      return h('div', { className: `field optional${value === undefined ? '' : ' on'}` }, h('label', {}, box, field.label), note(field),
        ...(value === undefined ? [] : field.fields.map((f) => renderField(f, path, value, events))));
    }
    case 'list': {
      const list = (value ?? []) as unknown[];
      const items = field.items.map((item, i) => {
        const swap = (by: number): void => {
          const next = [...list];
          [next[i], next[i + by]] = [next[i + by], next[i]];
          set(next);
        };
        const tool = (text: string, name: string, disabled: boolean, onclick: () => void): HTMLButtonElement =>
          tag(h('button', { type: 'button', textContent: text, ariaLabel: `${name}: ${item.title}`, title: name, disabled, onclick }), [...path, i], `-${name.replace(/ /g, '-')}`);
        const only = item.fields.length === 1 && item.fields[0]!.key === '';
        const head = h('summary', { textContent: item.title });
        const inside = [...item.fields.map((f) => renderField(f, [...path, i], list[i], events)),
          h('p', { className: 'tools' },
            field.key === 'doors' || field.key === 'standing' ? null : tool('\u2191', 'Move up', i === 0, () => swap(-1)),
            field.key === 'doors' || field.key === 'standing' ? null : tool('\u2193', 'Move down', i === list.length - 1, () => swap(1)),
            tool('Remove', 'Remove', list.length <= field.least && !field.spare, () => set(field.spare && list.length <= Math.max(1, field.least) ? undefined : list.filter((_, n) => n !== i))))];
        if (only) return h('div', { className: 'item' }, ...inside);
        const node = tag(h('details', { className: 'item', open: opened.has(idOf([...path, i])) }, head, ...inside), [...path, i]);
        node.addEventListener('toggle', () => (node.open ? opened.add(node.id) : opened.delete(node.id)));
        return node;
      });
      const more = tag(h('button', { type: 'button', textContent: `Add ${/^[aeiou]/.test(field.one) ? 'an' : 'a'} ${field.one}`, disabled: list.length >= field.most }), path, '-add');
      more.addEventListener('click', () => {
        opened.add(idOf([...path, list.length]));
        set([...list, field.start]);
      });
      return block(field, ...items, more);
    }
  }
};

/** Parts of the form that the player has unfolded. They stay so while the form is drawn again. */
const opened = new Set<string>();
export const foldAll = (): void => opened.clear();
