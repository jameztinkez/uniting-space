import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { LISTS, LIST_NAMES, type ListName, type Path, type Pick, add, change, copyOf, everything, fileText, idFrom, idsIn, listsIn, move, newDraft, openFile, pathTo, problemsIn, remove, rename, valueAt, whyNotAdd } from '../src/design/draft';
import { type Field, formFor, stepOf } from '../src/design/form';
import { type SystemDef, parseSystem, problemsWith } from '../src/sim/system';

const SYSTEMS = loadSystems();
const blank = (): SystemDef => newDraft('Test Place', 'Somebody');
const added = (draft: SystemDef, list: ListName, ground: string | null = null, near?: [number, number]): SystemDef => {
  const result = add(draft, ground, list, near);
  if (!result) throw new Error(`no room for ${list}`);
  return result.draft;
};

describe('a new design', () => {
  it('works as it comes', () => {
    expect(problemsWith(blank())).toEqual([]);
    expect(blank().id).toBe('test-place');
    expect(newDraft('Test Place', 'Somebody', new Set(['test-place'])).id).toBe('test-place-2');
  });

  it.each(LIST_NAMES)('can have %s added until there are enough, without anything getting in the way', (list) => {
    let draft = added(added(blank(), 'fields'), 'people');
    const most = Math.min(LISTS[list].most, 8);
    for (let n = (draft[list] as unknown[]).length; n < most && !whyNotAdd(draft, null, list); n++) draft = added(draft, list);
    expect((draft[list] as unknown[]).length).toBeGreaterThan(0);
    expect(problemsWith(draft)).toEqual([]);
    expect(whyNotAdd(draft, null, list) === null).toBe((draft[list] as unknown[]).length < LISTS[list].most && list !== 'worms');
  }, 20_000);

  it('can hold one of everything at once', () => {
    let draft = added(blank(), 'fields');
    for (const list of LIST_NAMES) draft = added(draft, list, null, [20_000, 20_000]);
    expect(problemsWith(draft)).toEqual([]);
    expect(parseSystem(JSON.parse(fileText(draft)))).toEqual(draft);
  }, 20_000);

  it('can have things on a planet, which stand on the ground', () => {
    let draft = change(blank(), ['planets', 0, 'land'], {});
    for (const list of listsIn('first-planet')) while (!whyNotAdd(draft, 'first-planet', list)) draft = added(draft, list, 'first-planet');
    expect(problemsWith(draft)).toEqual([]);
    const { land } = draft.planets[0]!;
    expect([land!.stations.length, land!.derelicts.length, land!.ruins.length, land!.raiders.length]).toEqual([4, 2, 2, 4]);
    expect(land!.stations.every((s) => s.design === 'port' && s.position[1] === 0)).toBe(true);
    draft = change(draft, ['planets', 0, 'land', 'ruins', 0, 'design'], 'colossus');
    expect(draft.planets[0]!.land!.ruins[0]!.position[1]).toBe(1330);
    expect(change(draft, ['planets', 0, 'kind'], 'gas').planets[0]!.land).toBeUndefined();
  }, 20_000);

  it('refuses values that a file cannot hold', () => {
    expect(() => change(blank(), ['planets', 0, 'radius'], 5)).toThrow(/radius/);
    expect(() => change(blank(), ['star', 'colour'], 'red')).toThrow(/colour/);
  });
});

describe('names', () => {
  it('become ids that suit a file', () => {
    expect(idFrom("Rowkeeper's Rest")).toBe('rowkeepers-rest');
    expect(idFrom('Café  Étoile!')).toBe('cafe-etoile');
    expect(idFrom('***')).toBe('unnamed');
    expect(idFrom('One', new Set(['one', 'one-2']))).toBe('one-3');
    expect(idFrom('x'.repeat(80), new Set(['x'.repeat(36)])).length).toBeLessThanOrEqual(40);
  });

  it.each(SYSTEMS.map((s) => [s.name, s] as const))('of everything in %s can change without breaking anything', (_, def) => {
    let draft = def;
    const all = everything(def);
    all.forEach(({ pick }, n) => {
      const ground = pick.ground === null ? null : draft.planets[def.planets.findIndex((p) => p.id === pick.ground)]!.id;
      if (pick.list === 'conversations' || pick.list === 'raiders') return;
      draft = rename(draft, { ...pick, ground }, `Thing ${n}`).draft;
    });
    expect(problemsWith(draft)).toEqual([]);
    // Small talk may share an id with somebody.
    const kept = new Set(all.filter(({ pick }) => ['conversations', 'raiders'].includes(pick.list)).map(({ pick }) => pick.id));
    const ids = idsIn(draft);
    for (const { pick } of all) if (!kept.has(pick.id)) expect(ids.has(pick.id)).toBe(false);
  });

  it('change for the system and its star too', () => {
    const start = blank();
    const renamed = rename(change(start, ['spawn', 'facing'], 'home-star'), { ground: null, list: 'star', id: 'home-star' }, 'Big Bright');
    expect([renamed.draft.star.id, renamed.draft.spawn.facing]).toEqual(['big-bright', 'big-bright']);
    expect(rename(start, { ground: null, list: 'system', id: '' }, 'First Light', new Set(['first-light'])).draft.id).toBe('first-light-2');
  });
});

describe('taking things out', () => {
  const picks = SYSTEMS.flatMap((def) => everything(def).filter((x) => x.pick.list !== 'star').map(({ pick }) => ({ def, pick })));
  it('leaves a file of the right shape, whatever it was', () => {
    for (const { def, pick } of picks) {
      const left = remove(def, pick);
      expect(pathTo(left, pick)).toBeNull();
      expect(left.spawn.facing).not.toBe(pick.ground === null ? pick.id : '');
    }
  }, 20_000);

  it('takes a worm out with its field, and forgets a faction', () => {
    let draft = added(added(added(blank(), 'fields'), 'worms'), 'factions');
    draft = change(draft, ['stations', 0, 'faction'], 'new-faction');
    draft = remove(draft, { ground: null, list: 'factions', id: 'new-faction' });
    expect(draft.stations[0]!.faction).toBeUndefined();
    draft = remove(draft, { ground: null, list: 'fields', id: draft.fields[0]!.id });
    expect(draft.worms).toEqual([]);
    expect(problemsWith(draft)).toEqual([]);
  });
});

describe('problems', () => {
  it('use the names that players gave, and point at the thing', () => {
    const near = change(blank(), ['stations', 0, 'position'], [48_000, 0, -46_000]);
    const [first] = problemsIn(near);
    expect(first!.text).toBe('First Planet and First Station overlap');
    expect(first!.picks).toMatchObject([{ list: 'planets', id: 'first-planet' }, { list: 'stations', id: 'first-station' }]);
    const hot = change(blank(), ['spawn', 'position'], [0, 0, 12_000]);
    expect(problemsIn(hot)).toContainEqual({ text: 'Where pilots start: too close to the heat of Home Star', picks: [{ ground: null, list: 'spawn', id: 'spawn' }, { ground: null, list: 'star', id: 'home-star' }] });
  });

  it('say which planet they are on', () => {
    let draft = change(blank(), ['planets', 0, 'land'], {});
    draft = added(added(draft, 'stations', 'first-planet'), 'stations', 'first-planet');
    const at = pathTo(draft, { ground: 'first-planet', list: 'stations', id: 'new-station' } as Pick)!;
    draft = change(draft, [...at, 'position'], valueAt(draft, ['planets', 0, 'land', 'stations', 1, 'position']));
    expect(problemsIn(draft)[0]).toMatchObject({ text: 'On First Planet: New station and New station 2 overlap', picks: [{ ground: 'first-planet', list: 'stations' }, { ground: 'first-planet', list: 'stations' }] });
  });

  it('are none in anything that ships with the game', () => {
    for (const def of SYSTEMS) expect(problemsIn(def)).toEqual([]);
  });
});

describe('files', () => {
  it.each(SYSTEMS.map((s) => [s.name, s] as const))('of %s come back the same', (_, def) => {
    expect(openFile(fileText(def))).toEqual(def);
    const copy = copyOf(def, 'My Copy', 'Me');
    expect(problemsWith(copy)).toEqual([]);
    expect(copy.wormholes.some((w) => w.leadsTo)).toBe(false);
  });

  it('that make no sense are explained', () => {
    expect(() => openFile('hello')).toThrow(/not a JSON file/);
    expect(() => openFile('{"formatVersion":1}')).toThrow(/name/);
  });
});

describe('forms', () => {
  /** Tries everything that a field offers, and expects a file that is still the right shape each time. */
  const tryAll = (draft: SystemDef, field: Field, path: Path): number => {
    const at = field.key === '' ? path : [...path, field.key];
    const value = valueAt(draft, at);
    const fits = (next: unknown): void => {
      try {
        change(draft, at, next);
      } catch (e) {
        throw new Error(`${at.join('.')} = ${JSON.stringify(next)}: ${e}`);
      }
    };
    switch (field.kind) {
      case 'choice':
        if (field.none !== null) fits(undefined);
        else expect(value, at.join('.')).toBeDefined();
        if (field.key !== 'do') for (const o of field.options) fits(o.value);
        else for (const o of field.options) change(draft, path, stepOf(draft, valueAt(draft, path) as Record<string, unknown>, o.value));
        return 1;
      case 'many': fits(field.options.slice(0, field.least).map((o) => o.value)); fits(field.options.slice(0, field.most).map((o) => o.value)); return 1;
      case 'number': fits(field.min); fits(field.max); return 1;
      case 'text': fits('x'.repeat(field.most)); if (!field.must) fits(''); return 1;
      case 'pair': fits([field.min, field.max]); return 1;
      case 'group':
        if (field.start) fits(field.start);
        return value === undefined ? 1 : field.fields.reduce((n, f) => n + tryAll(draft, f, at), 1);
      case 'list': {
        const list = (value ?? []) as unknown[];
        if (list.length < field.most) fits([...list, ...(field.key === 'route' && !value ? [field.start, [9000, 0, 0]] : [field.start])]);
        return field.items.reduce((n, item, i) => n + item.fields.reduce((m, f) => m + tryAll(draft, f, [...at, i]), 0), 1);
      }
      default: return 1;
    }
  };

  it.each(SYSTEMS.map((s) => [s.name, s] as const))('of everything in %s only offer what a file can hold', (_, def) => {
    let tried = 0;
    const picks: Pick[] = [...everything(def).map((x) => x.pick), { ground: null, list: 'system', id: '' }, { ground: null, list: 'spawn', id: '' }];
    for (const pick of picks) {
      const path = pathTo(def, pick)!;
      for (const field of formFor(def, pick, path)) tried += tryAll(def, field, path);
    }
    expect(tried).toBeGreaterThan(300);
  }, 60_000);

  it('offer a port only on the ground', () => {
    const draft = added(change(blank(), ['planets', 0, 'land'], {}), 'stations', 'first-planet');
    const designs = (ground: string | null, id: string): Field | undefined => {
      const pick: Pick = { ground, list: 'stations', id };
      return formFor(draft, pick, pathTo(draft, pick)!).find((f) => f.key === 'design');
    };
    expect(designs('first-planet', 'new-station')).toBeUndefined();
    expect((designs(null, 'first-station') as { options: { value: string }[] }).options.map((o) => o.value)).not.toContain('port');
  });
});

describe('moving things', () => {
  it('takes a whole route along, or one corner of it', () => {
    const draft = added(blank(), 'freighters');
    const pick: Pick = { ground: null, list: 'freighters', id: 'new-cargo-ship' };
    const [a, b] = draft.freighters[0]!.route as unknown as [Path, Path];
    const moved = move(draft, pick, [Number(a[0]) + 5000, Number(a[2])]).freighters[0]!.route;
    expect(moved[1]).toEqual([Number(b[0]) + 5000, b[1], b[2]]);
    expect(move(draft, pick, [1, 2], 1).freighters[0]!.route).toEqual([a, [1, b[1], 2], ...draft.freighters[0]!.route.slice(2)]);
  });

  it('keeps a comet going round its star, and things inside a sphere inside it', () => {
    const draft = added(blank(), 'comets');
    const [x, , z] = draft.comets[0]!.position;
    const turned = move(draft, { ground: null, list: 'comets', id: 'new-comet' }, [-z, x]);
    expect(problemsWith(turned).filter((p) => p.includes('towards'))).toEqual([]);
    const { system, sphere } = SYSTEMS.flatMap((s) => s.spheres.map((o) => ({ system: s, sphere: o })))[0]!;
    const held = system.stations.find((s) => Math.hypot(...s.position.map((n, i) => n - sphere.position[i]!)) < sphere.radius)!;
    const after = move(system, { ground: null, list: 'spheres', id: sphere.id }, [sphere.position[0] + 700, sphere.position[2]]);
    expect(after.stations.find((s) => s.id === held.id)!.position[0]).toBe(held.position[0] + 700);
  });
});
