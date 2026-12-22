import { GOODS, type GoodId, holdSpace, holdUsed } from '../sim/goods';
import {
  MINE_PRICE, buyGoods, buyMine, buyPrice, fitPart, gearPrice, gearProblem, listedGoods, partPrice, partProblem, repaint, sellGoods, sellPrice, sellsHere,
  toggleGear, wantsHere,
} from '../sim/market';
import {
  GEAR, GEAR_IDS, type GearId, PARTS, type Painted, type PartId, SLOTS, SLOT_NAMES, type Slot, gearKey, partsFor, powerSupply, powerUse,
} from '../sim/parts';
import { STARTER_SHIP } from '../sim/ship';
import { type Level, TERMS, called, fineFor, isOutlaw, levelWith, ownerOf, payFine, standingWith } from '../sim/factions';
import type { FactionDef } from '../sim/system';
import type { Place, World } from '../sim/world';
import { h } from './dom';

type Tab = 'trade' | 'ship' | 'equipment' | 'factions';
const TABS: Record<Tab, string> = { trade: 'Trade', ship: 'Ship', equipment: 'Equipment', factions: 'Factions' };

export const credits = (n: number): string => `${n.toLocaleString('en-GB')} cr`;

export interface StationEvents {
  /** Something was bought, sold, fitted or painted. */
  onChange(kind: 'trade' | 'fit' | 'paint'): void;
  onLeave(): void;
}

/** The screen shown while docked: trading on one side, the ship itself in view on the other. */
export class Station {
  private readonly root = document.getElementById('station')!;
  private world!: World;
  private place!: Place;
  private tab: Tab = 'trade';

  constructor(private readonly events: StationEvents) {
    window.addEventListener('keydown', (e) => {
      if (this.root.hidden || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.code !== 'KeyL' && e.code !== 'Escape') return;
      e.preventDefault();
      // The flight controls listen to the same key, and would dock again at once.
      e.stopImmediatePropagation();
      this.events.onLeave();
    }, { capture: true });
  }

  open(world: World, place: Place): void {
    this.world = world;
    this.place = place;
    this.root.hidden = false;
    this.draw();
    this.root.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus();
  }

  close(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  private draw(): void {
    const { pilot, hold, stats } = this.world;
    const owner = ownerOf(this.world, this.place.id);
    const sheets = { trade: () => this.trade(), ship: () => this.ship(), equipment: () => this.equipment(), factions: () => this.factions() };
    const focused = (document.activeElement as HTMLElement | null)?.dataset.key;
    const scrolled = this.root.querySelector('.sheet')?.scrollTop ?? 0;

    const tabs = h('div', { className: 'tabs', role: 'tablist' }, ...(Object.keys(TABS) as Tab[]).map((id) => {
      const tab = this.button(TABS[id], `tab-${id}`, () => {
        this.tab = id;
        this.draw();
      });
      tab.role = 'tab';
      tab.ariaSelected = String(id === this.tab);
      return tab;
    }));
    const leave = this.button('Undock', 'leave', () => this.events.onLeave());
    leave.className = 'leave';
    leave.append(h('kbd', { textContent: 'L' }));

    const sheet = h('div', { className: 'sheet', role: 'tabpanel' }, ...sheets[this.tab]());
    this.root.replaceChildren(
      h('header', {},
        h('div', {}, h('h2', { textContent: this.place.name }), h('p', { textContent: this.place.description }),
          owner && h('p', { className: 'owner' }, swatch(owner), `Run by ${called(owner)}. They are ${levelWith(this.world, owner)} towards you.`)),
        leave),
      h('dl', { className: 'purse' },
        ...fact('Credits', credits(pilot.credits)),
        ...fact('Hold', `${holdUsed(hold)} of ${stats.holdSize}`),
        ...fact('Engine power', `${powerUse(pilot.loadout)} of ${powerSupply(pilot.loadout)} in use`)),
      tabs, sheet,
    );
    sheet.scrollTop = scrolled;
    if (focused) this.root.querySelector<HTMLElement>(`[data-key="${focused}"]`)?.focus();
  }

  private button(text: string, key: string, action: () => void, problem: string | null = null): HTMLButtonElement {
    const button = h('button', { type: 'button', textContent: text, onclick: action });
    button.dataset.key = key;
    // Not `disabled`, so the keyboard keeps its place when the money runs out.
    if (problem !== null) {
      button.ariaDisabled = 'true';
      button.title = problem;
      button.onclick = null;
    }
    return button;
  }

  private act(kind: 'trade' | 'fit', done: boolean): void {
    if (!done) return;
    this.events.onChange(kind);
    this.draw();
  }

  private trade(): Node[] {
    const { world, place } = this;
    const rows = listedGoods(world, place.id).map((good) => this.goodRow(good));
    const head = h('tr', {}, ...['Goods', 'Aboard', 'Buy', 'Sell'].map((t) => h('th', { textContent: t, scope: 'col' })));
    return [
      h('table', {}, h('thead', {}, head), h('tbody', {}, ...rows)),
      h('p', { className: 'note', textContent: 'Buy where something is made and sell where it is wanted. Prices shift as you trade and settle again over time.' }),
    ];
  }

  private goodRow(good: GoodId): HTMLTableRowElement {
    const { world, place } = this;
    const [buy, sell] = [buyPrice(world, place.id, good), sellPrice(world, place.id, good)];
    const made = sellsHere(world, place.id).includes(good);
    const aboard = world.hold[good] ?? 0;
    const tag = made ? 'Made here' : wantsHere(world, place.id).includes(good) ? 'Wanted here' : null;
    const space = holdSpace(world.hold, world.stats);
    const noBuy = space < 1 ? 'Your hold is full' : world.pilot.credits < buy ? 'Not enough credits' : null;
    const noSell = aboard === 0 ? 'None aboard' : null;
    const buying = (n: number, label: string) =>
      this.button(label, `buy-${good}-${label}`, () => this.act('trade', buyGoods(world, place.id, good, n) > 0), noBuy);
    const selling = (n: number, label: string) =>
      this.button(label, `sell-${good}-${label}`, () => this.act('trade', sellGoods(world, place.id, good, n) > 0), noSell);
    const cell = (price: number, ...buttons: HTMLButtonElement[]) => h('td', {}, h('span', { className: 'price', textContent: credits(price) }), ...buttons);
    return h('tr', {},
      h('th', { scope: 'row' }, GOODS[good].name, tag && h('small', { textContent: tag, className: made ? 'made' : 'wanted' })),
      h('td', { textContent: aboard ? String(aboard) : '' }),
      made ? cell(buy, buying(1, '1'), buying(10, '10'), buying(space, 'Max')) : h('td'),
      cell(sell, selling(1, '1'), selling(10, '10'), selling(aboard, 'All')),
    );
  }

  private ship(): Node[] {
    const { stats } = this.world;
    const compare = (name: string, now: number, starter: number, unit = ''): Node[] => {
      const change = Math.round((now / starter - 1) * 100);
      return fact(name, `${Math.round(now).toLocaleString('en-GB')}${unit}`, change === 0 ? '' : `${change > 0 ? '+' : ''}${change}%`);
    };
    return [
      h('dl', { className: 'stats' },
        ...compare('Top speed', stats.maxSpeed, STARTER_SHIP.maxSpeed, ' m/s'),
        ...compare('Boost speed', stats.thrusterSpeed, STARTER_SHIP.thrusterSpeed, ' m/s'),
        ...compare('Warp speed', stats.warpSpeed, STARTER_SHIP.warpSpeed, ' m/s'),
        ...compare('Turning', (stats.yawRate * 180) / Math.PI, (STARTER_SHIP.yawRate * 180) / Math.PI, '°/s'),
        ...compare('Shield', stats.shield, STARTER_SHIP.shield),
        ...compare('Laser damage', stats.laser.damage, STARTER_SHIP.laser.damage)),
      h('section', {}, h('h3', {}, 'Hull', this.colour('hull', 'Hull'))),
      ...SLOTS.map((slot) => this.slot(slot)),
    ];
  }

  private slot(slot: Slot): HTMLElement {
    const { pilot } = this.world;
    const options = partsFor(slot).map((id: PartId) => {
      const part = PARTS[id];
      const fitted = pilot.loadout.parts[slot] === id;
      const problem = partProblem(this.world, id);
      const power = part.power === 0 ? '' : slot === 'engine' ? `Gives ${part.power} power` : `Uses ${part.power} power`;
      return this.option(id, part.name, part.note, power, {
        fitted, label: fitted ? 'Fitted' : pilot.parts.includes(id) ? 'Fit' : `Buy ${credits(partPrice(this.world, id))}`,
        problem: fitted ? null : problem, action: () => this.act('fit', !fitted && fitPart(this.world, id)),
      });
    });
    return h('section', {},
      h('h3', {}, SLOT_NAMES[slot], this.colour(slot, slot === 'thrusters' ? 'Flame' : SLOT_NAMES[slot])),
      h('ul', { className: 'options' }, ...options));
  }

  private equipment(): Node[] {
    const { pilot, arms, stats } = this.world;
    const noMines = arms.mines >= stats.mineCapacity ? 'The rack is full' : pilot.credits < MINE_PRICE ? 'Not enough credits' : null;
    const mines = this.option('mines', 'Mines', 'Dropped behind you. They go off when a raider comes close.', `Key 1, ${arms.mines} of ${stats.mineCapacity} aboard`, {
      fitted: false, label: `Buy ${credits(MINE_PRICE)}`, problem: noMines, action: () => this.act('fit', buyMine(this.world)),
    });
    const items = GEAR_IDS.map((id: GearId) => {
      const gear = GEAR[id];
      const fitted = pilot.loadout.gear.includes(id);
      return this.option(id, gear.name, gear.note, `Key ${gearKey(id)}, uses ${gear.power} power`, {
        fitted, label: fitted ? 'Remove' : pilot.gear.includes(id) ? 'Fit' : `Buy ${credits(gearPrice(this.world, id))}`,
        problem: gearProblem(this.world, id), action: () => this.act('fit', toggleGear(this.world, id)),
      }, id === 'turret' && fitted ? this.colour('turret', 'Turret') : null);
    });
    return [
      h('ul', { className: 'options wide' }, mines, ...items),
      h('p', { className: 'note', textContent: 'Swapping what you own is free at any station. A bigger engine powers more at once.' }),
    ];
  }

  private factions(): Node[] {
    const { world } = this;
    const rows = [...world.def.factions].sort((a, b) => Number(isOutlaw(a)) - Number(isOutlaw(b))).map((faction) => {
      const standing = standingWith(world, faction);
      const level = levelWith(world, faction);
      const fine = fineFor(world, faction);
      const meter = h('i', { className: 'meter', ariaHidden: 'true' }, h('b'));
      meter.style.setProperty('--at', `${(standing + 100) / 2}%`);
      meter.style.setProperty('--colour', faction.colour);
      const rivals = world.def.factions.filter((f) => f !== faction && (f.rivals.includes(faction.id) || faction.rivals.includes(f.id)));
      return h('li', {},
        h('div', {},
          h('strong', {}, swatch(faction), faction.name), h('span', { className: `level ${level}`, textContent: LEVEL_NAMES[level] }),
          h('p', { textContent: faction.description }),
          meter,
          h('p', { className: 'detail', textContent: [MEANING[level], rivals.length > 0 && `At odds with ${rivals.map(called).join(' and ')}.`].filter(Boolean).join(' ') })),
        fine === 0 ? null : this.button(`${isOutlaw(faction) ? 'Buy them off' : 'Pay the fine'} ${credits(fine)}`, `fine-${faction.id}`, () => this.act('trade', payFine(world, faction)),
          world.pilot.credits < fine ? 'Not enough credits' : null));
    });
    if (rows.length === 0) return [h('p', { className: 'note', textContent: 'Nobody in this system has an opinion of you.' })];
    return [
      h('ul', { className: 'options wide' }, ...rows),
      h('p', { className: 'note', textContent: 'Trade with a faction or fight its rivals and it warms to you. Shoot at its ships and it does not. Friends sell parts for less and help you in a fight.' }),
    ];
  }

  private option(
    key: string, name: string, note: string, detail: string,
    { fitted, label, problem, action }: { fitted: boolean; label: string; problem: string | null; action: () => void },
    extra: Node | null = null,
  ): HTMLLIElement {
    const shortOfMoney = problem === 'Not enough credits';
    return h('li', { className: fitted ? 'fitted' : '' },
      h('div', {},
        h('strong', { textContent: name }), extra,
        h('p', { textContent: note }),
        h('p', { className: problem && !shortOfMoney ? 'problem' : 'detail', textContent: problem && !shortOfMoney ? problem : detail })),
      this.button(label, `fit-${key}`, action, problem));
  }

  private colour(item: Painted, name: string): HTMLLabelElement {
    const input = h('input', { type: 'color', value: this.world.pilot.loadout.colours[item] });
    input.dataset.key = `colour-${item}`;
    // Redrawing here would close the colour picker.
    input.addEventListener('input', () => repaint(this.world, item, input.value));
    input.addEventListener('change', () => this.events.onChange('paint'));
    return h('label', { className: 'colour' }, `${name} colour`, input);
  }
}

const LEVEL_NAMES: Record<Level, string> = { hostile: 'Hostile', wary: 'Wary', neutral: 'Neutral', friendly: 'Friendly', allied: 'Allied' };
const MEANING: Record<Level, string> = {
  hostile: 'Attacks you on sight.', wary: 'Leaves you alone, but charges you more.', neutral: 'Has nothing against you.',
  friendly: `Ship parts cost ${TERMS.friendly.off * 100}% less, and its patrols help you.`, allied: `Ship parts cost ${TERMS.allied.off * 100}% less, and its patrols help you.`,
};

const swatch = (faction: FactionDef): HTMLElement => {
  const dot = h('i', { className: 'swatch', ariaHidden: 'true' });
  dot.style.background = faction.colour;
  return dot;
};

const fact = (name: string, value: string, extra = ''): Node[] => [
  h('div', {}, h('dt', { textContent: name }), h('dd', {}, value, extra ? h('small', { textContent: extra, className: extra.startsWith('-') ? 'less' : 'more' }) : null)),
];
