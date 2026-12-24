import { HOME_REPO, approvedPlanets } from '../data/community';
import { FILES, loadSystems } from '../data/systems';
import { STARTER_SHIP } from '../sim/ship';
import { type SystemDef, SystemFileError, toVec } from '../sim/system';
import { canLand, surfaceOf } from '../sim/surface';
import { type World, createWorld } from '../sim/world';
import { type Label, type View, drawOrbits, drawPlace, nightShade, onChart, putLabels, scaleBar, viewOfAll, zoomView } from '../ui/chart';
import { type Child, h, s } from '../ui/dom';
import { LISTS, type ListName, type Path, type Pick, type PlanetFile, type Problem, add, addPlanet, change, copyOf, fileText, idFrom, listsIn, move, nameOf, newDraft, openFile, pathTo, planetFileOf, problemsIn, readPlanetFile, remove, rename, valueAt, whyNotAdd } from './draft';
import { foldAll, renderField } from './fields';
import { formFor, isListName, stepOf } from './form';
import { type Design, forgetDesign, keepDesign, loadDesigns, newKey } from './store';
import { paintLand } from '../render/land-picture';
import { planetUnready, unready } from './submit';

const SHIPPED = new Set(FILES.map((f) => f.system.id));
const MOST_UNDO = 100;
const SYSTEM: Pick = { ground: null, list: 'system', id: '' };
const same = (a: Pick, b: Pick): boolean => a.list === b.list && a.id === b.id && a.ground === b.ground;

interface Drag {
  pick: Pick | null;
  corner: number | null;
  /** From the pointer to the middle of the thing, so that it does not jump. */
  offset: [number, number];
  start: [number, number];
  last: [number, number];
  moved: boolean;
}

/** The page where players make their own solar systems. */
export class Designer {
  private readonly root = document.getElementById('designer')!;
  private readonly chart = s('svg', { class: 'chart', role: 'group', 'aria-label': 'Chart of the system. Drag things to move them.' });
  private readonly list = h('nav', { className: 'things', ariaLabel: 'Everything in the system' });
  private readonly form = h('section', { className: 'form', ariaLabel: 'Details' });
  private readonly bar = h('header', {});
  private readonly trouble = h('div', { className: 'trouble', role: 'status' });
  private readonly adding = h('div', { className: 'adding', hidden: true });
  private readonly sending = h('section', { className: 'sending', hidden: true, ariaLabel: 'Send it in' });
  private key = '';
  private draft!: SystemDef;
  private pick: Pick = SYSTEM;
  private ground: string | null = null;
  private past: SystemDef[] = [];
  private future: SystemDef[] = [];
  private problems: Problem[] = [];
  private showProblems = false;
  private kept = true;
  private news = '';
  private view: View = { x: 0, z: 0, scale: 0.001, width: 900, height: 700 };
  private fitted = 0.001;
  private world: World | null = null;
  private drag: Drag | null = null;

  constructor() {
    this.listen();
    new ResizeObserver(() => {
      if (this.draft && this.chart.isConnected) this.fit();
    }).observe(this.chart);
    const last = new URLSearchParams(location.search).get('design');
    const design = last ? loadDesigns().find((d) => d.key === last) : undefined;
    if (design) this.open(design);
    else this.welcome();
  }

  // Choosing a design --------------------------------------------------------------------------

  private welcome(problem = ''): void {
    const designs = loadDesigns();
    const author = h('input', { type: 'text', id: 'author', maxLength: 40, value: designs.find((d) => d.draft.author !== 'Anonymous')?.draft.author ?? '', autocomplete: 'name' });
    const name = h('input', { type: 'text', id: 'name', maxLength: 40 });
    const base = h('select', { id: 'base' }, h('option', { value: '', textContent: 'An empty system, with a star, a planet and a station' }),
      ...FILES.map(({ system }) => h('option', { value: system.id, textContent: `A copy of ${(system as unknown as SystemDef).name}, to take apart` })));
    const begin = h('form', { className: 'begin' },
      h('label', { htmlFor: 'name', textContent: 'Name of the system' }), name,
      h('label', { htmlFor: 'author', textContent: 'Your name, as players will see it' }), author,
      h('label', { htmlFor: 'base', textContent: 'Start from' }), base,
      h('button', { type: 'submit', className: 'go', textContent: 'Start designing' }));
    begin.addEventListener('submit', (e) => {
      e.preventDefault();
      const [title, by] = [name.value.trim() || 'My System', author.value.trim() || 'Anonymous'];
      const from = base.value && loadSystems().find((x) => x.id === base.value);
      this.open({ key: newKey(), draft: from ? copyOf(from, title, by, this.reserved()) : newDraft(title, by, this.reserved()), changed: 0 });
      this.commit(this.draft, this.pick, false);
    });
    this.root.replaceChildren(h('main', { className: 'welcome' },
      h('h1', { textContent: 'Design a solar system' }),
      h('p', { className: 'intro', textContent: 'Place stars, planets and stations, decide who lives there and what they say, then fly round it.' }),
      problem ? h('p', { className: 'bad', role: 'alert', textContent: problem }) : null,
      h('div', { className: 'ways' },
        begin,
        h('div', {},
          h('h2', { textContent: 'Your designs' }),
          designs.length > 0 ? h('ul', { className: 'designs' }, ...designs.map((d) => this.designRow(d))) : h('p', { className: 'note', textContent: 'Nothing here yet. They are kept in this browser, and you can save them as files.' }),
          this.opener())),
      h('p', {}, h('a', { href: './index.html', textContent: 'Back to the game' }))));
    name.focus();
  }

  private designRow(design: Design): HTMLLIElement {
    let sure = false;
    const bin = h('button', { type: 'button', textContent: 'Delete', ariaLabel: `Delete ${design.draft.name}` });
    bin.addEventListener('click', () => {
      if (!sure) {
        sure = true;
        bin.textContent = 'Delete for good?';
        return;
      }
      forgetDesign(design.key);
      this.welcome();
    });
    return h('li', {}, h('button', { type: 'button', className: 'name', onclick: () => this.open(design) },
      h('strong', { textContent: design.draft.name }), h('span', { textContent: new Date(design.changed).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) })), bin);
  }

  private opener(): HTMLElement {
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    file.addEventListener('change', async () => {
      const [chosen] = file.files ?? [];
      if (!chosen) return;
      try {
        this.open({ key: newKey(), draft: openFile(await chosen.text()), changed: 0 });
        this.commit(this.draft, this.pick, false);
      } catch (e) {
        this.welcome(e instanceof SystemFileError ? `${chosen.name} could not be opened: ${e.problems.slice(0, 3).join('; ')}.` : `${chosen.name} could not be opened.`);
      }
    });
    return h('p', {}, file, h('button', { type: 'button', textContent: 'Open a file', onclick: () => file.click() }));
  }

  /** Ids that belong to other systems. */
  private reserved(): Set<string> {
    return new Set([...SHIPPED, ...loadDesigns().filter((d) => d.key !== this.key).map((d) => d.draft.id)]);
  }

  private open({ key, draft }: Design): void {
    Object.assign(this, { key, draft, pick: SYSTEM, ground: null, past: [], future: [], showProblems: false, news: '' });
    this.sending.hidden = true;
    foldAll();
    history.replaceState(null, '', `?design=${key}`);
    const zoom = h('div', { className: 'zoom' },
      h('button', { type: 'button', textContent: '+', ariaLabel: 'Zoom in', onclick: () => this.zoom(1.4) }),
      h('button', { type: 'button', textContent: '\u2212', ariaLabel: 'Zoom out', onclick: () => this.zoom(1 / 1.4) }),
      h('button', { type: 'button', textContent: 'Show all', onclick: () => this.fit() }));
    this.root.replaceChildren(this.bar, h('div', { className: 'body' }, this.list, h('div', { className: 'frame' }, this.chart, this.trouble, zoom, this.adding, this.sending), this.form));
    this.refresh();
    this.fit();
  }

  // Changing it --------------------------------------------------------------------------------

  private commit(next: SystemDef, pick: Pick = this.pick, undoable = true): void {
    if (undoable && next !== this.draft) {
      this.past = [...this.past.slice(-MOST_UNDO), this.draft];
      this.future = [];
    }
    this.draft = next;
    this.pick = pick;
    this.kept = keepDesign(this.key, next);
    this.refresh();
  }

  private travel(from: SystemDef[], to: SystemDef[]): void {
    const next = from.pop();
    if (!next) return;
    to.push(this.draft);
    this.commit(next, pathTo(next, this.pick) ? this.pick : SYSTEM, false);
  }

  private set(path: Path, value: unknown): void {
    const top = pathTo(this.draft, this.pick)!;
    const within = path.slice(top.length);
    try {
      if (within.length === 1 && within[0] === 'name') {
        const renamed = rename(this.draft, this.pick, String(value), this.reserved());
        this.commit(renamed.draft, renamed.pick);
      } else if (path.at(-1) === 'do') {
        const step = path.slice(0, -1);
        this.commit(change(this.draft, step, stepOf(this.draft, valueAt(this.draft, step) as Record<string, unknown>, String(value))));
      } else if (path.at(-1) === 'route' && Array.isArray(value) && value.length === 1) {
        const [x, y, z] = (valueAt(this.draft, top) as { position: [number, number, number] }).position;
        const far = this.pick.ground === null ? 8000 : 2500;
        this.commit(change(this.draft, path, [[x, y, z], [x + far, y, z], [x + far, y, z + far], [x, y, z + far]]));
      } else {
        let next = change(this.draft, path, value);
        // A station cannot do both with the same goods.
        const other = within[0] === 'sells' ? 'wants' : within[0] === 'wants' ? 'sells' : null;
        const clash = other && (valueAt(next, [...top, other]) as string[] | undefined);
        if (clash) next = change(next, [...top, other], clash.filter((g) => !(value as string[]).includes(g)));
        this.commit(next);
      }
    } catch (e) {
      if (!(e instanceof SystemFileError)) throw e;
      this.tell(`That cannot be: ${e.problems[0]}.`);
      this.refresh();
    }
  }

  private tell(news: string): void {
    this.news = news;
    this.drawTrouble();
  }

  private addNew(list: ListName): void {
    const result = add(this.draft, this.ground, list, [this.view.x, this.view.z]);
    this.adding.hidden = true;
    if (result) this.commit(result.draft, result.pick);
    else this.tell('There is no room left for that. Move something out of the way first.');
  }

  private choose(pick: Pick): void {
    this.pick = pick;
    if (pick.ground !== this.ground && (pick.ground !== null || isPlace(pick))) this.lookAt(pick.ground);
    this.news = '';
    this.refresh();
  }

  /** Looks at open space, or at the surface of a planet. */
  private lookAt(ground: string | null): void {
    this.ground = ground;
    this.buildWorld();
    this.fit();
  }

  // Drawing ------------------------------------------------------------------------------------

  private refresh(): void {
    if (this.ground !== null && !this.draft.planets.some((p) => p.id === this.ground && p.land)) this.ground = null;
    this.problems = problemsIn(this.draft);
    this.buildWorld();
    this.drawBar();
    this.drawChart();
    this.drawTrouble();
    // The browser is still moving the focus from the control that changed, so wait for it to settle.
    setTimeout(() => this.keepingFocus(() => {
      this.drawList();
      this.drawForm();
    }));
  }

  private keepingFocus(draw: () => void): void {
    const id = document.activeElement?.id;
    const scrolled = [this.form.scrollTop, this.list.scrollTop];
    draw();
    [this.form.scrollTop, this.list.scrollTop] = scrolled as [number, number];
    if (id && document.activeElement?.id !== id) document.getElementById(id)?.focus({ preventScroll: true });
  }

  private buildWorld(): void {
    const planet = this.draft.planets.find((p) => p.id === this.ground);
    const def = planet && canLand(planet) ? surfaceOf(this.draft, planet) : this.draft;
    try {
      this.world = createWorld(def, STARTER_SHIP);
      for (const p of this.world.places) p.charted = true;
    } catch (e) {
      // Half made things can be too odd to build. The last good picture stays up until they are put right.
      console.warn(e);
    }
  }

  private drawBar(): void {
    const { problems } = this;
    const fly = h('button', { type: 'button', className: 'go', textContent: 'Test flight', onclick: () => {
      if (problems.length === 0) window.open(`./index.html?design=${this.key}`, 'uniting-space-test');
      else {
        this.showProblems = true;
        this.tell('Put these right before you fly.');
      }
    } });
    this.bar.replaceChildren(
      h('div', { className: 'what' }, h('h1', { textContent: this.draft.name }),
        h('p', { className: this.kept ? 'note' : 'bad', textContent: this.kept ? 'Kept in this browser' : 'This browser has no room to keep it. Save it as a file.' })),
      h('div', { className: 'actions' },
        h('button', { type: 'button', textContent: 'Undo', title: 'Ctrl Z', disabled: this.past.length === 0, onclick: () => this.travel(this.past, this.future) }),
        h('button', { type: 'button', textContent: 'Redo', title: 'Ctrl Shift Z', disabled: this.future.length === 0, onclick: () => this.travel(this.future, this.past) }),
        h('button', { type: 'button', textContent: 'All designs', onclick: () => {
          history.replaceState(null, '', location.pathname);
          this.welcome();
        } }),
        h('button', { type: 'button', textContent: 'Save as a file', onclick: () => this.saveFile(`${this.draft.id}.json`, fileText(this.draft)) }),
        h('button', { type: 'button', textContent: 'Send it in', onclick: () => this.sendIn('systems', this.draft.id, fileText(this.draft), unready(this.draft, SHIPPED)) }), fly));
  }

  /** Shows what is left to do before something can be sent in, or how to send it. */
  private sendIn(folder: 'systems' | 'planets', id: string, text: string, left: string[]): void {
    const what = folder === 'systems' ? 'system' : 'planet';
    const copied = h('span', { className: 'note', role: 'status' });
    const copy = async (): Promise<void> => {
      try {
        await navigator.clipboard.writeText(text);
        copied.textContent = 'Copied';
      } catch {
        copied.textContent = 'The browser would not copy it. Save it as a file, and copy it from there.';
      }
    };
    const close = h('button', { type: 'button', textContent: 'Close', onclick: () => { this.sending.hidden = true; } });
    this.sending.replaceChildren(h('h2', { textContent: `Send in this ${what}` }), ...(left.length > 0
      ? [h('p', { textContent: 'A few things first:' }), h('ul', {}, ...left.map((textContent) => h('li', { textContent })))]
      : [h('p', { textContent: `Once it is approved, everyone who plays gets this ${what}. After that it cannot be changed, but you can take it down and send in another. You need a GitHub account, and your name there will be public.` }),
        h('p', {}, `The ${what} stays yours, and carries your name. Sending it in means that anyone may use it if they credit you, including in versions of this game that show adverts or cost money. `,
          h('a', { href: 'https://creativecommons.org/licenses/by/4.0/', target: '_blank', rel: 'noopener', textContent: 'The licence is CC BY 4.0' }), '.'),
        h('ol', {},
          h('li', {}, h('button', { type: 'button', textContent: 'Copy the file', onclick: () => void copy() }), copied),
          h('li', {}, h('a', { href: `https://github.com/${HOME_REPO}/new/main/community/${folder}?filename=${id}.json`, target: '_blank', rel: 'noopener', textContent: 'Open a new file on GitHub' }), ' and paste it in.'),
          h('li', { textContent: 'Choose Propose changes, then Create pull request.' }))]), close);
    this.adding.hidden = true;
    this.sending.hidden = false;
    close.focus();
  }

  private bringPlanet(file: PlanetFile): void {
    const result = addPlanet(this.draft, file, [this.view.x, this.view.z]);
    this.adding.hidden = true;
    if (result) this.commit(result.draft, result.pick);
    else this.tell('There is no room left for that planet.');
  }

  private planetOpener(): HTMLElement[] {
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    file.addEventListener('change', async () => {
      const [chosen] = file.files ?? [];
      if (!chosen) return;
      try {
        this.bringPlanet(readPlanetFile(JSON.parse(await chosen.text())));
      } catch {
        this.adding.hidden = true;
        this.tell(`${chosen.name} is not the file of a planet.`);
      }
    });
    return [file, h('button', { type: 'button', onclick: () => file.click() }, h('strong', { textContent: 'Planet from a file' }))];
  }

  private saveFile(name: string, text: string): void {
    const link = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    if (this.problems.length > 0) this.tell('Saved. It still has things to put right.');
  }

  private drawTrouble(): void {
    const { problems, news } = this;
    const say = problems.length === 0 ? 'Everything fits' : `${problems.length} thing${problems.length === 1 ? '' : 's'} to put right`;
    const toggle = problems.length === 0 ? h('p', { className: 'fine', textContent: say })
      : h('button', { type: 'button', ariaExpanded: String(this.showProblems), textContent: say, onclick: () => { this.showProblems = !this.showProblems; this.drawTrouble(); } });
    this.trouble.replaceChildren(
      ...(news ? [h('p', { className: 'news', textContent: news })] : []), toggle,
      ...(this.showProblems && problems.length > 0 ? [h('ul', {}, ...problems.map((p) => h('li', {},
        p.picks[0] ? h('button', { type: 'button', textContent: p.text, onclick: () => this.choose(p.picks[0]!) }) : p.text)))] : []));
  }

  private drawList(): void {
    const entry = (pick: Pick, name: string): HTMLLIElement => {
      const button = h('button', { type: 'button', textContent: name, ariaPressed: String(same(pick, this.pick)), onclick: () => this.choose(pick) });
      button.id = `pick-${pick.list}-${pick.id}`;
      if (this.problems.some((p) => p.picks.some((x) => same(x, pick)))) button.className = 'wrong';
      return h('li', {}, button);
    };
    const { draft, ground } = this;
    const planet = draft.planets.find((p) => p.id === ground);
    const groups = listsIn(ground).flatMap((list) => {
      const things = (valueAt(draft, ground === null ? [list] : ['planets', draft.planets.indexOf(planet!), 'land', list]) ?? []) as { id: string; name?: string; about?: string }[];
      return things.length === 0 ? [] : [h('h2', { textContent: LISTS[list].many }), h('ul', {}, ...things.map((x) => entry({ ground, list, id: x.id }, nameOf(x))))];
    });
    const more = h('button', { type: 'button', id: 'add', className: 'more', textContent: 'Add something', ariaExpanded: String(!this.adding.hidden), onclick: () => this.toggleAdding() });
    this.list.replaceChildren(more, ...(planet
      ? [h('button', { type: 'button', id: 'back', className: 'more', textContent: 'Back to space', onclick: () => this.choose({ ground: null, list: 'planets', id: planet.id }) }), h('p', { className: 'note', textContent: `On ${planet.name}` })]
      : [h('ul', {}, entry(SYSTEM, 'The system'), entry({ ground: null, list: 'star', id: draft.star.id }, draft.star.name), entry({ ground: null, list: 'spawn', id: 'spawn' }, 'Where pilots start'))]), ...groups);
  }

  private toggleAdding(): void {
    this.adding.hidden = !this.adding.hidden;
    if (this.adding.hidden) return;
    const buttons = listsIn(this.ground).map((list) => {
      const why = whyNotAdd(this.draft, this.ground, list);
      return h('button', { type: 'button', disabled: why !== null, title: why ?? '', onclick: () => this.addNew(list) },
        h('strong', { textContent: LISTS[list].one }), why ? h('span', { textContent: why }) : null);
    });
    const full = whyNotAdd(this.draft, null, 'planets') !== null;
    const shared = this.ground !== null || full ? [] : approvedPlanets().flatMap(({ file }) => {
      try {
        const planet = readPlanetFile(file);
        return [h('button', { type: 'button', onclick: () => this.bringPlanet(planet) }, h('strong', { textContent: planet.planet.name }), h('span', { textContent: `A planet by ${planet.author}` }))];
      } catch {
        return [];
      }
    });
    this.sending.hidden = true;
    this.adding.replaceChildren(...buttons, ...(this.ground !== null || full ? [] : this.planetOpener()), ...shared);
    this.adding.querySelector<HTMLButtonElement>('button:enabled')?.focus();
  }

  private drawForm(): void {
    const { draft, pick } = this;
    const path = pathTo(draft, pick);
    if (!path) return;
    const holder = valueAt(draft, path);
    const events = { onSet: (at: Path, value: unknown) => this.set(at, value), isGrounded: pick.ground !== null && pick.list !== 'raiders' };
    const title = pick.list === 'system' ? 'The system' : pick.list === 'star' ? 'Its star' : pick.list === 'spawn' ? 'Where pilots start' : LISTS[pick.list].one;
    const mine = this.problems.filter((p) => p.picks.some((x) => same(x, pick)));
    const planet = pick.list === 'planets' ? draft.planets.find((p) => p.id === pick.id) : undefined;
    this.form.replaceChildren(
      h('h2', { textContent: title }),
      ...mine.map((p) => h('p', { className: 'bad', textContent: `${p.text}.` })),
      pick.list === 'wormholes' ? h('p', { className: 'note', textContent: 'Where it leads is settled when your system joins the others. Give it at least one.' }) : '',
      ...formFor(draft, pick, path).filter((f) => !(pick.list === 'star' && f.kind === 'point')).map((f) => renderField(f, path, holder, events)),
      planet?.land ? h('button', { type: 'button', id: 'visit', className: 'more', textContent: `Work on the surface of ${planet.name}`, onclick: () => { this.pick = { ground: null, list: 'planets', id: planet.id }; this.lookAt(planet.id); this.refresh(); } }) : '',
      planet ? h('div', { className: 'tools' },
        h('button', { type: 'button', textContent: 'Save this planet as a file', onclick: () => this.saveFile(`${planet.id}.json`, planetText(planetFileOf(draft, planet.id))) }),
        h('button', { type: 'button', textContent: 'Send in this planet', onclick: () => {
          const file = planetFileOf(draft, planet.id);
          this.sendIn('planets', idFrom(planet.name), planetText(file), planetUnready(file));
        } })) : '',
      isListName(pick.list) ? h('button', { type: 'button', id: 'remove', className: 'remove', textContent: 'Take it out', onclick: () => this.commit(remove(draft, pick), SYSTEM) }) : '');
  }

  private at(x: number, z: number): [number, number] {
    return onChart(this.view, { x, z });
  }

  private drawChart(): void {
    const { world, view, draft, ground } = this;
    if (!world) return;
    const labels: Label[] = [];
    const wrong = (pick: Pick): boolean => this.problems.some((p) => p.picks.some((x) => same(x, pick)));
    const spot = (pick: Pick, x: number, y: number, clear: number, name: string, nodes: Child[]): SVGElement => {
      const picked = same(pick, this.pick);
      labels.push({ text: name, x, y, clear, className: picked ? 'picked' : '', must: picked });
      const g = s('g', { class: 'spot', 'data-list': pick.list, 'data-id': pick.id }, ...nodes,
        picked ? s('circle', { cx: x, cy: y, r: clear + 5, class: 'ring' }) : null,
        wrong(pick) ? s('circle', { cx: x, cy: y, r: clear + 9, class: 'wrong' }) : null,
        s('circle', { cx: x, cy: y, r: Math.max(clear, 13), class: 'touch' }));
      return g;
    };
    const lists = listsIn(ground).filter((l) => l !== 'raiders');
    const holder = (ground === null ? draft : draft.planets.find((p) => p.id === ground)!.land!) as unknown as Record<string, { id: string }[]>;
    // The sights of a planet come with it, so they are only there to be built around.
    const sights = world.places.filter((p) => p.kind === 'sight').flatMap((p) => {
      const [x, y] = onChart(view, p.position);
      const { nodes, clear } = drawPlace(world, p, view);
      labels.push({ text: p.name, x, y, clear, className: 'faint', must: false });
      return nodes;
    });
    const places = [...world.places].filter((p) => p.kind !== 'sight' && (p.kind !== 'star' || p.id === world.def.star.id)).sort((a, b) => b.radius - a.radius);
    const shapes = places.map((p) => {
      const list = p.id === draft.star.id ? 'star' as const : lists.find((l) => holder[l]?.some((x) => x.id === p.id))!;
      const [x, y] = onChart(view, p.position);
      const { nodes, clear } = drawPlace(world, p, view);
      return spot({ ground, list, id: p.id }, x, y, clear, p.name, nodes);
    });
    const ships = world.def.raiders.map((r) => {
      const [x, y] = this.at(r.position[0], r.position[2]);
      const owner = draft.factions.find((f) => f.id === r.faction);
      const nodes = [[0, -6], [-6, 4], [6, 4]].slice(0, Math.max(1, r.count)).map(([dx, dy]) => s('path', { d: 'M0-5 4 5 0 3-4 5Z', class: 'raider', style: owner ? `fill: ${owner.colour}` : '', transform: `translate(${x + dx!} ${y + dy!})` }));
      return spot({ ground, list: 'raiders', id: r.id }, x, y, 11, r.name, nodes);
    });
    const [sx, sy] = this.at(world.def.spawn.position[0], world.def.spawn.position[2]);
    const facing = world.places.find((p) => p.id === world.def.spawn.facing)?.position ?? toVec(world.def.star.position);
    const turn = (Math.atan2(facing.x - world.def.spawn.position[0], facing.z - world.def.spawn.position[2]) * 180) / Math.PI;
    const start = spot({ ground: null, list: 'spawn', id: ground === null ? 'spawn' : '' }, sx, sy, 10, ground === null ? 'Pilots start' : 'Pilots come down here', [s('path', { d: 'M0-11 8 9 0 4-8 9Z', class: 'ship', transform: `translate(${sx} ${sy}) rotate(${turn})` })]);
    this.chart.replaceChildren(
      nightShade(), ...(world.def.ground ? [this.groundPicture(world)] : []), ...this.routes(world), ...drawOrbits(world, world.places, view), ...sights as SVGElement[], ...shapes, ...ships, start, ...this.handles(),
      ...putLabels(labels.sort((a, b) => Number(b.must) - Number(a.must)), view), scaleBar(view));
  }

  private groundPicture(world: World): SVGElement {
    const { url, reach } = paintLand(world);
    const [x, y] = this.at(-reach, reach);
    const size = reach * 2 * this.view.scale;
    return s('image', { href: url, x, y, width: size, height: size, preserveAspectRatio: 'none' });
  }

  private routes(world: World): SVGElement[] {
    return [...world.def.freighters, ...world.def.raiders].flatMap((r) => (r.route
      ? [s('polygon', { class: `route${r.id === this.pick.id ? ' picked' : ''}`, points: r.route.map(([x, , z]) => this.at(x, z).join()).join(' ') })] : []));
  }

  /** The points of a route, or the closest point of an orbit, to drag about once their owner is picked. */
  private handles(): SVGElement[] {
    const { draft, pick } = this;
    const path = pick.ground === this.ground ? pathTo(draft, pick) : null;
    const thing = path && (valueAt(draft, path) as { route?: [number, number, number][]; position?: [number, number, number] });
    const points = !thing ? [] : thing.route ?? (pick.list === 'comets' ? [thing.position!] : []);
    return points.map(([x, , z], i) => {
      const [cx, cy] = this.at(x, z);
      return s('circle', { cx, cy, r: 7, class: 'handle', 'data-list': pick.list, 'data-id': pick.id, 'data-corner': i });
    });
  }

  // Moving about -------------------------------------------------------------------------------

  private listen(): void {
    const { chart } = this;
    const pointAt = (e: MouseEvent): [number, number] => {
      const box = chart.getBoundingClientRect();
      const { view } = this;
      return [view.x + (e.clientX - box.left - view.width / 2) / view.scale, view.z - (e.clientY - box.top - view.height / 2) / view.scale];
    };
    chart.addEventListener('wheel', (e) => {
      e.preventDefault();
      const box = chart.getBoundingClientRect();
      this.zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - box.left, e.clientY - box.top);
    }, { passive: false });
    chart.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const hit = (e.target as Element).closest<SVGElement>('[data-list]');
      const pick = hit?.dataset.id ? { ground: hit.dataset.list === 'spawn' || hit.dataset.list === 'star' ? null : this.ground, list: hit.dataset.list as Pick['list'], id: hit.dataset.id } : null;
      const corner = hit?.dataset.corner === undefined ? null : Number(hit.dataset.corner);
      const [x, z] = pointAt(e);
      const from = pick && this.middleOf(pick, corner);
      this.drag = { pick, corner, offset: from ? [from[0] - x, from[1] - z] : [0, 0], start: [e.clientX, e.clientY], last: [e.clientX, e.clientY], moved: false };
      chart.setPointerCapture(e.pointerId);
    });
    chart.addEventListener('pointermove', (e) => {
      const { drag, view } = this;
      if (!drag || e.buttons === 0) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.start[0], e.clientY - drag.start[1]) < 5) return;
      drag.moved = true;
      const [dx, dy] = [e.clientX - drag.last[0], e.clientY - drag.last[1]];
      drag.last = [e.clientX, e.clientY];
      if (drag.pick && this.canMove(drag.pick, drag.corner)) {
        chart.querySelector('.moving')?.remove();
        const [x, y] = this.at(...this.dropAt(pointAt(e), drag));
        chart.append(s('circle', { cx: x, cy: y, r: 16, class: 'moving' }));
      } else {
        this.view = { ...view, x: view.x - dx / view.scale, z: view.z + dy / view.scale };
        this.drawChart();
      }
    });
    chart.addEventListener('pointercancel', () => {
      this.drag = null;
      this.drawChart();
    });
    chart.addEventListener('pointerup', (e) => {
      const { drag } = this;
      this.drag = null;
      if (!drag) return;
      if (!drag.moved) {
        if (drag.pick && drag.corner === null) this.choose(drag.pick);
        return;
      }
      if (!drag.pick || !this.canMove(drag.pick, drag.corner)) return;
      try {
        this.commit(move(this.draft, drag.pick, this.dropAt(pointAt(e), drag), drag.corner), drag.pick);
      } catch (error) {
        if (!(error instanceof SystemFileError)) throw error;
        this.tell('That is too far out.');
        this.drawChart();
      }
    });
    window.addEventListener('keydown', (e) => {
      if (!this.chart.isConnected) return;
      const typing = (e.target as HTMLElement).matches?.('input:not([type=checkbox], [type=range], [type=color]), textarea');
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !typing) {
        e.preventDefault();
        if (e.shiftKey) this.travel(this.future, this.past);
        else this.travel(this.past, this.future);
      } else if (e.code === 'Escape' && !this.sending.hidden) {
        this.sending.hidden = true;
      } else if (e.code === 'Escape' && !this.adding.hidden) {
        this.adding.hidden = true;
        document.getElementById('add')?.focus();
      }
    });
  }

  /** The star stays in the middle, and a comet is moved by the closest point of its orbit. */
  private canMove(pick: Pick, corner: number | null): boolean {
    return pick.list !== 'star' && (pick.list !== 'comets' || corner !== null);
  }

  private middleOf(pick: Pick, corner: number | null): [number, number] | null {
    const path = pathTo(this.draft, pick);
    const thing = path && (valueAt(this.draft, path) as { position?: number[]; route?: number[][] });
    const p = thing && (corner !== null && thing.route ? thing.route[corner] : thing.position ?? thing.route?.[0]);
    return p ? [p[0]!, p[2]!] : null;
  }

  private dropAt([x, z]: [number, number], { offset }: Drag): [number, number] {
    const grid = this.ground === null ? 100 : 50;
    return [x + offset[0], z + offset[1]].map((n) => Math.round(n / grid) * grid) as [number, number];
  }

  private fit(): void {
    const { world } = this;
    if (!world) return;
    const [width, height] = [this.chart.clientWidth || 900, this.chart.clientHeight || 700];
    const routes = [...world.def.freighters, ...world.def.raiders].flatMap((r) => [...(r.route ?? []), ...('position' in r ? [r.position] : [])]);
    // On a planet the whole of the country round the landing is worth seeing, even before there is anything in it.
    const about = world.def.ground ? [{ position: toVec([0, 0, 0]), radius: 11_000 }] : [];
    const spots = [world.def.spawn.position, ...routes].map((p) => ({ position: toVec(p), radius: 0 }));
    this.view = viewOfAll([...world.places.filter((p) => p.kind !== 'star' || !world.def.ground), ...spots, ...about], { width, height });
    this.fitted = this.view.scale;
    this.drawChart();
  }

  private zoom(by: number, x?: number, y?: number): void {
    this.view = zoomView(this.view, by, this.fitted * 0.4, this.fitted * 30, x, y);
    this.drawChart();
  }
}

const planetText = (file: PlanetFile): string => `${JSON.stringify(file, null, 2)}\n`;

const isPlace = (pick: Pick): boolean => pick.list !== 'system' && !['factions', 'people', 'conversations', 'stories'].includes(pick.list);
