import { isSealed } from '../sim/gates';
import { type SystemDef, isCrossroads } from '../sim/system';
import { type MappedSystem, chartedIn, galaxyChart, galaxyLayout, knownDoors, knownRaces } from '../sim/galaxy';
import { GOODS, type GoodId } from '../sim/goods';
import { type Vec3, distance, vec } from '../sim/math';
import { forwardOf } from '../sim/ship';
import { activeTales, objective } from '../sim/stories';
import { SIGHTS } from '../sim/sights';
import { called, factionOf, levelWith } from '../sim/factions';
import { type Universe, exitOf, isBanished, systemNow } from '../sim/travel';
import type { Trip } from '../sim/trips';
import { type Place, type World, knownPlaces } from '../sim/world';
import { EDGE } from '../sim/ground';
import { paintLand } from '../render/land-picture';
import type { RaceDef } from '../sim/race/events';
import { surfaceId } from '../sim/surface';
import { h, s } from './dom';
import { JournalSheet } from './journal';
import { type Label, type View, drawOrbits, drawPlace, nightShade, onChart, putLabels, raceFlag, scaleBar, viewOfAll, zoomView } from './chart';
import { formatDistance, labelOf, minutes } from './hud';
import { keyCap, meaningOf, press } from './keys';
import { ordinal } from './race-screen';
import { onTouch } from './touch';

/** The author of the ready-made systems. */
const OURS = 'Uniting Space';

export type MapTab = 'system' | 'galaxy' | 'journal';
const TABS: Record<MapTab, { name: string; key: string }> = { system: { name: 'Solar system', key: 'KeyM' }, galaxy: { name: 'Galaxy', key: 'KeyJ' }, journal: { name: 'Journal', key: 'Comma' } };

export interface MapEvents {
  onChoose(place: Place): void;
  /** Send the autopilot there. */
  onFly(place: Place): void;
  /** Send the autopilot somewhere that may be in another system. */
  onTrip(trip: Trip): void;
  /** Make every wormhole lead to this system, or put them back to normal. */
  onCourse(system: string | null): void;
  onClose(): void;
}

const KINDS: Record<Place['kind'], string> = {
  sight: 'Sight', star: 'Star', planet: 'Planet', station: 'Station', field: 'Asteroid field', wormhole: 'Wormhole', cloud: 'Plasma cloud',
  sphere: 'Dyson sphere', freighter: 'Cargo ship', ring: 'Robot ring', comet: 'Comet', hole: 'Black hole', derelict: 'Wreck', fortress: 'Fortress', ruin: 'Ancient ruin', nest: 'Nest', warren: 'Tunnels', train: 'Train', image: 'Reflection',
};
/** Which names go on first where there is not room for all. */
const IMPORTANCE: Place['kind'][] = ['star', 'station', 'planet', 'sight', 'warren', 'sphere', 'fortress', 'ruin', 'nest', 'wormhole', 'hole', 'comet', 'derelict', 'ring', 'cloud', 'field', 'freighter', 'train', 'image'];
const MOST_ZOOM = 30;
/** How far in pixels the mouse may slip during a click before it moves the chart: from empty space, and from a place. */
const SLIP = { space: 5, place: 16 };

const listGoods = (goods: readonly GoodId[]): string => goods.map((id) => GOODS[id].name.toLowerCase()).join(', ');

/** The maps of the solar system and of the galaxy, and the journal beside them. The game waits while they are open. */
export class MapScreen {
  private readonly root = document.getElementById('map')!;
  private readonly chart = s('svg', { class: 'chart', role: 'group' });
  private readonly side = h('div', { className: 'side' });
  private readonly journal: JournalSheet;
  private universe!: Universe;
  private tab: MapTab = 'system';
  private place: Place | null = null;
  private system: string | null = null;
  private view: View = { x: 0, z: 0, scale: 1, width: 1, height: 1 };
  private fitted = 1;
  private layout: Map<string, { x: number; y: number }> | null = null;
  /** The press under way: where it was last, what it began on, and whether it has become a drag. */
  private drag: { x: number; y: number; id: string | null; moved: boolean } | null = null;
  /** Fingers on the chart, for pinching. */
  private readonly fingers = new Map<number, { x: number; y: number }>();
  /** How a phone, which is too small to show the whole galaxy at once, has moved it about. */
  private sky = { x: 0, y: 0, zoom: 1 };

  constructor(private readonly events: MapEvents) {
    this.journal = new JournalSheet({ onTrip: (trip) => this.events.onTrip(trip), onCourse: (id) => this.events.onCourse(id) });
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.repeat && !['Equal', 'Minus'].includes(e.code)) return;
      const does = meaningOf(e.code);
      if (does === 'Escape') this.events.onClose();
      else if (does === 'KeyM' || does === 'KeyJ' || does === 'Comma') {
        const tab = (Object.keys(TABS) as MapTab[]).find((id) => TABS[id].key === does)!;
        if (tab === this.tab) this.events.onClose();
        else this.show(tab);
      }
      else if (does === 'KeyP' && this.tab === 'system' && this.place) this.events.onFly(this.place);
      else if (e.code === 'Equal' || e.code === 'NumpadAdd') this.zoom(1.4);
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.zoom(1 / 1.4);
      else return;
      e.preventDefault();
      // The flight controls listen to the same keys, and would open the map again at once.
      e.stopImmediatePropagation();
    }, { capture: true });
    new ResizeObserver(() => {
      if (this.isOpen && this.tab !== 'journal') this.fit();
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
        // Down on a planet it is a map of that instead.
        id === 'system' && this.universe.current.ground ? this.universe.current.def.name : TABS[id].name, keyCap(TABS[id].key));
      return button;
    }));
    // Esc closes it as well, but takes the pilot out of full screen while it is at it.
    const header = h('header', {}, tabs, h('button', { type: 'button', className: 'close', onclick: () => this.events.onClose() }, 'Close', keyCap(TABS[tab].key)));
    if (tab === 'journal') {
      this.root.replaceChildren(header, this.journal.open(this.universe));
      this.root.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus();
      return;
    }
    const zoom = h('div', { className: 'zoom', hidden: tab !== 'system' && !onTouch() },
      h('button', { type: 'button', textContent: '+', ariaLabel: 'Zoom in', onclick: () => this.zoom(1.4) }),
      h('button', { type: 'button', textContent: '\u2212', ariaLabel: 'Zoom out', onclick: () => this.zoom(1 / 1.4) }),
      h('button', { type: 'button', textContent: 'Show all', onclick: () => this.fit() }));
    this.root.replaceChildren(
      header,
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
    const lift = (e: PointerEvent): void => void this.fingers.delete(e.pointerId);
    window.addEventListener('pointerup', lift);
    window.addEventListener('pointercancel', lift);
    chart.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      // A second finger makes it a pinch, which is never a tap.
      if (this.fingers.size > 1 && this.drag) return void (this.drag.moved = true);
      const id = (e.target as Element).closest('[data-id]')?.getAttribute('data-id') ?? null;
      this.drag = { x: e.clientX, y: e.clientY, id, moved: false };
    });
    chart.addEventListener('pointermove', (e) => {
      if (this.pinch(e)) return;
      const { drag } = this;
      if (!drag || e.buttons === 0 || (this.tab !== 'system' && !onTouch())) return;
      const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
      if (!drag.moved && Math.hypot(dx, dy) < (drag.id ? SLIP.place : SLIP.space)) return;
      if (!drag.moved) chart.setPointerCapture(e.pointerId);
      this.drag = { ...drag, x: e.clientX, y: e.clientY, moved: true };
      if (this.tab === 'system') {
        this.view.x -= dx / this.view.scale;
        this.view.z += dy / this.view.scale;
      } else {
        this.sky.x += dx;
        this.sky.y += dy;
      }
      this.draw();
    });
    chart.addEventListener('click', (e) => {
      const { id, moved } = this.drag ?? { id: null, moved: false };
      this.drag = null;
      if (moved || !id) return;
      if (this.tab === 'galaxy') return this.pickSystem(id);
      const place = knownPlaces(this.world).find((p) => p.id === id);
      if (!place) return;
      this.pickPlace(place);
      if (e.detail === 2) this.events.onFly(place);
    });
  }

  /** Zooms by how far two fingers move apart, about the middle of them. True if that is what is happening. */
  private pinch(e: PointerEvent): boolean {
    if (!this.fingers.has(e.pointerId) || this.fingers.size !== 2) return false;
    const spread = (): number => {
      const [a, b] = [...this.fingers.values()];
      return Math.max(20, Math.hypot(a!.x - b!.x, a!.y - b!.y));
    };
    const before = spread();
    const { left, top } = this.chart.getBoundingClientRect();
    this.fingers.set(e.pointerId, { x: e.clientX - left, y: e.clientY - top });
    const [a, b] = [...this.fingers.values()];
    this.zoom(spread() / before, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
    return true;
  }

  private size(): { width: number; height: number } {
    return { width: this.chart.clientWidth || 900, height: this.chart.clientHeight || 700 };
  }

  /** Shows every known place at once. */
  private fit(): void {
    this.sky = { x: 0, y: 0, zoom: 1 };
    // On a planet that is the whole of the land, right up to the edge.
    this.view = viewOfAll(this.world.ground ? [{ position: vec(), radius: EDGE }] : [{ position: this.world.ship.position, radius: 0 }, ...knownPlaces(this.world)], this.size());
    this.fitted = this.view.scale;
    this.draw();
  }

  private zoom(by: number, x?: number, y?: number): void {
    if (this.tab === 'journal') return;
    if (this.tab !== 'system') {
      if (!onTouch()) return;
      const { width, height } = this.size();
      const { sky } = this;
      const zoom = Math.min(8, Math.max(1, sky.zoom * by));
      // Whatever is under the fingers stays there.
      const [fx, fy] = [(x ?? width / 2) - width / 2, (y ?? height / 2) - height / 2];
      const grow = zoom / sky.zoom;
      this.sky = { zoom, x: fx - (fx - sky.x) * grow, y: fy - (fy - sky.y) * grow };
      return this.draw();
    }
    this.view = zoomView(this.view, by, this.fitted * 0.6, this.fitted * MOST_ZOOM, x, y);
    this.draw();
  }

  // The solar system ---------------------------------------------------------------------------

  private pickPlace(place: Place): void {
    this.place = place;
    this.events.onChoose(place);
    this.draw();
  }

  private at(p: Vec3): [number, number] {
    return onChart(this.view, p);
  }

  private drawSystem(): void {
    const { world, place } = this;
    const { ship } = world;
    const places = knownPlaces(world);
    const labels: Label[] = [];
    const wanted = new Set(activeTales(world).map((t) => objective(world, t)?.place));
    const shapes = [...places].sort((a, b) => b.radius - a.radius).map((p) => {
      const [x, y] = this.at(p.position);
      const { nodes, clear } = drawPlace(world, p, this.view);
      labels.push({ id: p.id, text: labelOf(p), x, y, clear: clear + (this.racesAt(p).length > 0 ? 12 : 0), className: p === place ? 'picked' : p.charted ? '' : 'faint', must: p === place || wanted.has(p) });
      return s('g', { 'data-id': p.id, class: `spot${p === place ? ' picked' : ''}` },
        ...nodes,
        p === place ? s('circle', { cx: x, cy: y, r: clear + 5, class: 'ring' }) : null,
        wanted.has(p) ? s('circle', { cx: x, cy: y, r: clear + 9, class: 'step' }) : null,
        this.racesAt(p).length > 0 ? raceFlag(x + clear * 0.5, y - clear * 0.6) : null,
        s('circle', { cx: x, cy: y, r: Math.max(clear, 13), class: 'touch' }));
    });
    const rank = new Map(places.map((p) => [labelOf(p), IMPORTANCE.indexOf(p.image?.kind ?? p.kind) + (p.charted ? 0 : 20)]));
    labels.sort((a, b) => Number(b.must) - Number(a.must) || rank.get(a.text)! - rank.get(b.text)!);

    const [sx, sy] = this.at(ship.position);
    const nose = forwardOf(ship);
    const turn = (Math.atan2(nose.x, nose.z) * 180) / Math.PI;
    const route = place ? this.at(place.position) : null;
    this.chart.replaceChildren(
      nightShade(),
      ...this.drawLand(),
      ...drawOrbits(world, places, this.view),
      ...shapes,
      route ? s('line', { x1: sx, y1: sy, x2: route[0], y2: route[1], class: 'course' }) : '',
      s('path', { d: 'M0-11 8 9 0 4-8 9Z', class: 'ship', transform: `translate(${sx} ${sy}) rotate(${turn})` }),
      ...putLabels([{ text: 'You', x: sx, y: sy, clear: 10, className: 'you', must: true }, ...labels], this.view),
      scaleBar(this.view),
    );

    const sorted = [...places].sort((a, b) => this.rangeTo(a) - this.rangeTo(b));
    this.side.replaceChildren(
      place && places.includes(place) ? this.placeDetails(place) : h('p', { className: 'note', textContent: 'Pick a place to see more about it.' }),
      h('ul', {}, ...sorted.map((p) => this.row(p.id, p === place, p.charted, labelOf(p), formatDistance(this.rangeTo(p)), () => this.pickPlace(p), this.racesAt(p).length > 0))),
    );
  }

  /** The hills and seas of the planet, the way round the sights, and where the land ends. */
  private drawLand(): SVGElement[] {
    const { ground } = this.world;
    if (!ground) return [];
    const { url, reach } = paintLand(this.world);
    const [x, y] = this.at(vec(-reach, 0, reach));
    const size = reach * 2 * this.view.scale;
    const [cx, cy] = this.at(vec());
    const r = EDGE * this.view.scale;
    return [
      s('image', { href: url, x, y, width: size, height: size, preserveAspectRatio: 'none' }),
      s('polyline', { points: ground.def.trail.map(([px, pz]) => this.at(vec(px, 0, pz)).join()).join(' '), class: 'trail' }),
      s('circle', { cx, cy, r, class: 'edge' }),
      s('path', { id: 'edge-way', d: `M${cx - r - 9} ${cy}a${r + 9} ${r + 9} 0 0 1 ${(r + 9) * 2} 0`, fill: 'none' }),
      s('text', { class: 'edge-name' }, s('textPath', { href: '#edge-way', startOffset: '50%' }, 'Bad weather. The land ends here')),
    ];
  }

  private rangeTo(p: Place): number {
    return Math.max(0, distance(p.position, this.world.ship.position) - p.radius);
  }

  private row(key: string, picked: boolean, bright: boolean, name: string, note: string, onclick: () => void, race = false): HTMLLIElement {
    const button = h('button', { type: 'button', className: bright ? 'charted' : '', ariaPressed: String(picked), onclick },
      h('span', {}, name, race ? this.smallFlag() : null), h('span', { textContent: note }));
    button.dataset.key = key;
    return h('li', {}, button);
  }

  private smallFlag(): SVGElement {
    return s('svg', { viewBox: '-1 -20 17 21', width: 14, height: 17, class: 'chart small-flag', role: 'img', 'aria-label': 'Race here' }, raceFlag(0, 0));
  }

  /** The races that the pilot knows of on a planet, or at a town while down on one. */
  private racesAt(p: Place): RaceDef[] {
    const { world, universe } = this;
    return knownRaces(universe, systemNow(universe)).filter((r) => (world.ground ? r.surface === world.def.id && r.station === p.id : r.surface === surfaceId(world.def.id, p.id)));
  }

  /** One line about a race, and how the pilot did in it. */
  private aboutRace(r: RaceDef): HTMLElement {
    const best = this.world.pilot.races[r.id];
    const did = !best ? 'Not flown yet' : r.chase ? (best.place === 1 ? 'You won it' : 'Not won yet') : best.place === 1 ? 'You won it' : `Your best is ${ordinal(best.place)}`;
    return h('p', { className: 'race' }, this.smallFlag(), h('span', { textContent: `${r.name.replace(/[!?]$/, '')}. ${did}.` }));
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
      if (p.hasLand) facts.push(...this.landing(p));
    }
    return h('div', { className: 'details' },
      h('h3', { textContent: labelOf(p) }),
      h('p', { className: 'kind', textContent: `${p.debris ? 'Debris field' : p.water ? 'Water, with no planet' : p.kind === 'wormhole' && p.hull ? 'Ancient gate' : KINDS[p.image && !p.charted ? p.image.kind : p.kind]}, ${formatDistance(this.rangeTo(p))} away` }),
      h('p', { textContent: p.charted ? p.description : 'Fly close to put it on your charts.' }),
      ...steps.map((textContent) => h('p', { className: 'step', textContent })),
      ...facts.map((textContent) => h('p', { className: 'fact', textContent })),
      ...this.racesAt(p).map((r) => this.aboutRace(r)),
      h('div', { className: 'actions' }, this.action('Fly there', 'fly', () => this.events.onFly(p), 'KeyP')));
  }

  /** What there is to do down on a planet. */
  private landing(p: Place): string[] {
    const { def, pilot } = this.world;
    const { land } = def.planets.find((x) => x.id === p.id)!;
    const towns = land!.stations.map((x) => x.name);
    const seen = pilot.taken.filter((t) => t.startsWith(`sight:${def.id}/${p.id}/`)).length;
    return [
      `You can go down to it: fly into its air.${towns.length > 0 ? ` You can dock at ${towns.join(' and ')} there.` : ''}`,
      `${seen} of ${SIGHTS} sights seen.`,
    ];
  }

  private action(text: string, key: string, onclick: () => void, shortcut: string | null = null, quiet = false): HTMLButtonElement {
    const button = h('button', { type: 'button', className: quiet ? '' : 'go', onclick }, text, shortcut ? keyCap(shortcut) : null);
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
    const { sky } = this;
    const edge = onTouch() ? { x: 120, y: 70 } : { x: 260, y: 220 };
    const scale = Math.min((width - edge.x) / Math.max(0.01, right - left), (height - edge.y) / Math.max(0.01, bottom - top), 300) * sky.zoom;
    const at = (id: string): [number, number] => {
      const p = this.layout!.get(id)!;
      return [width / 2 + sky.x + (p.x - (left + right) / 2) * scale, height / 2 + sky.y + (p.y - (top + bottom) / 2) * scale];
    };
    const line = (from: string, to: string, name: string): SVGElement => {
      const [[x1, y1], [x2, y2]] = [at(from), at(to)];
      return s('line', { x1, y1, x2, y2, class: name });
    };
    const known = new Map(systems.map((x) => [x.def.id, x]));
    // A crossroads leads to more places than there is room to label.
    const crowded = systems.filter((x) => !x.discovered).length > 8;
    const shrink = systems.length > 14 ? 0.62 : 1;
    const sizeOf = (x: MappedSystem): number => (x.discovered ? 9 + x.def.star.radius / 1500 : 11) * shrink;
    const doorTo = (id: string): string => { const l = links.find((x) => x.to === id); return l?.door.name ?? ''; };
    const here = systemNow(universe).id;
    this.chart.replaceChildren(
      ...links.map((l) => line(l.from, l.to, known.get(l.from)!.discovered && known.get(l.to)!.discovered ? `link${isCrossroads(known.get(l.from)!.def) || isCrossroads(known.get(l.to)!.def) ? ' thread' : ''}` : 'link unknown')),
      universe.bound ? line(here, universe.bound, 'course') : '',
      ...systems.map((x) => {
        const [cx, cy] = at(x.def.id);
        const { id, star } = x.def;
        const r = sizeOf(x);
        return s('g', { 'data-id': id, class: `spot${id === system ? ' picked' : ''}` },
          x.discovered ? s('circle', { cx, cy, r: r * 2.2, fill: star.colour, opacity: 0.14 }) : null,
          x.discovered ? s('circle', { cx, cy, r, fill: star.colour }) : s('circle', { cx, cy, r, class: 'unseen' }),
          id === system ? s('circle', { cx, cy, r: r * 2.2 + 5, class: 'ring' }) : null,
          x.discovered && knownRaces(universe, x.def).length > 0 ? raceFlag(cx + r * 0.9, cy - r * 0.9) : null,
          s('circle', { cx, cy, r: r * 2.2, class: 'touch' }));
      }),
      // Names go on last, so that nothing covers them.
      ...systems.flatMap((x) => {
        const [cx, cy] = at(x.def.id);
        const { id, name } = x.def;
        const y = cy + sizeOf(x) * 2.2 + 18;
        return [
          s('text', { x: cx, y, class: id === system ? 'big picked' : x.discovered ? 'big' : 'big faint' }, x.discovered ? name : crowded && id !== system ? '' : 'Not yet discovered'),
          id === here || id === universe.bound ? s('text', { x: cx, y: y + 20, class: 'you' }, id === here ? 'You are here' : 'Your course') : '',
        ];
      }),
    );

    const picked = system ? known.get(system) : undefined;
    this.side.replaceChildren(
      picked ? this.systemDetails(picked) : h('p', { className: 'note', textContent: 'Pick a system to see more about it.' }),
      h('ul', {}, ...systems.map((x) => this.row(x.def.id, x.def.id === system, x.discovered, x.discovered ? x.def.name : 'Not yet discovered',
        x.def.id === here ? 'You are here' : x.def.id === universe.bound ? 'Your course' : x.discovered ? '' : doorTo(x.def.id), () => this.pickSystem(x.def.id), x.discovered && knownRaces(universe, x.def).length > 0))),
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
    const homes = def.factions.filter((f) => f.home).map(called);
    const head = [h('h3', { textContent: def.name }), text(`${charted} of ${total} places charted`, 'kind'), text(def.description),
      // Players are always credited for their systems, as the licence of those asks.
      ...(def.author === OURS ? [] : [text(`Made by ${def.author}.`, 'fact')]),
      ...(homes.length > 0 ? [text(`Home of ${homes.length < 2 ? homes[0] : `${homes.slice(0, -1).join(', ')} and ${homes.at(-1)}`}.`, 'fact')] : []), ...this.racesIn(def)];
    if (def === universe.current.def) return h('div', { className: 'details' }, ...head, text(galaxyChart(universe).systems.length > 1
      ? 'You are here.' : 'You are here. Wormholes lead to other systems, but some are hidden: ' + (onTouch() ? 'scan as you fly.' : `scan with ${press('KeyV')} as you fly.`), 'fact'));
    if (isBanished(universe, def.id)) {
      return h('div', { className: 'details' }, ...head, text(`You lost a duel here, and cannot come back for another ${minutes(universe.current.pilot.banished[def.id]!)}.`, 'fact'));
    }
    if (universe.bound !== def.id) {
      return h('div', { className: 'details' }, ...head, text('Set a course and any wormhole will take you here.', 'fact'),
        h('div', { className: 'actions' }, this.action('Set course', 'course', () => this.setCourse(def.id))));
    }
    const nearest = this.nearestDoor();
    return h('div', { className: 'details' }, ...head,
      text(nearest ? 'Course set. Any wormhole will take you here.' : 'Course set, but you have not found a wormhole in this system yet. ' + (onTouch() ? 'Scan for one as you fly.' : `Scan for one with ${press('KeyV')} as you fly.`), 'fact'),
      h('div', { className: 'actions' },
        nearest ? this.action(`Fly to ${labelOf(nearest)}`, 'course', () => this.events.onFly(nearest)) : null,
        this.action('Clear course', 'clear', () => this.setCourse(null), null, true)));
  }

  /** The races known in a system, each with a way back to it. */
  private racesIn(def: SystemDef): HTMLElement[] {
    const { universe } = this;
    const planetOf = (r: RaceDef): SystemDef['planets'][number] => def.planets.find((p) => r.surface === surfaceId(def.id, p.id))!;
    return knownRaces(universe, def).map((r) => {
      const planet = planetOf(r);
      const town = planet.land!.stations.find((x) => x.id === r.station)!;
      const line = this.aboutRace(r);
      line.append(h('span', { className: 'town', textContent: `${town.name}, on ${planet.name}` }));
      if (!isBanished(universe, def.id)) line.append(this.action('Fly there', `race-${r.id}`, () => this.events.onTrip({ system: def.id, planet: planet.id, station: town.id, name: town.name }), null, true));
      return line;
    });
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
