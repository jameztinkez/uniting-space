import { GOODS, GOOD_IDS, type GoodId, holdUsed } from '../sim/goods';
import { fitPart, gearProblem, partProblem, toggleGear } from '../sim/market';
import { GEAR, GEAR_IDS, PARTS, type PartId, SLOTS, SLOT_NAMES, gearKey, powerSupply, powerUse } from '../sim/parts';
import { type Buyer, buyersOf, notePrices } from '../sim/prices';
import type { Trip } from '../sim/trips';
import type { World } from '../sim/world';
import { h, s } from './dom';
import { keyCap, meaningOf, press } from './keys';
import { onTouch } from './touch';

const credits = (n: number): string => `${n.toLocaleString('en-GB')} cr`;

const ago = (seconds: number): string => {
  const n = Math.floor(seconds / 60);
  return n < 1 ? 'just now' : n < 60 ? `${n} min ago` : n < 120 ? 'an hour ago' : `${Math.floor(n / 60)} hours ago`;
};

export interface InventoryEvents {
  /** Something on the ship was swapped. */
  onFit(): void;
  /** The pilot wants to be flown to a buyer. */
  onTrip(trip: Trip): void;
  /** Why the autopilot could not go there, or null. */
  tripProblem(trip: Trip): string | null;
}

/** The ship and everything aboard. It is the same in flight and at a station, except that parts can only be swapped while docked. */
export class Inventory {
  /** The cargo whose buyers are on show. */
  private chosen: GoodId | null = null;

  constructor(private readonly events: InventoryEvents, private readonly redraw: () => void) {}

  sheet(world: World): Node[] {
    if (world.docked) notePrices(world);
    const aboard = GOOD_IDS.filter((id) => world.hold[id]);
    if (!this.chosen || !aboard.includes(this.chosen)) this.chosen = null;
    return [
      h('section', { className: 'cargo' },
        h('h3', { textContent: `Hold: ${holdUsed(world.hold)} of ${world.stats.holdSize}` }),
        fullness(world),
        aboard.length === 0 ? h('p', { className: 'note', textContent: 'Your hold is empty. Mine for something, buy something, or shoot somebody and pick up the pieces.' })
          : h('ul', { className: 'options wide' }, ...aboard.flatMap((id) => this.cargo(world, id)))),
      h('section', {}, h('h3', { textContent: 'Ship' }), drawShip(world),
        world.docked ? null : h('p', { className: 'note', textContent: 'You can swap parts and equipment when you are docked at a station.' }),
        h('ul', { className: 'options wide' }, ...SLOTS.flatMap((slot) => this.slot(world, slot))),
      ),
      h('section', {}, h('h3', { textContent: 'Equipment' }),
        world.pilot.gear.length === 0 ? h('p', { className: 'note', textContent: 'None yet. Stations sell it.' })
          : h('ul', { className: 'options wide' }, ...GEAR_IDS.filter((id) => world.pilot.gear.includes(id)).map((id) => {
            const fitted = world.pilot.loadout.gear.includes(id);
            return this.row(world, id, GEAR[id].name, `${onTouch() ? 'Uses' : `Key ${press(`Digit${gearKey(id)}`)}, uses`} ${GEAR[id].power} power`, fitted, fitted ? 'Remove' : 'Fit', gearProblem(world, id), () => toggleGear(world, id));
          })),
        h('p', { className: 'note', textContent: `The engine gives ${powerSupply(world.pilot.loadout)} power, and ${powerUse(world.pilot.loadout)} of it is in use.` })),
    ];
  }

  private button(text: string, key: string, action: () => void, problem: string | null = null): HTMLButtonElement {
    const button = h('button', { type: 'button', textContent: text, onclick: problem === null ? action : null });
    button.dataset.key = key;
    if (problem !== null) {
      button.ariaDisabled = 'true';
      button.title = problem;
    }
    return button;
  }

  private row(world: World, key: string, name: string, detail: string, fitted: boolean, label: string, problem: string | null, swap: () => boolean): HTMLLIElement {
    return h('li', { className: fitted ? 'fitted' : '' },
      h('div', {}, h('strong', { textContent: name }), h('p', { className: problem ? 'problem' : 'detail', textContent: problem ?? detail })),
      world.docked ? this.button(label, `own-${key}`, () => {
        if (swap()) this.events.onFit();
        this.redraw();
      }, problem) : fitted ? h('span', { className: 'detail', textContent: 'Fitted' }) : null);
  }

  /** What is in a slot, then whatever else the pilot owns that would go there. */
  private slot(world: World, slot: (typeof SLOTS)[number]): HTMLElement[] {
    const { pilot } = world;
    const now = pilot.loadout.parts[slot];
    const spare = pilot.parts.filter((id) => PARTS[id].slot === slot && id !== now);
    return [now, ...spare].map((id: PartId) => this.row(world, id, `${SLOT_NAMES[slot]}: ${PARTS[id].name}`, PARTS[id].note, id === now, id === now ? 'Fitted' : 'Fit',
      id === now ? null : partProblem(world, id), () => id !== now && fitPart(world, id)));
  }

  private cargo(world: World, id: GoodId): HTMLElement[] {
    const count = world.hold[id]!;
    const buyers = buyersOf(world, id);
    const open = this.chosen === id;
    const best = buyers[0];
    const toggle = this.button(open ? 'Hide buyers' : 'Who buys it?', `cargo-${id}`, () => {
      this.chosen = open ? null : id;
      this.redraw();
    });
    toggle.ariaExpanded = String(open);
    const row = h('li', { className: open ? 'fitted' : '' },
      h('div', {}, h('strong', { textContent: `${count} ${GOODS[id].name.toLowerCase()}` }),
        h('p', { className: 'detail', textContent: best ? `Best price you have seen: ${credits(best.price)} each at ${best.name}` : 'You have not been to a station that buys it yet' })),
      toggle);
    // Clicking anywhere on the cargo does the same.
    row.classList.add('pick');
    row.addEventListener('click', (e) => { if (!(e.target instanceof HTMLButtonElement)) toggle.click(); });
    return open ? [row, h('li', { className: 'buyers' }, this.buyers(world, buyers, count))] : [row];
  }

  private buyers(world: World, buyers: Buyer[], count: number): Node {
    if (buyers.length === 0) return h('p', { className: 'note', textContent: 'Dock at a station and it will show up here with its prices.' });
    const here = world.def.ground?.system ?? world.def.id;
    return h('table', {},
      h('thead', {}, h('tr', {}, ...['Station', 'Each', 'All of it', 'Seen', ''].map((textContent) => h('th', { textContent, scope: 'col' })))),
      h('tbody', {}, ...buyers.map((buyer) => {
        const system = buyer.system === here ? 'In this system' : world.network.find((n) => n.id === buyer.system)?.name ?? 'Somewhere far off';
        const trip: Trip = { system: buyer.system, planet: buyer.planet, station: buyer.station, name: buyer.name };
        const docked = world.docked?.id === buyer.station && buyer.system === here;
        return h('tr', {},
          h('th', { scope: 'row' }, buyer.name, h('small', { textContent: system })),
          h('td', { textContent: credits(buyer.price) }), h('td', { textContent: `about ${credits(buyer.price * count)}` }),
          h('td', { textContent: ago(buyer.age) }),
          h('td', {}, docked ? 'You are here' : this.button('Fly there', `trip-${buyer.system}-${buyer.station}`, () => this.events.onTrip(trip), this.events.tripProblem(trip))));
      })));
  }
}

const fullness = (world: World): HTMLElement => {
  const share = Math.min(1, holdUsed(world.hold) / world.stats.holdSize);
  const bar = h('i', { className: 'fullness', ariaHidden: 'true' }, h('b'));
  bar.style.setProperty('--share', `${share * 100}%`);
  return bar;
};

/** The ship from above, in its own colours. Each part looks different when a different one is fitted. */
const drawShip = (world: World): SVGSVGElement => {
  const { parts, colours, gear } = world.pilot.loadout;
  const has = (word: string): boolean => Object.values(parts).some((id) => id.includes(word));
  const shape = (points: string, fill: string): SVGElement => s('polygon', { points, fill, stroke: 'rgb(236 231 220 / 0.45)', 'stroke-width': 1.2, 'stroke-linejoin': 'round' });
  const both = (points: [number, number][], fill: string): SVGElement[] => [1, -1].map((side) => shape(points.map(([x, y]) => `${x * side},${y}`).join(' '), fill));
  const swept = has('wings-swept') || has('umbra');
  const wings: [number, number][] = swept ? [[14, -16], [78, 48], [78, 60], [14, 34]] : has('wings-broad') ? [[14, -20], [104, 6], [104, 32], [14, 32]] : [[14, -14], [84, 22], [84, 40], [14, 32]];
  const bay = has('hold-110') ? 27 : has('hold-') && !has('hold-30') ? 21 : 15;
  const engine = has('colossus') || has('lodestar') ? 13 : has('kestrel') ? 10 : 8;
  const flame = has('thrusters-standard') ? 14 : has('thrusters-long') ? 26 : 22;
  const label = `Your ship from above: ${SLOTS.map((slot) => `${SLOT_NAMES[slot].toLowerCase()} ${PARTS[parts[slot]].name}`).join(', ')}`;
  return s('svg', { class: 'plan', viewBox: '-120 -84 240 172', role: 'img', 'aria-label': label },
    ...both([[engine * 0.6, 50], [engine * 2.2, 50], [engine * 1.4, 50 + flame]], colours.thrusters ?? '#8fd0ff'),
    ...both(wings, colours.wings ?? '#9aa3ad'),
    ...both([[wings[1]![0] - 5, wings[1]![1] - 16], [wings[1]![0], wings[1]![1] - 16], [wings[1]![0], wings[2]![1]], [wings[1]![0] - 5, wings[2]![1]]], colours.lasers ?? '#d8d2c4'),
    ...both([[4, 26], [4 + engine * 2, 26], [4 + engine * 2, 52], [4, 52]], colours.engine ?? '#6c747d'),
    shape(`${-bay},-12 ${bay},-12 ${bay},30 ${-bay},30`, colours.hold ?? '#7d858e'),
    shape('0,-76 9,-48 14,-14 11,42 -11,42 -14,-14 -9,-48', colours.hull ?? '#c9ced4'),
    shape('0,-54 5,-38 4,-22 -4,-22 -5,-38', '#14202c'),
    ...(gear.includes('turret') ? [s('circle', { cx: 0, cy: 8, r: 7, fill: colours.turret ?? '#d8d2c4', stroke: '#14202c' })] : []));
};

/** The inventory as a screen of its own, for use in flight. */
export class InventoryScreen {
  private readonly root = document.getElementById('inventory')!;
  private readonly inventory: Inventory;
  private world!: World;

  constructor(events: InventoryEvents, private readonly onClose: () => void) {
    this.inventory = new Inventory(events, () => this.draw());
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || e.ctrlKey || e.metaKey || e.altKey || e.repeat || !['Digit9', 'Escape'].includes(meaningOf(e.code) ?? '')) return;
      e.preventDefault();
      // The flight controls listen to the same keys, and would open it again at once.
      e.stopImmediatePropagation();
      this.onClose();
    }, { capture: true });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(world: World): void {
    this.world = world;
    this.root.hidden = false;
    this.draw();
    this.root.querySelector<HTMLElement>('.leave')?.focus();
  }

  close(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  private draw(): void {
    const focused = (document.activeElement as HTMLElement | null)?.dataset.key;
    const scrolled = this.root.querySelector('.sheet')?.scrollTop ?? 0;
    const leave = h('button', { type: 'button', className: 'leave', textContent: 'Close', onclick: () => this.onClose() }, keyCap('Digit9'));
    leave.dataset.key = 'leave';
    const sheet = h('div', { className: 'sheet' }, ...this.inventory.sheet(this.world));
    this.root.replaceChildren(
      h('header', {}, h('div', {}, h('h2', { textContent: 'Inventory' }), h('p', { textContent: `You have ${credits(this.world.pilot.credits)}. Everything waits while you look.` })), leave), sheet);
    sheet.scrollTop = scrolled;
    if (focused) this.root.querySelector<HTMLElement>(`[data-key="${focused}"]`)?.focus();
  }
}
