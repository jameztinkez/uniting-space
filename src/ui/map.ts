import { isSealed } from '../sim/gates';
import { orbitSamples } from '../sim/comets';
import { type MappedSystem, chartedIn, galaxyChart, galaxyLayout, knownDoors } from '../sim/galaxy';
import { GOODS, type GoodId } from '../sim/goods';
import { type Vec3, clamp, distance, normalize } from '../sim/math';
import { forwardOf } from '../sim/ship';
import { type PlanetDef, toVec } from '../sim/system';
import { activeTales, objective } from '../sim/stories';
import { called, factionOf, levelWith } from '../sim/factions';
import { type Universe, exitOf, systemNow } from '../sim/travel';
import { type Place, type World, knownPlaces } from '../sim/world';
import { type Child, h, s } from './dom';
import { formatDistance, labelOf } from './hud';

export type MapTab = 'system' | 'galaxy';
const TABS: Record<MapTab, { name: string; key: string }> = { system: { name: 'Solar system', key: 'M' }, galaxy: { name: 'Galaxy', key: 'J' } };

export interface MapEvents {
  onChoose(place: Place): void;
  /** Send the autopilot there. */
  onFly(place: Place): void;
  /** Make every wormhole lead to this system, or put them back to normal. */
  onCourse(system: string | null): void;
  onClose(): void;
}

const PLANET_COLOURS: Record<PlanetDef['kind'], string> = {
  terran: '#5aa7d6', lava: '#d9663c', desert: '#d6a765', gas: '#cdaa84', ice: '#c3e2ef',
};
const KINDS: Record<Place['kind'], string> = {
  star: 'Star', planet: 'Planet', station: 'Station', field: 'Asteroid field', wormhole: 'Wormhole', cloud: 'Plasma cloud',
  sphere: 'Dyson sphere', freighter: 'Cargo ship', ring: 'Robot ring', comet: 'Comet', hole: 'Black hole', derelict: 'Wreck', fortress: 'Fortress', ruin: 'Ancient ruin', nest: 'Nest',
};
/** Which names go on first where there is not room for all. */
const IMPORTANCE: Place['kind'][] = ['star', 'station', 'planet', 'sphere', 'fortress', 'ruin', 'nest', 'wormhole', 'hole', 'comet', 'derelict', 'ring', 'cloud', 'field', 'freighter'];
const UNCHARTED = '#7d8194';
const LETTER = 7.4;
const LINE = 17;
const MOST_ZOOM = 30;

interface View {
  /** The point of the system in the middle of the map, seen from above. */
  x: number;
  z: number;
  /** Pixels per metre. */
  scale: number;
}

interface Label {
  text: string;
  x: number;
  y: number;
  /** Room to leave around the thing itself. */
  clear: number;
  className: string;
  must: boolean;
}

const listGoods = (goods: readonly GoodId[]): string => goods.map((id) => GOODS[id].name.toLowerCase()).join(', ');

/** The maps of the solar system and of the galaxy. The game waits while either is open. */
export class MapScreen {
  private readonly root = document.getElementById('map')!;
  private readonly chart = s('svg', { class: 'chart', role: 'group' });
  private readonly side = h('div', { className: 'side' });
  private universe!: Universe;
  private tab: MapTab = 'system';
  private place: Place | null = null;
  private system: string | null = null;
  private view: View = { x: 0, z: 0, scale: 1 };
  private fitted = 1;
  private layout: Map<string, { x: number; y: number }> | null = null;
  private drag: { x: number; y: number; moved: boolean } | null = null;

  constructor(private readonly events: MapEvents) {
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.repeat && !['Equal', 'Minus'].includes(e.code)) return;
      if (e.code === 'Escape') this.events.onClose();
      else if (e.code === 'KeyM' || e.code === 'KeyJ') {
        const tab = e.code === 'KeyM' ? 'system' : 'galaxy';
        if (tab === this.tab) this.events.onClose();
        else this.show(tab);
      }
      else if (e.code === 'KeyP' && this.tab === 'system' && this.place) this.events.onFly(this.place);
      else if (e.code === 'Equal' || e.code === 'NumpadAdd') this.zoom(1.4);
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.zoom(1 / 1.4);
      else return;
      e.preventDefault();
      // The flight controls listen to the same keys, and would open the map again at once.
      e.stopImmediatePropagation();
    }, { capture: true });
    new ResizeObserver(() => {
      if (this.isOpen) this.fit();
    }).observe(this.chart);
    this.listen();
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  private get world(): World {
    return this.universe.current;
  }

  open(universe: Universe, target: Place | null, tab: MapTab): void {
    this.universe = universe;
    this.layout ??= galaxyLayout([...universe.systems.values()]);
    this.place = target;
    this.system = universe.bound ?? systemNow(universe).id;
    this.root.hidden = false;
    this.show(tab);
  }

  close(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  private show(tab: MapTab): void {
    this.tab = tab;
    const tabs = h('div', { className: 'tabs', role: 'tablist' }, ...(Object.keys(TABS) as MapTab[]).map((id) => {
      const button = h('button', { type: 'button', role: 'tab', ariaSelected: String(id === tab), onclick: () => this.show(id) },
        TABS[id].name, h('kbd', { textContent: TABS[id].key }));
      return button;
    }));
    const zoom = h('div', { className: 'zoom', hidden: tab !== 'system' },
      h('button', { type: 'button', textContent: '+', ariaLabel: 'Zoom in', onclick: () => this.zoom(1.4) }),
      h('button', { type: 'button', textContent: '\u2212', ariaLabel: 'Zoom out', onclick: () => this.zoom(1 / 1.4) }),
      h('button', { type: 'button', textContent: 'Show all', onclick: () => this.fit() }));
    this.root.replaceChildren(
      h('header', {}, tabs, h('button', { type: 'button', className: 'close', onclick: () => this.events.onClose() }, 'Close', h('kbd', { textContent: 'Esc' }))),
      h('div', { className: 'body' }, h('div', { className: 'frame' }, this.chart, zoom), this.side),
    );
    this.fit();
    this.root.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus();
  }

  private draw(): void {
    const focused = (document.activeElement as HTMLElement | null)?.dataset.key;
    const scrolled = this.side.querySelector('ul')?.scrollTop ?? 0;
    if (this.tab === 'system') this.drawSystem();
    else this.drawGalaxy();
    const list = this.side.querySelector('ul');
    if (list) list.scrollTop = scrolled;
    if (focused) this.side.querySelector<HTMLElement>(`[data-key="${focused}"]`)?.focus();
  }

  // Moving about -------------------------------------------------------------------------------

  private listen(): void {
    const { chart } = this;
    chart.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.tab === 'system') this.zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY);
    }, { passive: false });
    chart.addEventListener('pointerdown', (e) => {
      this.drag = { x: e.clientX, y: e.clientY, moved: false };
    });
    chart.addEventListener('pointermove', (e) => {
      const { drag } = this;
      if (!drag || e.buttons === 0 || this.tab !== 'system') return;
      const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      if (!drag.moved) chart.setPointerCapture(e.pointerId);
      this.drag = { x: e.clientX, y: e.clientY, moved: true };
      this.view.x -= dx / this.view.scale;
      this.view.z += dy / this.view.scale;
      this.draw();
    });
    chart.addEventListener('click', (e) => {
      const moved = this.drag?.moved;
      this.drag = null;
      const id = (e.target as Element).closest('[data-id]')?.getAttribute('data-id');
      if (moved || !id) return;
      if (this.tab === 'galaxy') return this.pickSystem(id);
      const place = knownPlaces(this.world).find((p) => p.id === id);
      if (!place) return;
      this.pickPlace(place);
      if (e.detail === 2) this.events.onFly(place);
    });
  }

  private size(): { width: number; height: number } {
    return { width: this.chart.clientWidth || 900, height: this.chart.clientHeight || 700 };
  }

  /** Shows every known place at once. */
  private fit(): void {
    const { width, height } = this.size();
    const { ship } = this.world;
    const spots = [{ position: ship.position, radius: 0 }, ...knownPlaces(this.world)];
    const edge = (axis: 'x' | 'z', side: 1 | -1): number => side * Math.max(...spots.map((p) => side * p.position[axis] + p.radius));
    const [left, right, bottom, top] = [edge('x', -1), edge('x', 1), edge('z', -1), edge('z', 1)];
    this.fitted = Math.min((width - 190) / Math.max(1, right - left), (height - 130) / Math.max(1, top - bottom));
    this.view = { x: (left + right) / 2, z: (bottom + top) / 2, scale: this.fitted };
    this.draw();
  }

  /** Zooms about a point on the map, which stays where it is. */
  private zoom(by: number, x = this.size().width / 2, y = this.size().height / 2): void {
    if (this.tab !== 'system') return;
    const { width, height } = this.size();
    const { view } = this;
    const scale = clamp(view.scale * by, this.fitted * 0.6, this.fitted * MOST_ZOOM);
    view.x += (x - width / 2) * (1 / view.scale - 1 / scale);
    view.z -= (y - height / 2) * (1 / view.scale - 1 / scale);
    view.scale = scale;
    this.draw();
  }

  // The solar system ---------------------------------------------------------------------------

  private pickPlace(place: Place): void {
    this.place = place;
    this.events.onChoose(place);
    this.draw();
  }

  private at(p: Vec3): [number, number] {
    const { width, height } = this.size();
    return [width / 2 + (p.x - this.view.x) * this.view.scale, height / 2 - (p.z - this.view.z) * this.view.scale];
  }

  private drawSystem(): void {
    const { world, place } = this;
    const { ship } = world;
    const places = knownPlaces(world);
    const labels: Label[] = [];
    const wanted = new Set(activeTales(world).map((t) => objective(world, t)?.place));
    const shapes = [...places].sort((a, b) => b.radius - a.radius).map((p) => {
      const [x, y] = this.at(p.position);
      const { nodes, clear } = this.glyph(p, x, y);
      labels.push({ text: labelOf(p), x, y, clear, className: p === place ? 'picked' : p.charted ? '' : 'faint', must: p === place || wanted.has(p) });
      return s('g', { 'data-id': p.id, class: `spot${p === place ? ' picked' : ''}` },
        ...nodes,
        p === place ? s('circle', { cx: x, cy: y, r: clear + 5, class: 'ring' }) : null,
        wanted.has(p) ? s('circle', { cx: x, cy: y, r: clear + 9, class: 'step' }) : null,
        s('circle', { cx: x, cy: y, r: Math.max(clear, 13), class: 'touch' }));
    });
    const rank = new Map(places.map((p) => [labelOf(p), IMPORTANCE.indexOf(p.kind) + (p.charted ? 0 : 20)]));
    labels.sort((a, b) => Number(b.must) - Number(a.must) || rank.get(a.text)! - rank.get(b.text)!);

    const [sx, sy] = this.at(ship.position);
    const nose = forwardOf(ship);
    const turn = (Math.atan2(nose.x, nose.z) * 180) / Math.PI;
    const route = place ? this.at(place.position) : null;
    this.chart.replaceChildren(
      this.shades(),
      ...this.orbits(places),
      ...shapes,
      route ? s('line', { x1: sx, y1: sy, x2: route[0], y2: route[1], class: 'course' }) : '',
      s('path', { d: 'M0-11 8 9 0 4-8 9Z', class: 'ship', transform: `translate(${sx} ${sy}) rotate(${turn})` }),
      ...this.putLabels([{ text: 'You', x: sx, y: sy, clear: 10, className: 'you', must: true }, ...labels]),
      this.scaleBar(),
    );

    const sorted = [...places].sort((a, b) => this.rangeTo(a) - this.rangeTo(b));
    this.side.replaceChildren(
      place && places.includes(place) ? this.placeDetails(place) : h('p', { className: 'note', textContent: 'Pick a place to see more about it.' }),
      h('ul', {}, ...sorted.map((p) => this.row(p.id, p === place, p.charted, labelOf(p), formatDistance(this.rangeTo(p)), () => this.pickPlace(p)))),
    );
  }

  private rangeTo(p: Place): number {
    return Math.max(0, distance(p.position, this.world.ship.position) - p.radius);
  }

  private row(key: string, picked: boolean, bright: boolean, name: string, note: string, onclick: () => void): HTMLLIElement {
    const button = h('button', { type: 'button', className: bright ? 'charted' : '', ariaPressed: String(picked), onclick },
      h('span', { textContent: name }), h('span', { textContent: note }));
    button.dataset.key = key;
    return h('li', {}, button);
  }

  private placeDetails(p: Place): HTMLElement {
    const { def } = this.world;
    const facts: string[] = [];
    const steps = activeTales(this.world).filter((t) => objective(this.world, t)?.place === p).map((t) => `${t.def.name}: ${objective(this.world, t)!.task}.`);
    if (p.charted) {
      const station = def.stations.find((x) => x.id === p.id);
      const owner = station && factionOf(this.world, station.faction);
      if (owner) facts.push(`Run by ${called(owner)}. They are ${levelWith(this.world, owner)} towards you.`);
      if (station?.sells?.length) facts.push(`Sells ${listGoods(station.sells)} cheaply.`);
      if (station?.wants?.length) facts.push(`Pays well for ${listGoods(station.wants)}.`);
      const holds = def.fields.find((x) => x.id === p.id && !p.debris)?.yields ?? def.comets.find((x) => x.id === p.id)?.yields;
      if (holds) facts.push(`Holds ${listGoods(holds)}.`);
      if (p.debris) facts.push('The autopilot cannot find a way through debris.');
      const { seal } = p;
      if (seal?.hint && isSealed(p)) facts.push(seal.hint);
      if (p.kind === 'wormhole') facts.push(this.whereTo(p));
    }
    return h('div', { className: 'details' },
      h('h3', { textContent: labelOf(p) }),
      h('p', { className: 'kind', textContent: `${p.debris ? 'Debris field' : p.kind === 'wormhole' && p.hull ? 'Ancient gate' : KINDS[p.kind]}, ${formatDistance(this.rangeTo(p))} away` }),
      h('p', { textContent: p.charted ? p.description : 'Fly close to put it on your charts.' }),
      ...steps.map((textContent) => h('p', { className: 'step', textContent })),
      ...facts.map((textContent) => h('p', { className: 'fact', textContent })),
      h('div', { className: 'actions' }, this.action('Fly there', 'fly', () => this.events.onFly(p), 'P')));
  }

  private action(text: string, key: string, onclick: () => void, shortcut: string | null = null, quiet = false): HTMLButtonElement {
    const button = h('button', { type: 'button', className: quiet ? '' : 'go', onclick }, text, shortcut ? h('kbd', { textContent: shortcut }) : null);
    button.dataset.key = key;
    return button;
  }

  private whereTo(p: Place): string {
    const { bound, systems } = this.universe;
    if (p.seal && isSealed(p)) {
      const key = this.world.pilot.keys.find((k) => k.id === p.seal!.key);
      return key ? `${key.name} fits it. Fly up to it to open it.` : 'Sealed. It needs a key.';
    }
    if (bound) return `Will take you to ${systems.get(bound)!.name}, the course you set.`;
    const exit = exitOf(this.universe, p);
    if (!exit) return 'Leads nowhere, unless you set a course on the galaxy map.';
    return galaxyChart(this.universe).systems.some((x) => x.def === exit.system && x.discovered)
      ? `Leads to ${exit.system.name}.` : 'Leads somewhere you have not been.';
  }

  /** Draws one place, and says how much room it takes. */
  private glyph(p: Place, x: number, y: number): { nodes: Child[]; clear: number } {
    const { def } = this.world;
    const size = p.radius * this.view.scale;
    const known = p.charted;
    switch (p.kind) {
      case 'star': {
        const r = Math.max(size, 6);
        const colour = p.id === def.star.id ? def.star.colour : def.spheres.find((x) => x.core?.id === p.id)?.core?.colour ?? '#ffffff';
        return { clear: r, nodes: [
          p.heatRadius > 0 ? s('circle', { cx: x, cy: y, r: p.heatRadius * this.view.scale, class: 'heat' }) : null,
          s('circle', { cx: x, cy: y, r: r * 1.7, fill: colour, opacity: 0.16 }),
          s('circle', { cx: x, cy: y, r, fill: colour })] };
      }
      case 'planet': {
        const r = Math.max(size, 5);
        const planet = def.planets.find((x) => x.id === p.id)!;
        const [sx, sy] = this.at(toVec(def.star.position));
        const lean = (Math.atan2(sy - y, sx - x) * 180) / Math.PI;
        return { clear: planet.rings ? r * 1.9 : r, nodes: [
          s('circle', { cx: x, cy: y, r, fill: known ? PLANET_COLOURS[planet.kind] : UNCHARTED }),
          s('circle', { cx: 0, cy: 0, r: r + 0.4, fill: 'url(#night)', transform: `translate(${x} ${y}) rotate(${lean})` }),
          planet.rings ? s('ellipse', { cx: x, cy: y, rx: r * 1.8, ry: r * 0.5, class: 'outline', transform: `rotate(-18 ${x} ${y})` }) : null] };
      }
      case 'station':
        if (p.hull?.vast) return { clear: 13, nodes: [
          s('path', { d: `M${x} ${y - 8}l8 8-8 8-8-8Z`, class: known ? 'station' : 'station unknown' }), s('circle', { cx: x, cy: y, r: 11.5, class: known ? 'city' : 'city unknown' })] };
        return { clear: 9, nodes: [s('path', { d: `M${x} ${y - 7}l7 7-7 7-7-7Z`, class: known ? 'station' : 'station unknown' })] };
      case 'wormhole':
        return { clear: p.hull ? 13 : 10, nodes: [
          p.hull ? s('circle', { cx: x, cy: y, r: 11, class: 'gate' }) : null,
          ...(isSealed(p) ? [] : [s('circle', { cx: x, cy: y, r: 8, class: 'wormhole' }), s('circle', { cx: x, cy: y, r: 3.5, class: 'wormhole inner' })])] };
      case 'field': {
        const r = Math.max(size, 9);
        // The same specks each time, spread evenly by the golden angle.
        const specks = Array.from({ length: 22 }, (_, i) => {
          const [a, far] = [i * 2.4 + p.radius, Math.sqrt((i + 0.5) / 22) * r];
          return s('circle', { cx: x + Math.cos(a) * far, cy: y + Math.sin(a) * far, r: 0.9 + (i % 3) * 0.4, fill: p.debris ? '#a2a7b3' : '#b39c84' });
        });
        return { clear: r, nodes: specks };
      }
      case 'cloud': {
        const r = Math.max(size, 9);
        const colour = def.clouds.find((x) => x.id === p.id)?.colour ?? UNCHARTED;
        return { clear: r, nodes: [1, 0.72, 0.42].map((part) => s('circle', { cx: x, cy: y, r: r * part, fill: colour, opacity: 0.2 })) };
      }
      case 'sphere': {
        const r = Math.max(size, 8);
        return { clear: r, nodes: [s('circle', { cx: x, cy: y, r, class: 'sphere' }), s('circle', { cx: x, cy: y, r: r * 0.9, class: 'sphere thin' })] };
      }
      case 'ring': {
        const friendly = this.world.rings.find((x) => x.place === p)?.friendly;
        return { clear: 9, nodes: [s('circle', { cx: x, cy: y, r: 6, class: 'robot', stroke: !known ? UNCHARTED : friendly ? '#6dffb8' : 'var(--red)' })] };
      }
      case 'comet': {
        const comet = this.world.comets.find((x) => x.place === p)!;
        const flat = normalize({ ...comet.tail, y: 0 });
        const long = Math.max(26, comet.def.tail * this.view.scale);
        return { clear: 7, nodes: [
          s('path', { d: `M${x - flat.z * 3} ${y - flat.x * 3}L${x + flat.x * long} ${y - flat.z * long}L${x + flat.z * 3} ${y + flat.x * 3}Z`, fill: comet.def.colour, opacity: 0.45 }),
          s('circle', { cx: x, cy: y, r: 3.5, fill: comet.def.colour })] };
      }
      case 'hole': {
        const r = Math.max(size, 6);
        const colour = known ? def.holes.find((o) => o.id === p.id)!.colour : UNCHARTED;
        return { clear: r + 6, nodes: [
          s('circle', { cx: x, cy: y, r: p.gravityRadius * this.view.scale, class: 'heat' }),
          s('circle', { cx: x, cy: y, r, fill: '#000', stroke: colour, 'stroke-width': 2.5 }),
          s('ellipse', { cx: x, cy: y, rx: r + 7, ry: 3, fill: 'none', stroke: colour, 'stroke-width': 1.5, transform: `rotate(-20 ${x} ${y})` })] };
      }
      case 'fortress': {
        const r = Math.max(size, 9);
        return { clear: r, nodes: [
          s('circle', { cx: x, cy: y, r, class: known ? 'fortress' : 'fortress unknown' }),
          s('line', { x1: x - r, y1: y, x2: x + r, y2: y, class: known ? 'fortress' : 'fortress unknown' }),
        ] };
      }
      case 'nest':
        return { clear: 10, nodes: [s('path', { d: `M${x - 9} ${y - 1}q9 13 18 0`, class: known ? 'nest' : 'nest unknown' }), s('ellipse', { cx: x, cy: y - 1.5, rx: 3.4, ry: 4.4, class: known ? 'egg' : 'egg unknown' })] };
      case 'ruin':
        return { clear: 11, nodes: [s('path', { d: 'M-9 1h18l-9-9ZM-9 3h18l-9 9Z', class: known ? 'ruin' : 'ruin unknown', transform: `translate(${x} ${y - 2})` })] };
      case 'derelict':
        return { clear: 10, nodes: [s('path', { d: 'M-10-3-1-4 1 0-1 4-10 3ZM4-3 10 0 5 4 4 1Z', class: known ? 'derelict' : 'derelict unknown', transform: `translate(${x} ${y})` })] };
      case 'freighter': {
        const turn = (Math.atan2(p.velocity.x, p.velocity.z) * 180) / Math.PI;
        return { clear: 9, nodes: [s('path', { d: 'M0-8 5-2V7H-5V-2Z', class: known ? 'freighter' : 'freighter unknown', transform: `translate(${x} ${y}) rotate(${turn})` })] };
      }
    }
  }

  /** The way round for every comet on the charts. */
  private orbits(places: Place[]): SVGElement[] {
    const star = toVec(this.world.def.star.position);
    return this.world.comets.filter((c) => c.place.charted && places.includes(c.place)).map((c) =>
      s('polygon', { points: orbitSamples(c.def, star, 90).map((p) => this.at(p).join()).join(' '), class: 'orbit' }));
  }

  private shades(): SVGElement {
    // Lit from the right, then turned to face the star.
    return s('defs', {}, s('linearGradient', { id: 'night' },
      s('stop', { offset: 0.1, 'stop-color': '#05070f', 'stop-opacity': 0.85 }),
      s('stop', { offset: 0.75, 'stop-color': '#05070f', 'stop-opacity': 0 })));
  }

  /** Puts each name where it covers nothing already there, leaving out the least important if there is no room. */
  private putLabels(labels: Label[]): SVGElement[] {
    const taken = labels.map(({ x, y }) => ({ left: x - 6, right: x + 6, top: y - 6, bottom: y + 6 }));
    const { width, height } = this.size();
    const drawn: SVGElement[] = [];
    for (const { text, x, y, clear, className, must } of labels) {
      const wide = text.length * LETTER;
      const spots = [
        { x: x + clear + 6 + wide / 2, y }, { x: x - clear - 6 - wide / 2, y }, { x, y: y + clear + 13 }, { x, y: y - clear - 11 },
      ].map((c) => ({ ...c, left: c.x - wide / 2, right: c.x + wide / 2, top: c.y - LINE / 2, bottom: c.y + LINE / 2 }));
      const free = spots.find((b) => b.left > 0 && b.right < width && b.top > 0 && b.bottom < height
        && taken.every((t) => b.right < t.left || b.left > t.right || b.bottom < t.top || b.top > t.bottom));
      const spot = free ?? (must ? spots[0] : undefined);
      if (!spot) continue;
      taken.push(spot);
      drawn.push(s('text', { x: spot.x, y: spot.y, class: className }, text));
    }
    return drawn;
  }

  private scaleBar(): SVGElement {
    const { height } = this.size();
    const longest = 170 / this.view.scale;
    const step = 10 ** Math.floor(Math.log10(longest));
    const metres = [5, 2, 1].map((n) => n * step).find((n) => n <= longest)!;
    const wide = metres * this.view.scale;
    const y = height - 26;
    return s('g', { class: 'scale' },
      s('path', { d: `M24 ${y - 5}v5h${wide}v-5` }),
      s('text', { x: 24 + wide / 2, y: y - 14 }, metres < 1000 ? `${metres} m` : `${metres / 1000} km`));
  }

  // The galaxy ---------------------------------------------------------------------------------

  private pickSystem(id: string): void {
    this.system = id;
    this.draw();
  }

  private drawGalaxy(): void {
    const { universe, system } = this;
    const { systems, links } = galaxyChart(universe);
    const { width, height } = this.size();
    const spots = systems.map(({ def }) => this.layout!.get(def.id)!);
    const [xs, ys] = [spots.map((p) => p.x), spots.map((p) => p.y)];
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const scale = Math.min((width - 260) / Math.max(0.01, right - left), (height - 220) / Math.max(0.01, bottom - top), 300);
    const at = (id: string): [number, number] => {
      const p = this.layout!.get(id)!;
      return [width / 2 + (p.x - (left + right) / 2) * scale, height / 2 + (p.y - (top + bottom) / 2) * scale];
    };
    const line = (from: string, to: string, name: string): SVGElement => {
      const [[x1, y1], [x2, y2]] = [at(from), at(to)];
      return s('line', { x1, y1, x2, y2, class: name });
    };
    const known = new Map(systems.map((x) => [x.def.id, x]));
    const here = systemNow(universe).id;
    this.chart.replaceChildren(
      ...links.map((l) => line(l.from, l.to, known.get(l.from)!.discovered && known.get(l.to)!.discovered ? 'link' : 'link unknown')),
      universe.bound ? line(here, universe.bound, 'course') : '',
      ...systems.map((x) => {
        const [cx, cy] = at(x.def.id);
        const { id, name, star } = x.def;
        const r = x.discovered ? 9 + star.radius / 1500 : 11;
        return s('g', { 'data-id': id, class: `spot${id === system ? ' picked' : ''}` },
          x.discovered ? s('circle', { cx, cy, r: r * 2.2, fill: star.colour, opacity: 0.14 }) : null,
          x.discovered ? s('circle', { cx, cy, r, fill: star.colour }) : s('circle', { cx, cy, r, class: 'unseen' }),
          id === system ? s('circle', { cx, cy, r: r * 2.2 + 5, class: 'ring' }) : null,
          s('text', { x: cx, y: cy + r * 2.2 + 22, class: id === system ? 'big picked' : x.discovered ? 'big' : 'big faint' }, x.discovered ? name : 'Not yet discovered'),
          id === here || id === universe.bound ? s('text', { x: cx, y: cy + r * 2.2 + 42, class: 'you' }, id === here ? 'You are here' : 'Your course') : null,
          s('circle', { cx, cy, r: r * 2.2, class: 'touch' }));
      }),
    );

    const picked = system ? known.get(system) : undefined;
    this.side.replaceChildren(
      picked ? this.systemDetails(picked) : h('p', { className: 'note', textContent: 'Pick a system to see more about it.' }),
      h('ul', {}, ...systems.map((x) => this.row(x.def.id, x.def.id === system, x.discovered, x.discovered ? x.def.name : 'Not yet discovered',
        x.def.id === here ? 'You are here' : x.def.id === universe.bound ? 'Your course' : '', () => this.pickSystem(x.def.id)))),
    );
  }

  private systemDetails({ def, discovered }: MappedSystem): HTMLElement {
    const { universe } = this;
    const text = (textContent: string, className = ''): HTMLElement => h('p', { className, textContent });
    if (!discovered) {
      const way = galaxyChart(universe).links.find((l) => l.to === def.id);
      return h('div', { className: 'details' }, h('h3', { textContent: 'Not yet discovered' }),
        text(way ? `${way.door.name} in ${way.door.system} leads here. Fly through it to see what is on the other side.` : 'Nobody knows the way.'));
    }
    const { charted, total } = chartedIn(universe, def);
    const head = [h('h3', { textContent: def.name }), text(`${charted} of ${total} places charted`, 'kind'), text(def.description)];
    if (def === universe.current.def) return h('div', { className: 'details' }, ...head, text(galaxyChart(universe).systems.length > 1
      ? 'You are here.' : 'You are here. Wormholes lead to other systems, but some are hidden: scan with V as you fly.', 'fact'));
    if (universe.bound !== def.id) {
      return h('div', { className: 'details' }, ...head, text('Set a course and any wormhole will take you here.', 'fact'),
        h('div', { className: 'actions' }, this.action('Set course', 'course', () => this.setCourse(def.id))));
    }
    const nearest = this.nearestDoor();
    return h('div', { className: 'details' }, ...head,
      text(nearest ? 'Course set. Any wormhole will take you here.' : 'Course set, but you have not found a wormhole in this system yet. Scan for one with V as you fly.', 'fact'),
      h('div', { className: 'actions' },
        nearest ? this.action(`Fly to ${labelOf(nearest)}`, 'course', () => this.events.onFly(nearest)) : null,
        this.action('Clear course', 'clear', () => this.setCourse(null), null, true)));
  }

  private setCourse(id: string | null): void {
    this.events.onCourse(id);
    this.draw();
  }

  private nearestDoor(): Place | null {
    const { world } = this;
    const ids = new Set(knownDoors(this.universe, world.def).map((w) => w.id));
    return world.places.filter((p) => ids.has(p.id)).sort((a, b) => this.rangeTo(a) - this.rangeTo(b))[0] ?? null;
  }
}
