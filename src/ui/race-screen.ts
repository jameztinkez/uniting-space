import { ABOUT, EQUIPMENT, type Equipment, type Stockpile, missileIn, mostOf } from '../sim/race/equipment';
import { packedFrom } from '../sim/race/chase';
import type { RaceDef } from '../sim/race/events';
import { type Race, type Result, type Winnings, lapOf, placeOf, standings } from '../sim/race/race';
import { clamp } from '../sim/math';
import { MISS, speedOf } from '../sim/race/racer';
import { SKINS, type SkinId, skinOf } from '../sim/race/skins';
import type { Track } from '../sim/race/track';
import { skinPictures } from '../render/race/skin-pictures';
import { h, s, write } from './dom';
import type { Input } from './input';
import { keyFor } from './keys';
import { equipmentIcon } from './race-icons';
import { credits } from './station';

const el = (id: string): HTMLElement => document.getElementById(id)!;

/** 1st, 2nd, 3rd, and so on. */
export const ordinal = (n: number): string => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;

/** Seconds as minutes, seconds and hundredths. */
export const lapTime = (seconds: number): string => {
  const hundredths = Math.round(seconds * 100);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${Math.floor(hundredths / 6000)}:${pad(Math.floor(hundredths / 100) % 60)}.${pad(hundredths % 100)}`;
};

/** A drawing of the track from above, with room for a dot for everybody. */
export const trackMap = (track: Track): { drawing: SVGSVGElement; place: (travelled: number) => [number, number] } => {
  const xs = track.spots.map((p) => p.position.x);
  const zs = track.spots.map((p) => p.position.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const scale = 92 / Math.max(x1 - x0, z1 - z0);
  const place = (travelled: number): [number, number] => {
    const { x, z } = track.at(travelled).position;
    return [50 + (x - (x0 + x1) / 2) * scale, 50 - (z - (z0 + z1) / 2) * scale];
  };
  const points = track.spots.filter((_, i) => i % 6 === 0).map((_, i) => place(i * 6 * track.gap).map((n) => n.toFixed(1)).join()).join(' ');
  const [a, b] = [track.at(0), 1.6];
  const [x, y] = place(0);
  const drawing = s('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' },
    s('polygon', { points, class: 'way under' }),
    s('polygon', { points, class: 'way' }),
    s('line', { x1: x - a.right.x * b * 2, y1: y + a.right.z * b * 2, x2: x + a.right.x * b * 2, y2: y - a.right.z * b * 2, class: 'line' }));
  return { drawing, place };
};

/** Everything written over a race: the pilot's place, the times, the speed, the countdown and how it ended. */
export class RaceScreen {
  private readonly root = el('race');
  private readonly results = el('race-results');
  private readonly dots: SVGCircleElement[];
  private readonly place: (travelled: number) => [number, number];
  private gapIn = 0;
  /** What each slot showed last, so that it is only drawn again when that changes. */
  private readonly shown: string[] = [];

  constructor(private readonly race: Race) {
    const { drawing, place } = trackMap(race.track);
    this.place = place;
    // The pilot's own dot goes on last, over the others.
    this.dots = race.entrants.map((e) => s('circle', { r: e.isPlayer ? 4.2 : 2.6, fill: e.isPlayer ? '#ffffff' : e.trim, class: e.isPlayer ? 'me' : '' }));
    drawing.append(...this.dots);
    el('race-map').replaceChildren(drawing);
    write(el('race-field'), `of ${race.entrants.length}`);
    const grip = el('race-grip');
    grip.hidden = !race.chase;
    grip.classList.toggle('against', race.chase?.quarry === race.player);
    if (race.def.chase) write(grip.querySelector('label')!, race.def.chase.hold);
    write(el('race-cover-name'), race.def.name);
    for (const id of ['race-gap', 'race-best', 'race-message', 'race-news']) write(el(id), '');
    el('race-slots').hidden = !race.def.crates;
    el('race-warning').hidden = true;
    el('race-cover').hidden = false;
    this.results.hidden = true;
    this.root.hidden = false;
    document.body.classList.add('racing');
  }

  /** Shows the track, once it can be drawn. */
  uncover(): void {
    el('race-cover').hidden = true;
  }

  close(): void {
    this.root.hidden = true;
    this.results.hidden = true;
    this.results.replaceChildren();
    this.root.classList.remove('over');
    document.body.classList.remove('racing');
  }

  update(input: Input, seconds: number): void {
    const { race } = this;
    const { player, def } = race;
    const { racer } = player;
    const place = placeOf(race, player);
    if (race.chase) this.showChase();
    else write(el('race-place'), ordinal(place));
    write(el('race-lap'), `Lap ${lapOf(race, player)} of ${def.laps}`);
    write(el('race-time'), lapTime(player.time ?? Math.max(0, race.clock)));
    write(el('race-speed'), String(Math.round(speedOf(racer) * 3.6)));
    if (player.laps.length > 0 && !race.chase) write(el('race-best'), `Best lap ${lapTime(Math.min(...player.laps))}`);
    const tank = `${Math.round(racer.tank * 100)}%`;
    el('race-tank').style.width = tank;
    this.root.classList.toggle('boosting', racer.boosting || racer.pushed > 0);
    this.root.classList.toggle('sliding', racer.braking && Math.abs(racer.slide) > 0.2);
    this.root.classList.toggle('waiting', race.clock < 0);
    // Hides the moment when it is picked up and put back on the track.
    const moved = racer.lost - (MISS.costs - MISS.falls);
    el('race-blink').style.opacity = racer.lost > 0 ? clamp(moved > 0 ? 1 - moved / 0.22 : 1 + moved / 0.4, 0, 1).toFixed(2) : '0';
    const boost = el('race-boost');
    boost.style.setProperty('--full', tank);
    boost.classList.toggle('lit', racer.boosting);
    el('race-brake').classList.toggle('lit', racer.braking);
    el('race-steer').style.transform = `translateX(${(racer.turn * 50).toFixed(1)}%)`;
    el('race-drag').hidden = !input.touch || input.pointer !== null || race.clock > 6;
    race.entrants.forEach((e, i) => {
      const [x, y] = this.place(e.racer.travelled);
      this.dots[i]!.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
      if (e.out) this.dots[i]!.style.display = 'none';
    });
    if (race.def.crates) this.showSlots();
    // Often enough to follow, and seldom enough to read.
    this.gapIn -= seconds;
    if (this.gapIn > 0 || race.clock < 1 || race.chase) return;
    this.gapIn = 0.4;
    const order = standings(race);
    const other = order[place === 1 ? 1 : place - 2]!;
    const gap = Math.abs(other.racer.travelled - racer.travelled) / Math.max(60, speedOf((place === 1 ? other : player).racer));
    write(el('race-gap'), player.time !== null ? '' : `${gap.toFixed(1)} s ${place === 1 ? 'ahead of' : 'behind'} ${other.name}`);
  }

  /** What matters in a chase: how far away the others are, how far there is to go, and who has hold of whom. */
  private showChase(): void {
    const { race } = this;
    const { player, def, track } = race;
    const { grip, holding, quarry } = race.chase!;
    const bar = el('race-grip');
    bar.querySelector('i')!.style.width = `${(grip * 100).toFixed(1)}%`;
    bar.classList.toggle('held', holding.length > 0);
    const about = (metres: number): string => `${Math.round(Math.abs(metres) / 10) * 10}`;
    const ahead = quarry.racer.travelled - player.racer.travelled;
    const left = Math.max(0, def.laps * track.length - quarry.racer.travelled);
    if (quarry !== player) {
      write(el('race-place'), about(ahead));
      write(el('race-field'), ahead < 0 ? 'm behind you' : 'm in front');
      write(el('race-gap'), `${(left / 1000).toFixed(1)} km until ${def.chase!.who} gets away`);
      return;
    }
    const gaps = race.entrants.filter((e) => e !== player && !e.out).map((e) => ({ e, gap: player.racer.travelled - e.racer.travelled }));
    const near = gaps.sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap))[0];
    write(el('race-place'), (left / 1000).toFixed(1));
    write(el('race-field'), 'km to go');
    write(el('race-gap'), near ? `${near.e.name} is ${about(near.gap)} m ${near.gap < 0 ? 'in front' : 'behind'}` : 'Nobody is left behind you');
  }

  private showSlots(): void {
    const { player } = this.race;
    [...el('race-slots').children].forEach((node, i) => {
      const slot = player.slots[i] ?? null;
      const keys = [0, 1].map((at) => keyFor(`Digit${i + 1}`, 'racing', at)?.replace('Right ', '')).filter((name) => name).join('  ');
      const now = `${slot ? `${slot.kind}${slot.count}` : ''} ${keys}`;
      if (this.shown[i] === now) return;
      this.shown[i] = now;
      node.classList.toggle('empty', !slot);
      (node as HTMLElement).ariaLabel = slot ? `Use ${ABOUT[slot.kind].name}, ${slot.count} left` : 'Empty';
      node.replaceChildren(h('b', { className: 'by-mouse', textContent: keys }), ...(slot ? [equipmentIcon(slot.kind), h('span', { className: 'dots' }, ...Array.from({ length: slot.count }, () => h('i')))] : []));
      if (slot) node.animate([{ transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 220, easing: 'ease-out' });
    });
    const coming = player.time === null ? missileIn(this.race, player) : null;
    el('race-warning').hidden = coming === null || coming > 4;
    this.root.classList.toggle('shielded', player.shield > 0);
    this.root.classList.toggle('cloaked', player.cloak > 0);
  }

  /** A line of news about who hit whom, lower down and smaller. */
  tell(text: string, good: boolean): void {
    this.news(text, good ? 'good' : '', 2300);
  }

  /** Something somebody says, for long enough to read it at speed. */
  speak(text: string): void {
    this.news(text, 'speech', 4600);
  }

  private news(text: string, kind: string, duration: number): void {
    const news = el('race-news');
    write(news, text);
    news.className = kind;
    news.getAnimations().forEach((a) => a.cancel());
    news.animate([{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration, fill: 'forwards' });
  }

  /** Puts something in the middle of the screen for a moment. */
  say(text: string, kind: 'light' | 'go' | 'news' | 'tip' = 'news'): void {
    const message = el('race-message');
    message.className = kind;
    write(message, text);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const [grow, hold] = [still ? 'none' : `scale(${kind === 'news' || kind === 'tip' ? 1.12 : 1.7})`, kind === 'light' ? 950 : kind === 'go' ? 1100 : 2400];
    message.getAnimations().forEach((a) => a.cancel());
    message.animate([{ opacity: 0, transform: grow }, { opacity: 1, transform: 'none', offset: 0.14 }, { opacity: 1, transform: 'none', offset: 0.75 }, { opacity: 0, transform: 'none' }], { duration: hold, fill: 'forwards', easing: 'ease-out' });
  }

  showResults(results: Result[], winnings: Winnings, onAgain: () => void, onLeave: () => void): void {
    const { def } = this.race;
    const { place, firstWin } = winnings;
    const { chase, player, entrants } = this.race;
    const out = entrants.filter((e) => e.out).length;
    const again = h('button', { type: 'button', textContent: chase ? 'Go again' : 'Race again', onclick: onAgain });
    const leave = h('button', { type: 'button', textContent: 'Back to the outpost', onclick: onLeave });
    const main = place === 1 ? leave : again;
    main.className = 'main';
    this.results.replaceChildren(
      h('h2', { textContent: chase ? def.chase![chase.over!] : place === 1 ? 'You won!' : `You came ${ordinal(place)}` }),
      h('div', { className: chase ? 'alone' : 'columns' },
        chase ? '' : h('ol', {}, ...results.map((r) => {
          const dot = h('i', { className: 'swatch' });
          dot.style.background = r.colour;
          return h('li', { className: r.isPlayer ? 'me' : '' }, h('span', {}, dot, r.name), h('span', { textContent: lapTime(r.time) }));
        })),
        h('div', { className: 'words' },
          h('p', { className: 'says', textContent: def.owner[place === 1 ? 'won' : place <= 3 && !chase ? 'placed' : 'lost'] }),
          h('p', { className: 'by', textContent: def.owner.name }),
          h('ul', {}, ...[
            winnings.credits > 0 ? `Prize: ${credits(winnings.credits)}` : chase ? null : `The first ${def.prizes.length} win a prize`,
            chase ? `Time: ${lapTime(winnings.time)}` : null,
            out > 0 ? `${out} of them gave up` : null,
            winnings.bestTime ? 'Your best time yet' : null,
            winnings.bestLap ? 'Your best lap yet' : null,
            firstWin ? def.honour.says : null,
            winnings.skin ? `New paint for your racer: ${SKINS[winnings.skin].name}` : null,
            Object.keys(winnings.kept).length > 0 ? `Into your stockpile: ${listOf(winnings.kept)}` : null,
            chase && player.slots.some(Boolean) ? 'What you didn’t use is back in your stockpile' : null,
          ].filter((line) => line !== null).map((line) => h('li', { textContent: line }))),
          h('div', { className: 'actions' }, ...(place === 1 ? [leave, again] : [again, leave])))),
    );
    this.results.hidden = false;
    this.root.classList.add('over');
    main.focus();
  }
}

/** Equipment in words, such as "2 mines". */
const listOf = (some: Stockpile): string => EQUIPMENT.filter((kind) => some[kind]).map((kind) => (some[kind]! > 1 ? `${ABOUT[kind].name} ×${some[kind]}` : ABOUT[kind].name)).join(', ');

/** Every kind there is, what it does, and how many the pilot has kept. */
export const equipmentList = (stock: Stockpile): HTMLElement => h('ul', { className: 'racing-kit' }, ...EQUIPMENT.map((kind: Equipment) => h('li', {},
  equipmentIcon(kind), h('div', {}, h('strong', { textContent: ABOUT[kind].name }), h('p', { textContent: `${ABOUT[kind].does}.` })),
  h('span', { textContent: `${stock[kind] ?? 0} of ${mostOf(kind)}`, title: 'In your stockpile' }))));

/** Every skin there is, to pick from, and how to win the rest. Secret ones only show once they are won. */
export const skinPicker = (skins: { id: SkinId; won: boolean; how: string }[], worn: SkinId, pick: (id: SkinId) => void): HTMLElement => {
  const shown = skins.filter(({ id, won }) => won || !skinOf(id).secret);
  const pictures = new Map<SkinId, HTMLImageElement>(shown.map(({ id }) => [id, h('img', { alt: '' })]));
  void skinPictures().then((made) => pictures.forEach((img, id) => (img.src = made[id])), () => {});
  return h('section', { className: 'skins' },
    h('h4', { textContent: 'Paint for your racer' }),
    h('ul', {}, ...shown.map(({ id, won, how }) => {
      const { name, note } = skinOf(id);
      const button = h('button', { type: 'button', className: won ? '' : 'locked', title: note }, pictures.get(id)!, h('strong', { textContent: name }), h('span', { textContent: won ? note : how }));
      button.dataset.key = `skin-${id}`;
      button.ariaPressed = String(id === worn);
      if (won) button.onclick = () => pick(id);
      else button.ariaDisabled = 'true';
      return h('li', {}, button);
    })));
};

/** What to take along to a chase: up to four kinds of what there is. */
const packingList = (stock: Stockpile, picked: Equipment[] | null, change: (picked: Equipment[]) => void): HTMLElement => {
  const packed = packedFrom(stock, picked);
  const list = equipmentList(stock);
  list.classList.add('packing');
  [...list.children].forEach((item, i) => {
    const kind = EQUIPMENT[i]!;
    if (!stock[kind]) return;
    const on = packed.includes(kind);
    const full = !on && packed.length >= 4;
    const button = h('button', { type: 'button', textContent: on ? 'Coming with you' : full ? 'No slot left' : 'Take it along', disabled: full, onclick: () => change(on ? packed.filter((k) => k !== kind) : [...packed, kind]) });
    button.ariaPressed = String(on);
    button.dataset.key = `pack-${kind}`;
    item.append(button);
  });
  return list;
};

/** The race as it is put to the pilot at the outpost. */
export const raceSheet = (def: RaceDef, best: { place: number; time: number; lap: number } | undefined, race: HTMLButtonElement, map: SVGSVGElement, pilot: { stockpile: Stockpile; packing: Equipment[] | null }, repack: (picked: Equipment[]) => void, skins: HTMLElement): Node[] => [
  h('div', { className: 'race-card' },
    h('div', {},
      h('h3', { textContent: def.name }),
      h('p', { className: 'says', textContent: best ? def.owner[best.place === 1 ? 'again' : 'ready'] : def.owner.asks }),
      h('p', { className: 'by', textContent: `${def.owner.name}. ${def.owner.role}` }),
      race),
    map),
  h('dl', {}, ...(def.chase ? [
    ['Laps', String(def.laps)], [def.chase.kind === 'getaway' ? 'After you' : 'In your way', String(def.rivals.length - (def.chase.kind === 'getaway' ? 0 : 1))], ['Reward', credits(def.prizes[0]!)],
    ...(best?.place === 1 ? [['Best time', lapTime(best.time)]] : []),
  ] : [
    ['Laps', String(def.laps)], ['Racers', String(def.rivals.length + 1)], ...def.prizes.map((p, i) => [ordinal(i + 1), credits(p)]),
    ...(best ? [['Your best place', ordinal(best.place)], ['Best time', lapTime(best.time)], ['Best lap', lapTime(best.lap)]] : []),
  ]).map(([name, value]) => h('div', {}, h('dt', { textContent: name! }), h('dd', { textContent: value! })))),
  h('p', { className: 'note', textContent: def.chase ? HOW[def.chase.kind] : `You fly a borrowed racer, so everybody starts equal. Your own ship stays safely docked. In a sharp bend, slide on the air brake until you point the way out, then boost to shoot off in a straight line. ${def.track.holds ? 'This track holds on to you, so you can’t fall off, even upside down.' : 'That works in the air as well. If you miss the track after the big jump, it costs you 2 seconds.'} If you lose, it costs nothing to try again. Prizes are smaller once you have already won them.` }),
  ...(def.chase ? [
    h('h4', { textContent: 'What to take' }),
    h('p', { className: 'note', textContent: 'This is what you have saved from races. You have four slots. There is more to pick up on the way, under the green arrows, and whatever you don’t use comes back with you.' }),
    packingList(pilot.stockpile, pilot.packing, repack),
  ] : []),
  skins,
  ...(def.crates && !def.chase ? [
    h('h4', { textContent: 'Equipment' }),
    h('p', { className: 'note', textContent: 'Fly through a frame with a green arrow over it to pick up what is in it. Keep away from black balls with spikes, in a red ring on the road: those are mines. You have four slots, and each holds one kind: up to 3 of it, or 1 nuke. Everybody starts with nothing. What you finish with goes into your stockpile, for the chases.' }),
    equipmentList(pilot.stockpile),
  ] : []),
];

const HOW = {
  getaway: 'Everybody behind you has a beam. When one of them gets close, the bar at the top fills up, and if it gets to the end you are caught. Get away from them and it empties again. Drop mines, and use rockets, which fly backwards at whoever is behind you. A shield or a cloak breaks their hold. Reach the end of the last lap and you are safe.',
  pursuit: 'Get close behind and your beam takes hold. The bar at the top fills up for as long as you stay there, and every hit with a rocket or a missile helps. Fill it before the end of the last lap. Anybody else in the way gives up after two hits.',
} as const;
