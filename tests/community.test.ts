import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMUNITY, approvals, approvedPlanets, approvedSystems } from '../src/data/community';
import { fitTogether } from '../src/data/network';
import { INDEX, chooseRepos, chosenRepos, fetchRepo, fromRepos, loadRepos, repoName } from '../src/data/repos';
import { HOME_SYSTEM, loadSystems } from '../src/data/systems';
import { add, addPlanet, newDraft, planetFileOf, problemsIn, readPlanetFile } from '../src/design/draft';
import { planetUnready, unready } from '../src/design/submit';
import { galaxyChart, isDiscovered } from '../src/sim/galaxy';
import { type SystemDef, networkProblems } from '../src/sim/system';
import { createUniverse, exitOf, jump, setCourse } from '../src/sim/travel';
import { type Folder, approve, checkFolder, printOf, takeDown, wrongChanges } from '../tools/community';

const base = loadSystems();
const shipped = new Set(base.map((s) => s.id));
/** A system that is ready to be sent in. */
const ready = (name = 'Tinker Bay'): any => {
  const draft: any = structuredClone(newDraft(name, 'Sam'));
  Object.assign(draft, { description: 'Mostly tin.' });
  Object.assign(draft.star, { name: 'Solder' });
  Object.assign(draft.planets[0], { name: 'Rivet' });
  Object.assign(draft.stations[0], { name: 'The Bench' });
  return draft;
};
const DOOR = ready().wormholes[0].id;
const SPARE = 'first-light/spare-door';
const blank = { systems: {}, planets: {}, links: [] };
const folder = (systems: Record<string, unknown> = {}, approved: unknown = blank): Folder => ({ systems, planets: {}, approved });
const link = (a: string, b: string) => ({ from: 'test', link: [a, b] as [string, string] });

describe('the community folder in this repository', () => {
  it('is in order', async () => {
    expect((await checkFolder(COMMUNITY, base)).problems).toEqual([]);
    expect(approvals.safeParse(COMMUNITY.approved).success).toBe(true);
    const { extras, links } = approvedSystems();
    expect(fitTogether(base, extras, links).problems).toEqual([]);
    for (const { file } of approvedPlanets()) expect(planetUnready(readPlanetFile(file))).toEqual([]);
  });

  it('has spare wormholes to join new systems to, where pilots will find them', () => {
    const spare = base.flatMap((s) => s.wormholes.filter((w) => !w.leadsTo));
    expect(spare.length).toBeGreaterThanOrEqual(8);
    expect(spare.every((w) => !w.hidden && !w.gate)).toBe(true);
  });
});

describe('fitting systems from players into the network', () => {
  it('adds one that fits, and joins it up both ways', () => {
    const { systems, added, problems } = fitTogether(base, [{ from: 'x', file: ready() }], [link(`tinker-bay/${DOOR}`, SPARE)]);
    expect([problems, added]).toEqual([[], ['tinker-bay']]);
    expect(networkProblems(systems)).toEqual([]);
    const universe = createUniverse(systems, HOME_SYSTEM);
    const door = universe.current.places.find((p) => p.id === 'spare-door')!;
    expect(jump(universe, exitOf(universe, door)!).def.id).toBe('tinker-bay');
    const back = universe.current.places.find((p) => p.id === DOOR)!;
    expect(exitOf(universe, back)?.system.id).toBe(HOME_SYSTEM);
  });

  it('leaves the systems it was given as they were', () => {
    const before = JSON.stringify(base);
    fitTogether(base, [{ from: 'x', file: ready() }], [link(`tinker-bay/${DOOR}`, SPARE)]);
    expect(JSON.stringify(base)).toBe(before);
  });

  it.each<[string, unknown, RegExp]>([
    ['is not a system at all', { hello: 1 }, /x: /],
    ['is nothing', null, /x: /],
    ['has the id of one that ships with the game', { ...ready(), id: 'first-light' }, /share this id/],
    ['has something in the way of something else', (() => { const d = ready(); d.stations[0].position = d.planets[0].position; return d; })(), /overlap/],
    ['has a gate with a key that is nowhere', (() => { const d = ready(); d.wormholes[0].gate = { key: 'no-such-key' }; return d; })(), /no-such-key/],
  ])('leaves out one that %s, and says why', (_, file, why) => {
    const { systems, added, problems } = fitTogether(base, [{ from: 'x', file }, { from: 'y', file: ready('Good One') }], []);
    expect(added).toEqual(['good-one']);
    expect(systems).toHaveLength(base.length + 1);
    expect(problems.join()).toMatch(why);
  });

  it('keeps the first of two with the same id', () => {
    const { added, problems } = fitTogether(base, [{ from: 'x', file: ready() }, { from: 'y', file: ready() }], []);
    expect(added).toEqual(['tinker-bay']);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^y: /);
  });

  it('does not let a system claim a way into another by itself', () => {
    const file = ready();
    file.wormholes[0].leadsTo = { system: 'first-light', wormhole: 'short-way' };
    const { systems, problems } = fitTogether(base, [{ from: 'x', file }], []);
    expect(problems).toEqual([]);
    expect(systems.at(-1)!.wormholes[0]!.leadsTo).toBeUndefined();
  });

  it.each([
    [`tinker-bay/nope`, SPARE, /no wormhole tinker-bay\/nope/],
    [`tinker-bay/${DOOR}`, 'first-light/short-way', /already leads somewhere/],
    [`tinker-bay/${DOOR}`, `nowhere/${DOOR}`, /no wormhole nowhere/],
    [`tinker-bay/${DOOR}`, `tinker-bay/${DOOR}`, /same system/],
  ])('passes over a link from %s to %s', (a, b, why) => {
    const { systems, problems } = fitTogether(base, [{ from: 'x', file: ready() }], [link(a, b)]);
    expect(problems.join()).toMatch(why);
    expect(networkProblems(systems)).toEqual([]);
  });

  it('puts systems the player added themselves on the galaxy map, to set a course for', () => {
    const { systems, added } = fitTogether(base, [{ from: 'x', file: ready() }], []);
    expect(isDiscovered(createUniverse(systems, HOME_SYSTEM), 'tinker-bay')).toBe(false);
    const universe = createUniverse(systems, HOME_SYSTEM, null, added);
    expect(galaxyChart(universe).systems.map((s) => s.def.id)).toContain('tinker-bay');
    setCourse(universe, 'tinker-bay');
    expect(exitOf(universe, universe.current.places.find((p) => p.id === 'spare-door')!)?.system.id).toBe('tinker-bay');
  });
});

describe('repositories of other players', () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  });
  const asked: string[] = [];
  const github = (files: Record<string, unknown>) => async (url: string) => {
    asked.push(url);
    const file = files[url.replace(/^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/HEAD\//, '')];
    return { ok: file !== undefined, status: file === undefined ? 404 : 200, text: async () => (typeof file === 'string' ? file : JSON.stringify(file)) };
  };
  const good = { [INDEX]: { formatVersion: 1, systems: ['maps/tinker-bay.json'], links: [[`tinker-bay/${DOOR}`, SPARE]] }, 'maps/tinker-bay.json': ready() };

  it.each([
    ['sam/space', 'sam/space'], [' https://github.com/sam/space ', 'sam/space'], ['github.com/sam/my.space.git', 'sam/my.space'], ['https://www.github.com/sam/space/', 'sam/space'],
    ['sam', null], ['', null], ['sam/..', null], ['https://example.com/sam/space', null], ['sam/space/tree/main', null], ['-sam/space', null], ['sam/sp ace', null], ['sam/space?x=1', null],
  ])('reads %j as %j', (text, name) => {
    expect(repoName(text)).toBe(name);
  });

  it('fetches what one lists, and fits it in', async () => {
    chooseRepos(['sam/space']);
    const repos = await loadRepos(undefined, github(good));
    expect(repos[0]!.problem).toBeNull();
    expect(asked.every((url) => url.startsWith('https://raw.githubusercontent.com/sam/space/HEAD/'))).toBe(true);
    const { extras, links } = fromRepos(repos);
    expect(fitTogether(base, extras, links)).toMatchObject({ added: ['tinker-bay'], problems: [] });
  });

  it('uses the last copy when GitHub cannot be reached, until the player removes it', async () => {
    chooseRepos(['sam/space']);
    await loadRepos(undefined, github(good));
    const down = async (): Promise<never> => { throw new TypeError('no network'); };
    const [repo] = await loadRepos(undefined, down);
    expect(repo).toMatchObject({ problem: 'GitHub could not be reached.', copy: { systems: [{ path: 'maps/tinker-bay.json' }] } });
    chooseRepos([]);
    expect([chosenRepos(), kept.size]).toEqual([[], 1]);
    expect((await loadRepos(['sam/space'], down))[0]!.copy).toBeNull();
  });

  it.each<[string, Record<string, unknown>, RegExp]>([
    ['no index', {}, /uniting-space\.json is not there/],
    ['an index that is not JSON', { [INDEX]: '<html>' }, /not a JSON file/],
    ['an index of another kind', { [INDEX]: { systems: 'all' } }, /systems/],
    ['a path out of the repository', { [INDEX]: { formatVersion: 1, systems: ['../../other/x.json'] } }, /path/],
    ['an address instead of a path', { [INDEX]: { formatVersion: 1, systems: ['https://example.com/x.json'] } }, /path/],
    ['a file that is missing', { [INDEX]: { formatVersion: 1, systems: ['gone.json'] } }, /gone\.json is not there/],
    ['a file that is far too large', { [INDEX]: { formatVersion: 1, systems: ['a.json'] }, 'a.json': 'x'.repeat(500_000) }, /too large/],
  ])('explains %s', async (_, files, why) => {
    await expect(fetchRepo('sam/space', github(files))).rejects.toThrow(why);
    expect((await loadRepos(['sam/space'], github(files)))[0]).toMatchObject({ copy: null, problem: expect.stringMatching(why) });
  });

  it('ignores names that somebody put in storage by hand', () => {
    kept.set('uniting-space-repos', '["sam/space", "../x", 7, "https://example.com"]');
    expect(chosenRepos()).toEqual(['sam/space']);
    kept.set('uniting-space-repos', 'nonsense');
    expect(chosenRepos()).toEqual([]);
  });
});

describe('sending a system in', () => {
  it('has nothing to say about one that is ready', () => {
    expect(unready(ready(), shipped)).toEqual([]);
  });

  it.each<[string, (d: any) => void, RegExp]>([
    ['a problem', (d) => { d.stations[0].position = d.planets[0].position; }, /Put right/],
    ['a name that is taken', (d) => { d.id = 'first-light'; }, /another name/],
    ['nobody to thank', (d) => { d.author = 'Anonymous'; }, /who made it/],
    ['no description', (d) => { d.description = ' '; }, /Describe/],
    ['no station', (d) => { d.stations = []; d.spawn.facing = undefined; }, /station/],
    ['no way in', (d) => { d.wormholes[0].hidden = true; }, /wormhole/],
    ['a way in that it chose itself', (d) => { d.wormholes[0].leadsTo = { system: 'first-light', wormhole: 'spare-door' }; }, /leadsTo/],
    ['things nobody has named', (d) => { d.planets[0].name = 'New planet 2'; }, /New planet 2/],
  ])('asks about %s', (_, spoil, why) => {
    const draft = ready();
    spoil(draft);
    expect(unready(draft, shipped).join()).toMatch(why);
  });
});

describe('approving', () => {
  const one = (): Folder => folder({ 'tinker-bay': ready() });
  const approved = async (): Promise<Folder> => {
    const f = one();
    return { ...f, approved: await approve(f, base, 'systems/tinker-bay', 'Sam', '2026-12-22', [[`tinker-bay/${DOOR}`, SPARE]]) };
  };

  it('says what is waiting', async () => {
    expect(await checkFolder(one(), base)).toEqual({ problems: [], waiting: ['systems/tinker-bay.json'] });
  });

  it('puts a system in the game, joined to the others', async () => {
    const f = await approved();
    expect(await checkFolder(f, base)).toEqual({ problems: [], waiting: [] });
    expect(f.approved).toMatchObject({ systems: { 'tinker-bay': { owner: 'Sam', on: '2026-12-22' } }, links: [[`tinker-bay/${DOOR}`, SPARE]] });
  });

  it('locks it: any change at all is noticed', async () => {
    const f = await approved();
    (f.systems['tinker-bay'] as any).description = 'Mostly tin!';
    expect((await checkFolder(f, base)).problems.join()).toMatch(/cannot be changed.*Sam/);
  });

  it('does not mind how the file is laid out', async () => {
    expect(await printOf(JSON.parse(JSON.stringify(ready(), null, 7)))).toBe(await printOf(ready()));
  });

  it('refuses one that has nowhere to lead, does not fit, is not there or was approved before', async () => {
    await expect(approve(one(), base, 'systems/tinker-bay', 'Sam', '2026-12-22')).rejects.toThrow(/--link/);
    await expect(approve(one(), base, 'systems/tinker-bay', 'Sam', '2026-12-22', [[`tinker-bay/${DOOR}`, 'first-light/short-way']])).rejects.toThrow(/already leads/);
    await expect(approve(one(), base, 'systems/other', 'Sam', '2026-12-22')).rejects.toThrow(/no systems\/other/);
    await expect(approve(one(), base, 'systems/constructor', 'Sam', '2026-12-22')).rejects.toThrow(/no systems\/constructor/);
    await expect(approve(await approved(), base, 'systems/tinker-bay', 'Sam', '2026-12-22')).rejects.toThrow(/already/);
  });

  it('takes one down with every way to it, after which it can be sent in again', async () => {
    const f = await approved();
    const { approved: left, file } = takeDown(f, 'systems/tinker-bay');
    expect([left, file]).toEqual([blank, 'systems/tinker-bay.json']);
    expect((await checkFolder(folder({}, left), base)).problems).toEqual([]);
    expect((await checkFolder(folder({ 'tinker-bay': { ...ready(), description: 'Now with copper.' } }, left), base)).waiting).toEqual(['systems/tinker-bay.json']);
  });

  it('notices a file with the wrong name, one that is not a system, and one that has gone', async () => {
    expect((await checkFolder(folder({ other: ready() }), base)).problems.join()).toMatch(/should be called tinker-bay\.json/);
    expect((await checkFolder(folder({ other: [] }), base)).problems.length).toBeGreaterThan(0);
    expect((await checkFolder(folder({}, (await approved()).approved), base)).problems.join()).toMatch(/is not there/);
  });

  it('lets others take down what is theirs and nothing else', async () => {
    const { approved: was } = await approved();
    const none = takeDown(await approved(), 'systems/tinker-bay').approved;
    expect(wrongChanges(was, was, 'alex')).toEqual([]);
    expect(wrongChanges(was, none, 'sam')).toEqual([]);
    expect(wrongChanges(was, none, 'alex').join()).toMatch(/only its owner, Sam/);
    expect(wrongChanges(none, was, 'sam').join()).toMatch(/only the owner of the game can approve/);
    const changed: any = structuredClone(was);
    changed.systems['tinker-bay'].print = '0'.repeat(64);
    expect(wrongChanges(was, changed, 'sam').join()).toMatch(/cannot be changed/);
    expect(wrongChanges(was, { ...(was as object), links: [] }, 'sam').join()).toMatch(/where wormholes lead/);
  });
});

describe('sharing a planet', () => {
  const landed = (): SystemDef => {
    const planet = base.flatMap((s) => s.planets.map((p) => ({ s, p }))).find(({ p }) => p.land && p.land.stations.length > 0)!;
    return { ...planet.s, planets: [planet.p, ...planet.s.planets.filter((p) => p !== planet.p)] };
  };

  it.each(base.flatMap((s) => s.planets.map((p) => [s.id, p.id, s] as const)))('takes %s, %s out of its system and into another', (_, id, system) => {
    const file = readPlanetFile(JSON.parse(JSON.stringify(planetFileOf(system, id))));
    const result = addPlanet(newDraft('Somewhere Else', 'Sam'), file, [60_000, 60_000])!;
    expect(problemsIn(result.draft)).toEqual([]);
    expect(result.draft.planets.find((p) => p.id === result.pick.id)).toMatchObject({ name: file.planet.name, radius: file.planet.radius });
    expect(planetUnready(file)).toEqual([]);
  });

  it('gives everything ids of its own, so the same one can be used twice', () => {
    const system = landed();
    const file = planetFileOf(system, system.planets[0]!.id);
    const once = addPlanet(newDraft('Twins', 'Sam'), file, [60_000, 60_000])!;
    const twice = addPlanet(once.draft, file, [-60_000, -60_000])!;
    expect(twice.pick.id).not.toBe(once.pick.id);
    expect(problemsIn(twice.draft)).toEqual([]);
  });

  it('finds no room in a system that is full', () => {
    let draft = newDraft('Full', 'Sam');
    const file = planetFileOf(draft, draft.planets[0]!.id);
    for (let next = add(draft, null, 'planets', [0, 0]); next && draft.planets.length < 16; next = add(draft, null, 'planets', [0, 0])) draft = next.draft;
    expect(addPlanet({ ...draft, planets: Array.from({ length: 16 }, () => draft.planets[0]!) }, file)).toBeNull();
  });

  it('turns away files of other kinds', () => {
    expect(() => readPlanetFile(ready())).toThrow();
    expect(() => readPlanetFile(null)).toThrow();
  });
});
