import { GOODS, type GoodId, holdSpace, holdUsed } from '../sim/goods';
import {
  MINE_PRICE, buyGoods, buyMine, buyPrice, fitPart, gearPrice, gearProblem, listedGoods, partPrice, partProblem, repaint, reshape, sellGoods, sellPrice, sellsHere,
  shapeProblem, showroom, toggleFinery, toggleGear, wantsHere,
} from '../sim/market';
import {
  FINERY, GEAR, GEAR_IDS, SHAPE_COLOURS, SHIP_SHAPES, type ShipShape, type GearId, PARTS, type Painted, type PartId, SLOTS, SLOT_NAMES, type Slot, gearKey, partsFor, powerSupply, powerUse,
} from '../sim/parts';
import { STARTER_SHIP } from '../sim/ship';
import { PEACE_PAID, RUMOUR_PRICE, canDeliverTo, deliverErrand, dropErrand, errandNow, offersAt, takeErrand } from '../sim/errands';
import { type Level, TERMS, called, factionsIn, fineFor, isOutlaw, levelWith, ownerOf, payFine, standingWith } from '../sim/factions';
import { areFriends, areRivals, metBy, relationLevel } from '../sim/relations';
import type { FactionDef } from '../sim/system';
import { homesIn } from '../sim/visitors';
import { HIRE_PRICE, MOST_COMPANIONS, RANKS, hire, hireProblem, strengthOfEscort, train, trainPrice, trainProblem } from '../sim/escort';
import { RETREAT_POINTS, UPSET_POINTS, WIN_POINTS, league } from '../sim/rivals';
import { keyCap, meaningOf, press } from './keys';
import { RELATION_NAMES, relationNews } from './names';
import { type Tale, type Topic, activeTales, answer, canDeliver, deliver, follow, nodesOf, objective, topicsAt } from '../sim/stories';
import type { ChoiceDef, NodeDef } from '../sim/story-file';
import type { Place, World, WorldEvent } from '../sim/world';
import type { Trip } from '../sim/trips';
import { buildTrack } from '../sim/race/track';
import { skinWorn, skinsFor } from '../sim/race/skins';
import { type RaceDef, racesAt } from '../sim/race/events';
import { raceSheet, skinPicker, trackMap } from './race-screen';
import { onTouch, withoutKeys } from './touch';
import { h } from './dom';
import { Inventory } from './inventory';
import { ShipStage } from '../render/ship-stage';

type Tab = 'race' | 'trade' | 'people' | 'inventory' | 'ship' | 'showroom' | 'equipment' | 'escort' | 'factions';
const TABS: Record<Tab, string> = { race: 'Race', trade: 'Trade', people: 'People', inventory: 'Inventory', ship: 'Ship', showroom: 'Showroom', equipment: 'Equipment', escort: 'Escort', factions: 'Factions' };

export const credits = (n: number): string => `${n.toLocaleString('en-GB')} cr`;

export interface StationEvents {
  /** Something was bought, sold, fitted or painted. */
  onChange(kind: 'trade' | 'fit' | 'paint' | 'story'): void;
  onLeave(): void;
  onTrip(trip: Trip): void;
  tripProblem(trip: Trip): string | null;
  onRace(race: RaceDef): void;
  /** Somebody has said where something is. */
  onLead(place: Place): void;
}

/** The screen shown while docked: trading on one side, the ship itself in view on the other. */
export class Station {
  private readonly root = document.getElementById('station')!;
  private world!: World;
  private place!: Place;
  private tab: Tab = 'trade';
  /** The conversation under way. */
  private talk: { topic: Topic; node: NodeDef | null } | null = null;
  /** What the last thing said led to. */
  private news: string[] = [];

  private readonly inventory: Inventory;
  private readonly stage = new ShipStage();
  /** The ship being looked at in the showroom. */
  private shapePicked: ShipShape | null = null;

  constructor(private readonly events: StationEvents) {
    this.inventory = new Inventory({ onFit: () => events.onChange('fit'), onTrip: (trip) => events.onTrip(trip), tripProblem: (trip) => events.tripProblem(trip) }, () => this.draw());
    window.addEventListener('keydown', (e) => {
      if (this.root.hidden || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (!['KeyL', 'Escape'].includes(meaningOf(e.code) ?? '')) return;
      e.preventDefault();
      // The flight controls listen to the same key, and would dock again at once.
      e.stopImmediatePropagation();
      this.events.onLeave();
    }, { capture: true });
  }

  /** The race being looked at, where there are several. */
  private racePicked = '';

  /** `events` are what a race here has just led to, which somebody may want to talk about. */
  open(world: World, place: Place, events: WorldEvent[] = []): void {
    this.world = world;
    this.place = place;
    this.talk = null;
    this.shapePicked = null;
    this.news = events.flatMap(newsOf);
    if (this.news.length > 0) this.tab = 'people';
    if (this.tab === 'race' && this.races.length === 0) this.tab = 'trade';
    this.root.hidden = false;
    this.draw();
    this.root.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus();
  }

  close(): void {
    this.stage.close();
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  private draw(): void {
    const { pilot, hold, stats } = this.world;
    const owner = ownerOf(this.world, this.place.id);
    const { races } = this;
    const sheets = { race: () => this.raceDay(races), trade: () => this.trade(), people: () => this.people(), inventory: () => this.inventory.sheet(this.world), ship: () => this.ship(), showroom: () => this.showroom(), equipment: () => this.equipment(), escort: () => this.escort(), factions: () => this.factions() };
    const focused = (document.activeElement as HTMLElement | null)?.dataset.key;
    const scrolled = this.root.querySelector('.sheet')?.scrollTop ?? 0;

    const tabs = h('div', { className: 'tabs', role: 'tablist' }, ...(Object.keys(TABS) as Tab[]).filter((id) => id !== 'race' || races.length > 0).map((id) => {
      const waiting = id === 'people' ? topicsAt(this.world, this.place.id).filter((t) => t.kind === 'story').length : 0;
      const tab = this.button(TABS[id], `tab-${id}`, () => {
        this.tab = id;
        this.talk = null;
        this.news = [];
        this.draw();
      });
      if (waiting > 0) tab.append(h('span', { className: 'badge', textContent: String(waiting), title: 'Somebody has a story for you' }));
      if (id === 'race' && races.some((r) => !pilot.races[r.id])) tab.append(h('span', { className: 'badge', textContent: 'New' }));
      tab.role = 'tab';
      tab.ariaSelected = String(id === this.tab);
      return tab;
    }));
    const leave = this.button('Undock', 'leave', () => this.events.onLeave());
    leave.className = 'leave';
    leave.append(keyCap('KeyL') ?? '');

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
    if (this.tab !== 'showroom') this.stage.close();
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

  private act(kind: 'trade' | 'fit' | 'story', done: boolean): void {
    if (!done) return;
    this.events.onChange(kind);
    this.draw();
  }

  /** The races held here, if there are any. */
  private get races(): RaceDef[] {
    return racesAt(this.world.def.id, this.place.id);
  }

  private raceDay(races: RaceDef[]): Node[] {
    const race = races.find((r) => r.id === this.racePicked) ?? races[0];
    if (!race) return [];
    const { pilot } = this.world;
    const go = this.button(race.chase ? 'Start the chase' : 'Race', 'race', () => this.events.onRace(race));
    go.className = 'go';
    const picks = h('div', { className: 'picks', role: 'group', ariaLabel: 'Races' }, ...races.map((r) => {
      const pick = this.button(r.name, `race-${r.id}`, () => {
        this.racePicked = r.id;
        this.draw();
      });
      pick.ariaPressed = String(r === race);
      if (!pilot.races[r.id]) pick.append(h('span', { className: 'badge', textContent: 'New' }));
      return pick;
    }));
    return [...(races.length > 1 ? [picks] : []), ...raceSheet(race, pilot.races[race.id], go, trackMap(buildTrack(race.track)).drawing, pilot, (picked) => {
      pilot.packing = picked;
      this.act('fit', true);
    }, skinPicker(skinsFor(this.world), skinWorn(this.world), (id) => {
      pilot.skin = id;
      this.act('fit', true);
    }))];
  }

  private people(): Node[] {
    const { world, talk } = this;
    if (talk) return this.conversation(talk.topic, talk.node);
    const topics = topicsAt(world, this.place.id);
    const people = [...new Set(topics.map((t) => t.person))];
    const active = activeTales(world);
    return [
      ...this.newsLines(),
      people.length === 0 ? h('p', { className: 'note', textContent: 'Nobody here has time to talk.' }) : null,
      h('ul', { className: 'options wide people' }, ...people.map((person) => h('li', {},
        h('div', {}, h('strong', { textContent: person.name }), h('p', { textContent: person.role })),
        h('div', { className: 'topics' }, ...topics.filter((t) => t.person === person).map((topic) => {
          const heard = topic.kind === 'chat' && world.pilot.heard.includes(topic.key);
          const button = this.button(topic.kind === 'story' ? topic.tale.def.name : topic.conversation.about,
            `talk-${topic.kind === 'story' ? topic.tale.key : topic.key}`, () => this.begin(topic));
          button.className = topic.kind === 'story' ? 'story' : heard ? 'heard' : '';
          if (topic.kind === 'story' && topic.isNew) button.append(h('span', { className: 'badge', textContent: 'New' }));
          return button;
        }))))),
      active.length === 0 ? null : h('section', {}, h('h3', { textContent: 'Your stories' }),
        h('ul', { className: 'options wide' }, ...active.map((tale) => this.tale(tale)))),
    ].filter((n) => n !== null);
  }

  private tale(tale: Tale): HTMLLIElement {
    const { world } = this;
    const now = objective(world, tale)!;
    const following = world.pilot.following === tale.key;
    const where = world.network.find((x) => x.id === now.system);
    const elsewhere = where && where.id !== (world.def.ground?.system ?? world.def.id) ? `In ${where.name}.` : null;
    return h('li', { className: following ? 'fitted' : '' },
      h('div', {}, h('strong', { textContent: tale.def.name, title: tale.def.description }), h('p', { textContent: now.task }),
        h('p', { className: 'detail', textContent: [now.progress && `${withoutKeys(now.progress)}.`, elsewhere].filter(Boolean).join(' ') })),
      this.button(following ? 'Stop following' : 'Follow', `follow-${tale.key}`, () => {
        follow(world, following ? null : tale);
        this.act('story', true);
      }));
  }

  private begin(topic: Topic): void {
    this.talk = { topic, node: nodesOf(topic)[0] ?? null };
    this.news = [];
    this.draw();
    this.focusTalk();
  }

  /** The old buttons are gone, so the keyboard needs somewhere to go. */
  private focusTalk(): void {
    this.root.querySelector<HTMLElement>('.answers button, .people button')?.focus();
  }

  private conversation(topic: Topic, node: NodeDef | null): Node[] {
    const { world } = this;
    const { person } = topic;
    const head = h('header', {}, h('h3', { textContent: person.name }), h('p', { textContent: person.role }));
    const answers: Node[] = [];
    if (topic.kind === 'story' && topic.step.do === 'bring') {
      const { good, count } = topic.step;
      const name = GOODS[good].name.toLowerCase();
      const aboard = world.hold[good] ?? 0;
      return [h('div', { className: 'talk' }, head,
        h('p', { className: 'says', textContent: `${topic.step.task}. You have ${aboard} aboard.` }),
        h('div', { className: 'answers' },
          this.button(`Hand over ${count} ${name}`, 'deliver', () => this.said(topic, (events) => {
            deliver(world, topic, events);
            return null;
          }), canDeliver(world, topic) ? null : `You need ${count - aboard} more`),
          this.button('Not yet', 'talk-end', () => this.leaveTalk())))];
    }
    if (!node) return [];
    const say = (choice: ChoiceDef | null) => () => this.said(topic, (events) => answer(world, topic, choice, events));
    answers.push(...node.choices.map((choice, i) => this.button(choice.says, `say-${i}`, say(choice))));
    if (answers.length === 0) answers.push(this.button('Goodbye', 'say-end', say(null)));
    return [h('div', { className: 'talk' }, head, ...this.newsLines(), h('p', { className: 'says', role: 'status', textContent: node.says }), h('div', { className: 'answers' }, ...answers))];
  }

  /** Says something, then shows what it led to. */
  private said(topic: Topic, speak: (events: WorldEvent[]) => NodeDef | null): void {
    const events: WorldEvent[] = [];
    const next = speak(events);
    this.news = events.flatMap(newsOf);
    for (const e of events) if (e.type === 'lead') this.events.onLead(e.place);
    if (next) this.talk = { topic, node: next };
    else {
      // If the same person has the next thing to say, they carry straight on.
      const more = topic.kind === 'story' && events.length > 0
        ? topicsAt(this.world, this.place.id).find((t) => t.kind === 'story' && t.tale === topic.tale && t.step.do === 'talk') : undefined;
      this.talk = more ? { topic: more, node: nodesOf(more)[0]! } : null;
    }
    if (events.length > 0) this.events.onChange('story');
    this.draw();
    this.root.querySelector('.sheet')!.scrollTop = 0;
    this.focusTalk();
  }

  private leaveTalk(): void {
    this.talk = null;
    this.draw();
    this.focusTalk();
  }

  private newsLines(): HTMLElement[] {
    return this.news.length === 0 ? [] : [h('div', { className: 'news', role: 'status' }, ...this.news.map((textContent) => h('p', { textContent })))];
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
      ...this.finery(),
    ];
  }

  /** Every ship there is, with the one being looked at turning round above them. */
  private showroom(): Node[] {
    const { world, stage } = this;
    const { pilot } = world;
    const ships = showroom(world);
    const ship = ships.find((s) => s.id === this.shapePicked) ?? ships.find((s) => s.id === pilot.loadout.shape)!;
    const { name, note } = SHIP_SHAPES[ship.id];
    const using = pilot.loadout.shape === ship.id;
    const problem = using ? null : shapeProblem(world, ship.id);
    const go = this.button(using ? 'You’re flying it' : ship.owned ? 'Fly this one' : ship.price !== null ? `Buy ${credits(ship.price)}` : 'Not for sale', 'shape-go', () => {
      if (!using) this.act('fit', reshape(world, ship.id));
    }, problem);
    go.className = using ? '' : 'go';
    const colours = using ? pilot.loadout.colours : { ...SHAPE_COLOURS[ship.id], ...pilot.coats[ship.id] };
    // Once this is on the page.
    queueMicrotask(() => { if (stage.canvas.isConnected) stage.show({ ...pilot.loadout, shape: ship.id, colours }, name); });
    const picks = ships.map((s) => {
      const pick = h('button', { type: 'button', ariaPressed: String(s === ship), onclick: () => {
        this.shapePicked = s.id;
        this.draw();
      } }, h('strong', { textContent: SHIP_SHAPES[s.id].name }),
        h('span', { textContent: s.id === pilot.loadout.shape ? 'Flying' : s.owned ? 'Yours' : s.price !== null ? credits(s.price) : 'To be won' }));
      pick.dataset.key = `shape-${s.id}`;
      return pick;
    });
    return [h('div', { className: 'showroom' }, stage.canvas,
      h('div', { className: 'about' }, h('h3', { textContent: name }), h('p', { textContent: note }),
        ship.how ? h('p', { className: 'problem', textContent: `${ship.how}.` }) : null, go)),
      h('div', { className: 'picks ships', role: 'group', ariaLabel: 'Ships' }, ...picks),
      h('p', { className: 'note', textContent: 'Every ship takes all of your parts and flies the same way, so buy the one you like the look of. Each keeps its own paint, which you can change under Ship.' })];
  }

  private finery(): Node[] {
    const { pilot } = this.world;
    if (pilot.finery.length === 0) return [h('p', { className: 'note', textContent: 'Some parts and decorations are never sold. People at stations know how to come by them.' })];
    const options = pilot.finery.map((id) => {
      const worn = pilot.loadout.finery.includes(id);
      return this.option(id, FINERY[id].name, FINERY[id].note, 'Changes nothing but how you look', {
        fitted: worn, label: worn ? 'Take off' : 'Put on', problem: null, action: () => this.act('fit', toggleFinery(this.world, id)),
      });
    });
    return [h('section', {}, h('h3', {}, 'Decorations', this.colour('finery', 'Decoration')), h('ul', { className: 'options' }, ...options))];
  }

  private slot(slot: Slot): HTMLElement {
    const { pilot } = this.world;
    // Prizes stay a surprise until they are won.
    const options = partsFor(slot).filter((id) => !PARTS[id].prize || pilot.parts.includes(id)).map((id: PartId) => {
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
    const mines = this.option('mines', 'Mines', 'Dropped behind you. They go off when a raider comes close.', `${onTouch() ? '' : `Key ${press('Digit1')}, `}${arms.mines} of ${stats.mineCapacity} aboard`, {
      fitted: false, label: `Buy ${credits(MINE_PRICE)}`, problem: noMines, action: () => this.act('fit', buyMine(this.world)),
    });
    const items = GEAR_IDS.map((id: GearId) => {
      const gear = GEAR[id];
      const fitted = pilot.loadout.gear.includes(id);
      return this.option(id, gear.name, gear.note, `${onTouch() ? 'Uses' : `Key ${press(`Digit${gearKey(id)}`)}, uses`} ${gear.power} power`, {
        fitted, label: fitted ? 'Remove' : pilot.gear.includes(id) ? 'Fit' : `Buy ${credits(gearPrice(this.world, id))}`,
        problem: gearProblem(this.world, id), action: () => this.act('fit', toggleGear(this.world, id)),
      }, id === 'turret' && fitted ? this.colour('turret', 'Turret') : null);
    });
    return [
      h('ul', { className: 'options wide' }, mines, ...items),
      h('p', { className: 'note', textContent: 'Swapping what you own is free at any station. A bigger engine powers more at once.' }),
    ];
  }

  private escort(): Node[] {
    const { world } = this;
    const { escort } = world.pilot;
    const companions = escort.map((rank, i) => {
      const { name, shield, hull, strength } = RANKS[rank]!;
      const price = trainPrice(rank);
      return this.option(`train-${i}`, `Companion ${i + 1}: ${name}`, `Shield ${shield}, hull ${hull}.`, `Strength ${strength}`, {
        fitted: true, label: price === null ? 'Fully trained' : `Train ${credits(price)}`, problem: trainProblem(world, i), action: () => this.act('fit', train(world, i)),
      });
    });
    const problem = hireProblem(world);
    const table = league(world.pilot);
    const head = ['', 'Pilot', 'Strength', 'Won', 'Lost', 'Retreated', 'Points'];
    return [
      h('p', { className: 'note', textContent: 'Companions only turn up when you duel another pilot. Shoot down theirs before they shoot down yours and you win. If you lose, your companions are gone and you have to leave the system for a while, but you keep your ship, your money and your cargo.' }),
      h('ul', { className: 'options wide' }, ...companions,
        this.option('hire', 'Hire a companion', `A ${RANKS[0].name.toLowerCase()}, ready to fight. You can have up to ${MOST_COMPANIONS}.`, `Your escort has a strength of ${strengthOfEscort(escort)}`, {
          fitted: false, label: `Hire ${credits(HIRE_PRICE)}`, problem, action: () => this.act('fit', hire(world)),
        })),
      h('section', {}, h('h3', { textContent: 'League table' }),
        h('table', { className: 'league' }, h('thead', {}, h('tr', {}, ...head.map((textContent) => h('th', { textContent, scope: 'col' })))),
          h('tbody', {}, ...table.map((row, i) => h('tr', { className: row.isPlayer ? 'you' : '' },
            h('td', { textContent: String(i + 1) }), h('th', { textContent: row.name, scope: 'row' }),
            ...[row.strength, row.wins, row.losses, row.retreats, row.points].map((n) => h('td', { textContent: String(n) })))))),
        h('p', { className: 'note', textContent: `A win is worth ${WIN_POINTS} points, or ${UPSET_POINTS} against a stronger escort. A retreat costs ${-RETREAT_POINTS}. The other pilots are flown by the computer.` })),
    ];
  }

  private factions(): Node[] {
    const { world, place } = this;
    const here = [...factionsIn(world)].sort((a, b) => Number(isOutlaw(a)) - Number(isOutlaw(b)));
    const homes = homesIn(world.network);
    const met = metBy(world);
    const rows = here.map((faction) => {
      const standing = standingWith(world, faction);
      const level = levelWith(world, faction);
      const fine = fineFor(world, faction);
      const meter = h('i', { className: 'meter', ariaHidden: 'true' }, h('b'));
      meter.style.setProperty('--at', `${(standing + 100) / 2}%`);
      const known = met.filter((f) => f.id !== faction.id);
      const names = (all: FactionDef[]): string => (all.length < 2 ? all.map(called).join('') : `${all.slice(0, -1).map(called).join(', ')} and ${called(all.at(-1)!)}`);
      // Outlaws and everybody else fight wherever they meet, so of those only the ones here are worth a mention.
      const [foes, friends] = [known.filter((f) => areRivals(world, faction, f) && (here.includes(f) || isOutlaw(f) === isOutlaw(faction))), known.filter((f) => areFriends(world, faction, f))];
      const home = homes.get(faction.id);
      return h('li', {},
        h('div', {},
          h('strong', {}, swatch(faction), faction.name), h('span', { className: `level ${level}`, textContent: LEVEL_NAMES[level] }),
          world.guests.includes(faction) ? h('span', { className: 'level', textContent: home ? `Visiting from ${home.system.name}` : 'Visiting' }) : null,
          h('p', { textContent: faction.description }),
          meter,
          h('p', { className: 'detail', textContent: [MEANING[level], friends.length > 0 && `Friends with ${names(friends)}.`, foes.length > 0 && `Fighting ${names(foes)}.`].filter(Boolean).join(' ') })),
        fine === 0 ? null : this.button(`${isOutlaw(faction) ? 'Buy them off' : 'Pay the fine'} ${credits(fine)}`, `fine-${faction.id}`, () => this.act('trade', payFine(world, faction)),
          world.pilot.credits < fine ? 'Not enough credits' : null));
    });
    if (rows.length === 0 && !world.pilot.errand) return [h('p', { className: 'note', textContent: 'Nobody in this system has an opinion of you.' })];
    return [
      ...this.newsLines(),
      this.errand(),
      rows.length === 0 ? null : h('ul', { className: 'options wide' }, ...rows),
      h('p', { className: 'note', textContent: 'Trade with a faction or fight its enemies and it will like you more. Shoot at its ships and it will like you less. Friends sell you parts for less and help you in a fight.' }),
      ...this.offers(ownerOf(world, place.id)),
    ].filter((x) => x !== null);
  }

  /** What the pilot is carrying from one faction to another. */
  private errand(): Node | null {
    const now = errandNow(this.world);
    if (!now) return null;
    const { kind, from, to } = now;
    const here = canDeliverTo(this.world, this.place.id);
    const where = `${to.station}, in ${to.system.name}`;
    return h('div', { className: 'news errand' },
      h('p', { textContent: kind === 'peace'
        ? `You are carrying a peace offer from ${called(from)} to ${called(to.faction)}. ${here ? 'You can hand it over here.' : `Take it to any station they run, such as ${where}.`}`
        : `You have a nasty rumour about ${called(from)} to tell ${called(to.faction)}. ${here ? 'They are listening.' : `Tell it at any station they run, such as ${where}.`}` }),
      h('div', { className: 'pair' },
        here ? this.button(kind === 'peace' ? 'Hand over the offer' : 'Tell them the rumour', 'errand-deliver', () => {
          const events: WorldEvent[] = [];
          const taken = deliverErrand(this.world, this.place.id, events);
          if (!taken) return;
          const level = RELATION_NAMES[relationLevel(this.world, from, to.faction)].toLowerCase();
          this.news = [{
            peace: `${to.faction.name} will think about it, and things are better between them. They are now ${level}. Both sides thank you, and you were paid ${credits(PEACE_PAID)}.`,
            believed: `They believed every word. ${from.name} and ${called(to.faction)} are now ${level}.`,
            'found-out': `They did not believe you, and they are angry that you tried. ${to.faction.name} will remember this.`,
          }[taken], ...events.flatMap(standingNews)];
          this.act('story', true);
        }) : null,
        this.button('Forget it', 'errand-drop', () => {
          dropErrand(this.world);
          this.draw();
        })));
  }

  /** What the people who run this station would have the pilot take to others. */
  private offers(owner: FactionDef | null): Node[] {
    const { world, place } = this;
    const offers = offersAt(world, place.id);
    if (!owner || offers.length === 0) return [];
    const take = (kind: 'peace' | 'rumour', to: string): void => {
      this.news = [];
      this.act('story', takeErrand(world, place.id, kind, to));
    };
    return [h('section', {},
      h('h3', { textContent: `How ${called(owner)} get on with others` }),
      h('p', { className: 'note', textContent: `You can change this. If they trust you, they will give you a peace offer to carry. You can also pay ${credits(RUMOUR_PRICE)} for a rumour that will turn another faction against them, but there is a one in four chance that they will not believe you.` }),
      h('ul', { className: 'options wide' }, ...offers.map(({ door, noPeace, noRumour }) => {
        const level = relationLevel(world, owner, door.faction);
        const id = door.faction.id;
        return h('li', {},
          h('div', {},
            h('strong', {}, swatch(door.faction), door.faction.name), h('span', { className: `level ${level}`, textContent: RELATION_NAMES[level] }),
            h('p', { className: 'detail', textContent: `Find them at ${door.station}, in ${door.system.name}.` })),
          h('div', { className: 'pair' },
            this.button('Carry a peace offer', `peace-${id}`, () => take('peace', id), noPeace),
            this.button('Spread a rumour', `rumour-${id}`, () => take('rumour', id), noRumour)));
      })))];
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

/** What a step in a story brought, in words. */
/** What came of something that was said or done, in words. */
const newsOf = (e: WorldEvent): string[] =>
  (e.type === 'story' ? storyNews(e) : e.type === 'relation' ? [`${relationNews(e)}.`] : e.type === 'lead' ? [`${e.place.name} is on your map now, and it is your target.`] : standingNews(e));

export const storyNews = (e: Extract<WorldEvent, { type: 'story' }>): string[] => [
  e.phase === 'over' ? `${e.name} is over.` : null,
  e.got.length > 0 ? `You have been given ${e.got.length > 1 ? `${e.got.slice(0, -1).join(', ')} and ${e.got.at(-1)}` : e.got[0]}.` : null,
  e.task && `Next: ${e.task}.`,
].filter((x) => x !== null);

const LEVEL_NAMES: Record<Level, string> = { hostile: 'Hostile', wary: 'Wary', neutral: 'Neutral', friendly: 'Friendly', allied: 'Allied' };
const MEANING: Record<Level, string> = {
  hostile: 'Attacks you on sight.', wary: 'Leaves you alone, but charges you more.', neutral: 'Has nothing against you.',
  friendly: `Ship parts cost ${TERMS.friendly.off * 100}% less, and its patrols help you.`, allied: `Ship parts cost ${TERMS.allied.off * 100}% less, and its patrols help you.`,
};

const standingNews = (e: WorldEvent): string[] => (e.type === 'standing' ? [`${e.faction.name} are now ${e.level} towards you.`] : []);

const swatch = (faction: FactionDef): HTMLElement => {
  const dot = h('i', { className: 'swatch', ariaHidden: 'true' });
  dot.style.background = faction.colour;
  return dot;
};

const fact = (name: string, value: string, extra = ''): Node[] => [
  h('div', {}, h('dt', { textContent: name }), h('dd', {}, value, extra ? h('small', { textContent: extra, className: extra.startsWith('-') ? 'less' : 'more' }) : null)),
];
