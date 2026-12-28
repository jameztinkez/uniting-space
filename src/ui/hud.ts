import type { Frame } from '../render/frame';
import { type Target, leadPoint, targets } from '../sim/combat';
import { FUSE, shaftMouth } from '../sim/fortress';
import { BEAST_HULL } from '../sim/beasts';
import { altitude } from '../sim/ground';
import { LEVELS, factionOf, isAgainst } from '../sim/factions';
import { AWAKE_FOR, awakeIn, nextStone } from '../sim/ruins';
import { type Gun, GUN_BOUNTY, STRENGTH } from '../sim/guns';
import { canDock, mustFlyIn } from '../sim/docking';
import { GEAR_TIMES, type TimedGear, raisedShield } from '../sim/gear';
import { GEAR, GEAR_IDS, type GearId, SINGLE_USE, gearKey } from '../sim/parts';
import { breathNow, followed, objective } from '../sim/stories';
import { credits, storyNews } from './station';
import { GOODS, GOOD_IDS, holdSpace, holdUsed } from '../sim/goods';
import { distance, length, normalize, scale, sub } from '../sim/math';
import { gale, nearestShelter } from '../sim/storms';
import { isSealed } from '../sim/gates';
import { wayOut } from '../sim/holes';
import { describeYields } from '../sim/mining';
import type { Mine } from '../sim/mines';
import { ANSWER_TIME, BANISHED_FOR, MEETING_RANGE, rivalShip, tally } from '../sim/duel';
import { strengthOfEscort } from '../sim/escort';
import { DUEL_COLOURS } from '../render/styles';
import { JAM_TIME } from '../sim/bandits';
import { type Crate, type Salvage, TRACTOR_RANGE, isOutOfReach } from '../sim/salvage';
import { tunnelsAround } from '../sim/carved';
import { isHollow, nearestDoorstep } from '../sim/shell';
import { type Place, type World, type WorldEvent, gravityAhead, knownPlaces } from '../sim/world';
import { write } from './dom';
import { keyFor, press } from './keys';
import { relationNews } from './names';
import type { Input } from './input';
import { Marker, type ToScreen, place } from './marker';
import { onTouch, withoutKeys } from './touch';

/** Something the pilot could do right now: how to say it to somebody with a keyboard, and the buttons for somebody without. */
interface Prompt {
  says: string;
  buttons?: { text: string; code: string }[];
  /** What a pilot with buttons should still be told. */
  note?: string;
}

/** What has a key of its own at the bottom of the screen. */
type Gadget = GearId | 'mines' | 'torpedoes';

const el = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} in index.html`);
  return found as T;
};

const UNCHARTED: Record<Place['kind'], string> = {
  star: 'Uncharted star',
  planet: 'Uncharted planet',
  station: 'Unknown station',
  field: 'Uncharted field',
  wormhole: 'Unknown anomaly',
  cloud: 'Uncharted cloud',
  sphere: 'Unknown megastructure',
  freighter: 'Unknown ship',
  ring: 'Unknown machine',
  comet: 'Uncharted comet',
  hole: 'Unknown darkness',
  derelict: 'Unknown wreck',
  fortress: 'Unknown moon',
  ruin: 'Unknown stonework',
  nest: 'Unknown tangle',
  warren: 'Unknown mass',
  train: 'Unknown train',
  image: 'Reflection',
  sight: 'Something big',
};
const HIGHLIGHT_SECONDS = 14;
const HOSTILE_RANGE: Record<Gun['part'], number> = { turret: 2500, eye: 2500, mast: 9000, core: 4000 };
/** What a change of heart means for the pilot. */
const STANDING_NEWS: Record<(typeof LEVELS)[number], { better: string; worse: string }> = {
  hostile: { better: '', worse: 'Their ships attack on sight, and their stations want a fine before you dock.' },
  wary: { better: 'Their ships will leave you alone.', worse: 'They will do business with you, at a price.' },
  neutral: { better: 'They have nothing against you.', worse: 'You are nobody special to them any more.' },
  friendly: { better: 'Better prices, and their patrols will help you in a fight.', worse: 'Not what it was, but they still like you.' },
  allied: { better: 'The best prices they have, on everything.', worse: '' },
};

const hostileRange = (t: Target): number => (t.kind === 'raider' ? (t.role === 'rival' ? 60_000 : 8000) : t.kind === 'beast' ? (t.hunting ? 12_000 : 6000) : HOSTILE_RANGE[t.part]);
const strengthOf = (t: Target): { shield: number; hull: number } => (t.kind === 'raider' ? t.build : t.kind === 'beast' ? { shield: 0, hull: BEAST_HULL[t.species] } : STRENGTH[t.part]);
/** Seconds of notice before gravity ends a warp, enough to cut the engine and keep the speed. */
const GRAVITY_WARNING = 2.5;

/** A length of time in words. */
export const minutes = (seconds: number): string => {
  const n = Math.ceil(seconds / 60);
  return n === 1 ? 'minute' : `${n} minutes`;
};

/** Keeps places of a kind together, in an order that says nothing about them. */
const shuffled = (p: Place): number =>
  Object.keys(UNCHARTED).indexOf(p.image?.kind ?? p.kind) + ([...p.id].reduce((sum, c) => (Math.imul(sum, 31) + c.charCodeAt(0)) >>> 0, 7) % 997) / 1000;

export const labelOf = (p: Place): string => (p.charted || p.named ? p.name : p.debris ? 'Debris' : p.water ? 'Uncharted water' : p.kind === 'wormhole' && p.hull ? 'Unknown stonework' : UNCHARTED[p.image?.kind ?? p.kind]);

const describeSalvage = (s: Salvage): string => {
  if (s.kind === 'key') return s.name;
  if (s.kind === 'credits') return credits(s.count);
  if (s.kind === 'goods') return `${s.count} ${GOODS[s.good].name.toLowerCase()}`;
  const one = s.kind === 'mines' ? 'mine' : 'torpedo';
  return `${s.count} ${s.count === 1 ? one : s.kind}`;
};

const formatCountdown = (seconds: number): string => {
  const whole = Math.ceil(seconds);
  return whole < 60 ? `${whole} s` : `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

export const formatDistance = (metres: number): string =>
  metres < 1000 ? `${Math.max(0, Math.round(metres / 10) * 10)} m` : `${(metres / 1000).toFixed(1)} km`;

export class Hud {
  target: Place | null = null;
  private signalShown = '';
  private burntUntil = 0;
  private course: string | null = null;
  /** Called when the pilot picks a target, but not when a scan does. */
  onChoose: (place: Place) => void = () => {};
  /** Makes something on screen press a key when it is touched. */
  asKey: (button: HTMLElement, code: string) => void = () => {};
  private promptShown = '';
  private highlighted: Place[] = [];
  private scanned: Target[] = [];
  private highlightUntil = 0;
  private readonly rows = new Map<string, { button: HTMLButtonElement; name: HTMLElement; range: HTMLElement }>();
  private readonly root = el('hud');
  private readonly list = el('contacts');
  private readonly navMarker: Marker;
  private readonly lockMarker: Marker;
  private readonly scanMarkers = new Map<Place, Marker>();
  private readonly hostileMarkers = new Map<Target, Marker>();
  private readonly looseMarkers = new Map<Crate | Mine, Marker>();
  private readonly lead = el('lead');
  private readonly drift = el('drift');
  private readonly reticle = el('reticle');
  private readonly mode = el('mode');
  private readonly speed = el('speed');
  private readonly help = el('help');
  private readonly settings = el('settings');
  private readonly hurt = el('hurt');
  private readonly heat = el('heat');
  private toldOfLamp = false;
  private toldOfLooking = false;
  private readonly gale = el('gale');
  private readonly shelter = new Marker(el('markers'), 'shelter');
  private readonly stone = new Marker(el('markers'), 'stone');
  private readonly storyMarker = new Marker(el('markers'), 'story');
  private storyShown = '';
  private breathShown = '';

  private world!: World;
  private holdShown = '';
  private gadgetsShown: string | null = null;
  private readonly gadgets = new Map<Gadget, { item: HTMLElement; state: HTMLElement; bar: HTMLElement }>();

  constructor(world: World) {
    this.navMarker = new Marker(el('markers'), 'nav');
    this.lockMarker = new Marker(el('markers'), 'locked');
    for (const button of this.root.querySelectorAll('.done')) button.addEventListener('click', () => {
      this.help.hidden = this.settings.hidden = true;
    });
    this.enter(world);
  }

  /** Points the instruments at a solar system, clearing whatever they showed of the last one. */
  enter(world: World): void {
    this.world = world;
    el('system-name').textContent = world.def.name;
    this.target = world.places.find((p) => p.id === world.def.spawn.facing) ?? null;
    this.highlighted = [];
    this.scanned = [];
    this.highlightUntil = 0;
    this.rows.clear();
    this.list.replaceChildren();
    el('toasts').replaceChildren();
    for (const old of [this.scanMarkers, this.hostileMarkers, this.looseMarkers]) {
      for (const marker of old.values()) marker.remove();
      old.clear();
    }
    const markers = el('markers');
    for (const p of world.places) this.scanMarkers.set(p, new Marker(markers, 'scanned'));
    // Everything that could ever be a target, including guns still asleep.
    const armed = [...world.freighters, ...world.rings.filter((r) => !r.friendly), ...world.derelicts, ...world.fortresses];
    for (const t of [...world.raiders, ...world.birds, ...world.worms, ...armed.flatMap((a) => a.guns)]) this.hostileMarkers.set(t, new Marker(markers, 'hostile'));
    el('torpedoes').replaceChildren(
      ...Array.from({ length: world.stats.torpedo.capacity }, () => document.createElement('i')),
    );
  }

  show(): void {
    this.root.hidden = false;
    // On a phone it would cover everything, and the buttons say what they do.
    this.help.hidden = onTouch();
  }

  /** Something the pilot should know about a flight through several systems. */
  tellTrip(text: string): void {
    this.toast('', text);
  }

  explainFullScreen(): void {
    this.toast('', 'This window does not allow full screen. Open the game in a normal browser tab.');
  }

  /** Clears the view while the ship is between systems. */
  setTravelling(travelling: boolean): void {
    this.root.hidden = travelling;
    this.root.classList.toggle('day', this.world.ground !== null);
    if (!travelling) this.toast(this.world.def.name, this.world.def.description);
    if (!travelling && this.world.ground) this.toast('', 'Cut the engine here and you fall. Start the warp drive to go back up to space.');
  }

  /** Shows where wormholes will lead, if the pilot chose a system on the galaxy map. */
  showCourse(system: string | null): void {
    this.course = system;
    const line = el('course');
    line.hidden = system === null;
    line.textContent = `Course: ${system}`;
  }

  /** Steps aside while a station or a map fills the screen. */
  setAside(aside: boolean): void {
    this.root.hidden = aside;
    if (aside) document.body.classList.remove('steering');
  }

  /** True while a panel is open that the pilot may want to click on. */
  get panelOpen(): boolean {
    return !this.settings.hidden;
  }

  /** Leaves only the gauges, the aiming circle and what the game has to say, or brings the rest back. */
  toggleDisplay(): void {
    const clear = this.root.classList.toggle('clear');
    if (!clear) return;
    this.help.hidden = this.settings.hidden = true;
    this.toast('', `Display hidden. Press ${press('Digit0')} to bring it back.`);
  }

  /** Returns whether one was open. */
  closePanels(): boolean {
    const open = !this.help.hidden || !this.settings.hidden;
    this.help.hidden = this.settings.hidden = true;
    return open;
  }

  toggleHelp(): void {
    this.help.hidden = !this.help.hidden;
    this.settings.hidden = true;
  }

  toggleSettings(): void {
    this.settings.hidden = !this.settings.hidden;
    this.help.hidden = true;
  }

  /** What the autopilot would fly to, and how far off it is. */
  get heading(): string | null {
    const { target } = this;
    return target && `${labelOf(target)}  ${formatDistance(distance(target.position, this.world.ship.position) - target.radius)}`;
  }

  nextTarget(): void {
    const places = this.byDistance();
    const current = places.findIndex((p) => p === this.target);
    const next = places[(current + 1) % places.length];
    if (next) this.choose(next);
  }

  /** Makes the next step of the story the pilot is following the target, if it can be pointed at. */
  targetStory(): void {
    const tale = followed(this.world);
    const now = tale && objective(this.world, tale);
    if (!now) return this.toast('', 'You are not following a story. People at stations have them.');
    if (now.place) return this.choose(now.place);
    if (now.quarry) return this.toast(tale.def.name, `${now.task}. The nearest is ${formatDistance(distance(now.quarry.position, this.world.ship.position))} away. Follow the marker.`);
    const where = now.isLost ? 'It is not on your charts yet' : this.elsewhere(now.system);
    this.toast(tale.def.name, `${now.task}.${where ? ` ${where}.` : ''}`);
  }

  /** Says which way to go for something that is not in sight from here. */
  private elsewhere(system: string): string | null {
    const { def, network } = this.world;
    if (system === def.id) return null;
    return system === def.ground?.system ? 'Back up in space' : `In ${network.find((x) => x.id === system)?.name}`;
  }

  /** A ring that grows with a breath in, and shrinks with a breath out. */
  private updateBreath(): void {
    const now = breathNow(this.world);
    const ring = el('breath');
    ring.hidden = !now;
    if (!now) return;
    ring.style.setProperty('--full', now.full.toFixed(3));
    const line = `${now.name}\n${now.says}\n${now.count ?? ''}`;
    if (line === this.breathShown) return;
    this.breathShown = line;
    el('breath-name').textContent = now.name;
    el('breath-says').textContent = now.says;
    el('breath-count').textContent = String(now.count ?? '');
  }

  /** Keeps the next step of a story in sight, and points at it. */
  private updateStory(frame: Frame, toScreen: ToScreen): void {
    const tale = followed(this.world);
    const now = tale && objective(this.world, tale);
    const details = now && [now.progress && withoutKeys(now.progress), now.place || now.quarry ? null : now.isLost ? 'Not on your charts yet' : now.away ? 'They will be back. Fly off for a couple of minutes' : this.elsewhere(now.system)].filter(Boolean).join(', ');
    const line = now ? [tale.def.name, now.task, details].join('\n') : '';
    if (line !== this.storyShown) {
      this.storyShown = line;
      el('story').hidden = !now;
      el('story-name').textContent = tale?.def.name ?? '';
      el('story-task').textContent = now?.task ?? '';
      el('story-details').textContent = details ?? '';
    }
    this.updateBreath();
    const quarry = now?.quarry;
    if (quarry) {
      const offset = frame.offsetOf(quarry);
      // Up close, or just after a scan, it has a marker of its own.
      const isScanned = this.world.time < this.highlightUntil && this.scanned.includes(quarry);
      if (quarry === this.world.lock || isScanned || length(offset) < hostileRange(quarry)) return this.storyMarker.hide();
      return this.storyMarker.show(toScreen(offset), `${quarry.name}  ${formatDistance(length(offset))}`);
    }
    if (!now?.place || now.place === this.target) return this.storyMarker.hide();
    const offset = frame.offsetTo(now.place.position);
    this.storyMarker.show(toScreen(offset), `${labelOf(now.place)}  ${formatDistance(length(offset) - now.place.radius)}`);
  }

  choose(place: Place): void {
    this.target = place;
    this.onChoose(place);
  }

  announce(event: WorldEvent): void {
    switch (event.type) {
      case 'charted':
        return this.toast(event.place.name, event.place.description);
      case 'sight': {
        const { place, seen, total, credits: paid } = event;
        const all = seen === total ? ` That is everything there is to see on ${this.world.def.name}.` : '';
        return this.toast(place.name, `${place.description} ${seen} of ${total} sights seen.${all}${paid > 0 ? ` ${credits(paid)} for the picture${seen === total ? 's' : ''}.` : ''}`);
      }
      case 'edge':
        return this.toast('', 'The weather is too bad to go any further, and it blows you back. The map shows where the land ends.');
      case 'wormhole': {
        const to = event.place.leadsTo?.system;
        const left = to ? this.world.pilot.banished[to] : undefined;
        return this.toast(event.place.name, left ? `You lost a duel in ${this.nameOf(to!)}, and cannot go back for another ${minutes(left)}.` : 'The way through is closed.');
      }
      case 'scan':
        return this.showScan(event);
      case 'comet':
        return this.toast('', event.inside
          ? `Caught in the tail of ${labelOf(event.place)}. It carries you along, and ${onTouch() ? 'you can gather its gas' : 'N gathers its gas'}.`
          : `Clear of the comet. You are on your own speed again.`);
      case 'hole':
        return this.toast('', event.inside
          ? `${labelOf(event.place)} is pulling you in. Turn away, or cut the engine and swing past it.`
          : `Clear of ${labelOf(event.place)}.`);
      case 'swallowed':
        return this.toast(event.place.name, 'Nothing comes back from there. Your ship is gone.');
      case 'fortress': {
        const { name } = event.place;
        switch (event.phase) {
          case 'firing': return this.toast(name, event.left > 0 ? 'Its guns are awake. The masts hold a field across the way in: shoot them all down.' : 'Its guns are awake.');
          case 'charging': return this.toast('The great gun is charging', 'Keep moving, across its line of fire or close in under it.');
          case 'mast': return this.toast('Mast down', `${event.left} left, and the field is weaker.`);
          case 'open': return this.toast('The field has fallen', 'The shaft at the bottom of the trench is open. The core is at the far end.');
          case 'breaking': return this.toast('The core is breaking up', `You have ${FUSE} seconds. Get out, and then get further out.`);
          case 'gone': {
            const { bounty } = this.world.def.fortresses.find((f) => f.id === event.place.id)!;
            return this.toast(`${name} is gone`, `Bounty: ${credits(bounty)}. What it was hoarding is drifting where its heart used to be.`);
          }
        }
        return;
      }
      case 'derelict':
        switch (event.phase) {
          case 'entered': return this.toast('', `Inside ${event.place.name}. ${onTouch() ? 'Pull in' : `Hold ${press('KeyN')} to take`} what you find.`);
          case 'awake': return this.toast('Something has woken up', 'Its old guns do not like thieves. Shoot them, or get out.');
          case 'quiet': return this.toast('', `The guns of ${event.place.name} are silent.`);
          case 'log': return this.toast("The captain's log", event.log!);
        }
        return;
      case 'ruin': {
        const { phase, awake, total } = event;
        switch (phase) {
          case 'near': return this.toast('Standing stones', `Fly close to all ${total}. Each stays awake for ${AWAKE_FOR} seconds.`);
          case 'stone': return this.toast('', `${awake} of ${total} stones awake.`);
          case 'quiet': return this.toast('', awake > 0 ? `One has fallen quiet. ${awake} of ${total} still awake.` : 'The stones are quiet again.');
          case 'opening': return this.toast('Every stone is awake', 'Something very old is moving.');
          case 'open': return this.toast(`${event.place.name} is open`, 'The way in is lit.');
          case 'entered': return this.toast('', `Inside ${event.place.name}. ${onTouch() ? 'Pull in' : `Hold ${press('KeyN')} to take`} what you find.`);
          case 'words': return this.toast('Cut into the wall', event.words!);
        }
        return;
      }
      case 'crashed':
        return this.toast('You crashed', 'With the engine cut there is nothing to hold you up or turn you aside. Restart it before you get this low.');
      case 'beast': {
        const { name } = event.beast;
        if (event.beast.species === 'worm') {
          switch (event.phase) {
            case 'seen': return this.toast(name, 'It is blind, but it can hear your engine. Cut the engine and drift.');
            case 'strike': return this.toast('It is about to lunge', 'Go quiet, or get out of its way.');
            case 'swallowed': return this.toast('Swallowed', 'Shoot. Anything you fire in here hurts it, and the way out is ahead.');
            case 'spat-out': return this.toast('', `${name} did not like the taste.`);
            case 'lost': return this.toast('', `${name} cannot hear you any more.`);
            case 'driven-off': return this.toast(`${name} has had enough`, 'It brought up everything it ever swallowed.');
          }
          return;
        }
        switch (event.phase) {
          case 'seen': return this.toast(name, 'It has seen you, and it does not want you near its nest. Warp, hide, or drive it off.');
          case 'strike': return this.toast('It is diving', 'Turn hard, out of its path.');
          case 'caught': return this.toast('', `${name} has you in its claws.`);
          case 'lost': return this.toast('', `${name} has given up, and gone home.`);
          case 'driven-off': return this.toast(`${name} has had enough`, 'Its nest is unguarded for a while.');
        }
        return;
      }
      case 'cloud':
        if (event.place.water) return event.inside ? this.toast('Under water', 'Everything is slower down here. Nothing out in space can see you.') : this.toast('', 'You are out of the water, and dripping.');
        if (event.inside && this.world.raiders.some((r) => r.alive && r.mode === 'attack')) this.toast('', 'Hidden in the plasma. Nothing can lock on to you.');
        return;
      case 'sphere':
        this.toast('', event.inside ? `Inside ${event.place.name}. Nobody outside can see you.` : `Clear of ${event.place.name}.`);
        return;
      case 'bubble':
        if (event.inside && this.world.raiders.some((r) => r.alive && r.mode === 'attack')) this.toast('Safe', 'Nothing can hurt you in the bubble round a wormhole, and no weapons work here.');
        return;
      case 'debris':
        if (event.inside) this.toast('', 'Debris has choked your engine. Thrusters only until you are clear.');
        return;
      case 'autopilot':
        return this.showAutopilot(event);
      case 'hold-full':
        return this.toast('', 'Your hold is full.');
      case 'salvaged':
        if (event.contents.kind === 'key') return this.toast(event.contents.name, event.contents.description);
        return this.toast('', `${describeSalvage(event.contents)} aboard.`);
      case 'storm': {
        if (event.phase === 'calm') return this.toast('', 'The storm has passed. Shields will recover.');
        if (event.phase === 'blowing') return this.toast('', this.world.storm!.sheltered ? 'The storm is here. You are out of its way.' : 'The storm is here, and your shield will not hold in it.');
        const near = nearestShelter(this.world);
        const where = near && this.world.places.find((p) => p.id === near.id);
        return this.toast('Solar storm coming', `It strips shields in the open. Dock, or get something big between you and the star${where ? `: ${labelOf(where).replace(/^(Unch|Unkn)/, (m) => `an ${m.toLowerCase()}`)} is nearest` : ''}.`);
      }
      case 'gate':
        if (event.phase === 'sealed') return this.toast('Sealed', event.place.seal?.hint ?? 'It needs a key, and you do not have it.');
        return this.toast(event.phase === 'open' ? `${event.place.name} is open` : '', event.phase === 'open' ? 'Fly in whenever you are ready.' : 'The stones know what you are carrying.');
      case 'no-mines':
        return this.toast('', 'No mines left. Stations sell them, and some raiders carry them.');
      case 'story': {
        const lines = storyNews(event);
        return this.toast(event.phase === 'over' ? '' : event.name, lines.join(' '));
      }
      case 'provoked':
        return this.toast(`${event.faction.name} will not forget that`, 'Everyone in that group is after you now.');
      case 'standing':
        return this.toast(`${event.faction.name}: ${event.level}`, STANDING_NEWS[event.level][event.better ? 'better' : 'worse']);
      case 'relation':
        return this.toast(relationNews(event), event.better ? 'They get on better than they did.' : 'They get on worse than they did.');
      case 'unwelcome':
        return this.toast(`${event.faction.name} will not have you aboard`, this.world.pilot.credits >= event.fine
          ? `${onTouch() ? 'Tap Dock' : `Press ${press('KeyL')}`} again to pay a fine of ${credits(event.fine)} and come in.`
          : `They want a fine of ${credits(event.fine)}, and you do not have it. Bounties and other stations will help.`);
      case 'dock-refused':
        return this.toast('', event.reason === 'speed' ? 'Too fast to dock. Slow down first.' : event.reason === 'outside' ? 'The harbour is in the middle. Fly in to dock.' : 'No station close enough to dock at.');
      case 'gear':
        return this.showGear(event);
      case 'gear-refused':
        return this.toast('', this.refusal(event));
      case 'turret':
        return this.toast('', event.on ? 'Turret on. It will fire at anyone attacking you.' : 'Turret off.');
      case 'heat':
        return this.toast('Too close to the star', 'Its heat burns through your shield, then your hull. Turn away.');
      case 'lamp':
        // Once is enough. After that everybody knows.
        if (!event.on && !this.toldOfLamp) this.toast('Lights out', `${this.world.def.star.name} has switched itself off. It will be back on in half a minute, and until then it is quite cold.`);
        this.toldOfLamp = true;
        return;
      case 'scorched':
        if (this.world.time > this.burntUntil) this.toast('Mind the walls', 'Every time you touch them, they burn you.');
        this.burntUntil = this.world.time + 20;
        return;
      case 'mined-out':
        return this.toast('', 'Nothing left in that one.');
      case 'weapons-locked':
        return this.toast('', event.by === 'warp'
          ? 'Weapons are offline during warp. Cut the engine' + (onTouch() ? '' : ` with ${press('KeyZ')}`) + ' to coast and fire.'
          : event.by === 'bubble' ? 'No weapons work this close to a wormhole. Nobody can fire at you here either.'
          : `You cannot fire through the shield. ${onTouch() ? 'Tap it' : `Press ${press(`Digit${gearKey(raisedShield(this.world) ?? 'aegis')}`)}`} to lower it.`);
      case 'no-torpedoes':
        return this.toast('', 'No torpedoes left. Stations restock them.');
      case 'under-attack':
        return this.toast(event.raider.name, 'Hostile, and closing on you.');
      case 'secret':
        return this.toast(event.secret.name, `${event.secret.description}${event.got.length > 0 ? ` You found ${event.got.length > 1 ? `${event.got.slice(0, -1).join(', ')} and ${event.got.at(-1)}` : event.got[0]}.` : ''}`);
      case 'duel':
        return this.showDuel(event);
      case 'duel-refused':
        return event.reason === 'safe' ? this.toast('', `Nobody may fight a duel in ${this.world.def.name}. It is a safe place to meet.`)
          : event.reason === 'escort' ? this.toast('', 'You have no companions to fight for you. Hire some at any station.')
          : this.toast('', 'There is no room for a duel here. Fly out into the open first.');
      case 'pardoned':
        return this.toast('', `You may go back to ${this.nameOf(event.system)} now.`);
      case 'bandits':
        return this.toast('Bandits', `${event.count === 2 ? 'Two' : 'Three'} of them, right behind you.`);
      case 'jammed':
        return event.on
          ? this.toast('Warp drive knocked out', `It needs ${JAM_TIME} seconds to restart. Fight them off, or dodge until it does.`)
          : this.toast('', 'The warp drive is working again.');
      case 'lock-broken':
        if (this.world.cloud) return;
        return this.toast('', 'You shook them off. They will need a moment to find you.');
      case 'raider-destroyed':
        if (event.bounty === null) return;
        return this.toast('', event.bounty > 0 ? `${event.raider.name} destroyed. Bounty: ${credits(event.bounty)}.` : `${event.raider.name} destroyed. Nobody pays for that.`);
      case 'gun-destroyed':
        if (event.left > 0) this.toast('', `${event.gun.part === 'eye' ? 'Eye' : 'Turret'} destroyed, ${event.left} left. Bounty: ${credits(GUN_BOUNTY)}.`);
        return;
      case 'ring': {
        const { name } = event.place;
        if (event.phase === 'defending') return this.toast('', `${name} is shooting at whoever is after you.`);
        if (event.phase === 'dark') return this.toast(`${name} has gone dark`, 'Its eyes are all gone. It will need time to grow more.');
        return this.toast(name, 'It is firing at you. Shoot out its six eyes, or dive through the middle where it cannot see.');
      }
      case 'image': {
        const { places, ships } = event;
        const what = [places.length === 1 && ships === 0 ? 'one' : '', places.length > 0 && places.length + ships > 1 ? `${places.length} ${places.length === 1 ? 'place' : 'places'}` : '', ships > 0 ? `${ships} ${ships === 1 ? 'ship' : 'ships'}` : ''].filter(Boolean).join(' and ');
        return this.toast(places.length + ships === 1 && places[0] ? places[0].name : 'Only reflections', places.length + ships === 1 && places[0] ? places[0].description : `The scanner has seen through ${what}. There is nothing there.`);
      }
      case 'shatter':
        return;
      case 'whale-song':
        return event.first ? this.toast('That was a whale', 'There are whales down here. They are very big, and they mean no harm.') : undefined;
      case 'slip':
        if (event.phase === 'soon') this.toast('Time is slipping', 'The fire is about to move. Keep away from the walls for a few seconds.');
        return;
      case 'tap':
        return this.toast('', event.growing ? `${this.world.def.star.name} is growing back. Look at it now.` : `${this.world.def.star.name} is getting smaller.`);
      case 'train':
        return event.phase === 'noticed' ? this.toast('', `The driver of ${labelOf(event.place)} has seen you. Keep up with it for a few seconds.`)
          : this.toast('', 'The driver waves, and throws you a parcel.');
      case 'freighter': {
        const { name } = event.place;
        if (event.phase === 'firing') return this.toast(name, 'Its turrets are firing. Destroy them all to stop the ship.');
        if (event.phase === 'disabled') return this.toast(`${name} disabled`, 'It has no guns left, and it is slowing down.');
        return this.toast('Cargo doors open', onTouch() ? 'Fly in from behind and take what you want.' : `Fly in from behind and hold ${press('KeyN')} to take what you want.`);
      }
      case 'player-destroyed':
        return this.toast('Ship destroyed', this.world.duel?.stage === 'fight' ? 'A new one is being readied. Your cargo is safe.' : 'A new one is being readied. Its cargo is lost.');
      case 'relaunched':
        return this.toast('', 'Relaunched with a fresh ship.');
      case 'hit':
        if (event.onPlayer) this.flashHurt(event.layer);
        return;
      case 'ship': {
        if (this.world.jammed > 0 && !event.gravitySource) {
          if (event.event === 'warp-blocked') this.toast('', `The warp drive is knocked out for another ${Math.ceil(this.world.jammed)} seconds.`);
          return;
        }
        const source = event.gravitySource ? labelOf(event.gravitySource) : 'something large';
        if (event.gravitySource?.debris) {
          if (event.event === 'warp-blocked') this.toast('', 'The warp drive will not run among debris. Thrust clear first.');
          return;
        }
        const plasma = event.gravitySource?.kind === 'cloud';
        if (event.gravitySource?.water) {
          if (event.event === 'warp-blocked') this.toast('', 'The warp drive will not run under water. Swim up first.');
          return;
        }
        if (event.event === 'warp-blocked') this.toast('', plasma ? 'The warp drive will not run in plasma. Fly clear first.' : `Too close to ${source} to warp. Fly clear first.`);
        // The autopilot meant to stop there.
        if (event.event === 'warp-interrupted' && !this.world.autopilot) this.toast('', `${plasma ? 'The plasma stopped your warp drive' : `Pulled out of warp by ${source}`}. Cut the engine first to coast through.`);
      }
    }
  }

  update(frame: Frame, input: Input, toScreen: ToScreen): void {
    const { ship } = this.world;
    const speed = length(ship.velocity);
    write(this.speed, Math.round(speed).toLocaleString('en-GB'));
    write(this.mode, this.describeMode(speed));
    this.heat.style.opacity = String(Math.min(1, this.world.heat * 1.6));
    this.updateGauges();
    this.updateHold();
    this.updatePrompt();
    this.updateGadgets();

    document.body.classList.toggle('steering', input.enabled && input.mouseFlight);
    this.root.classList.toggle('looking', input.looking);
    this.reticle.hidden = !input.mouseFlight;
    const reach = Math.min(window.innerWidth, window.innerHeight) * 0.38;
    place(
      this.reticle,
      input.pointer?.x ?? window.innerWidth / 2 + input.steer.x * reach,
      input.pointer?.y ?? window.innerHeight / 2 - input.steer.y * reach,
    );

    // Shows where the ship is really going, which differs from where it points while drifting.
    const heading = toScreen(scale(normalize(ship.velocity), 1000));
    this.drift.hidden = speed < 8 || !heading.visible;
    place(this.drift, heading.x, heading.y, 'rotate(45deg)');

    this.updateContacts(frame);
    this.updatePlaces(frame, toScreen);
    this.updateHostiles(frame, toScreen);
    this.updateSignal();
    this.updateWeather(frame, toScreen);
    this.updateStones(frame, toScreen);
    this.updateStory(frame, toScreen);
    this.updateLoose(frame, toScreen);
  }

  private nameOf(system: string): string {
    return this.world.network.find((s) => s.id === system)?.name ?? 'that system';
  }

  private showDuel({ phase, rival, mine, theirs, ours }: Extract<WorldEvent, { type: 'duel' }>): void {
    const left = (n: number): string => (n === 1 ? 'one companion' : `${n} companions`);
    switch (phase) {
      case 'met': return this.toast(rival.name, this.world.duel!.safe ? 'Another pilot, passing through. Nobody fights here.' : 'Another pilot, and not looking for trouble. You could challenge them.');
      case 'challenged': return this.toast(`${rival.name} challenges you`, `${onTouch() ? 'Turning it down counts as a retreat' : `Press ${press('Enter')} to fight. ${press('Backspace')} turns it down, which counts as a retreat`}, and so does no answer within ${ANSWER_TIME} seconds.`);
      case 'begun': return this.toast('The duel is on', `Shoot down the companions of ${rival.name} before yours are gone.`);
      case 'down': return ours ? this.toast('', `You have lost a companion. ${mine > 0 ? `${mine} left.` : 'That was the last.'}`) : this.toast('', `Companion down. ${theirs > 0 ? `${rival.name} has ${left(theirs)} left.` : 'That was the last.'}`);
      case 'won': return this.toast('You won', `${rival.name} has to leave the system. Your companions will be ready for the next one.`);
      case 'lost': return this.toast('You lost', `Your companions are gone, and you are banished from ${this.world.def.name} for ${minutes(BANISHED_FOR)}.`);
      case 'retreated': return this.toast('You retreated', 'You are back at a wormhole, where nobody can fire at you.');
      case 'fled': return this.toast(`${rival.name} turned you down`, 'Your escort was too strong for them. It counts as a retreat on their record.');
    }
  }

  private showAutopilot({ status, place }: Extract<WorldEvent, { type: 'autopilot' }>): void {
    const name = labelOf(place);
    if (status === 'engaged') {
      this.toast('', `Autopilot on. Heading for ${name}.${this.toldOfLooking ? '' : onTouch() ? ' Drag to look around.' : ' Move the mouse to look around.'}`);
      this.toldOfLooking = true;
    }
    else if (status === 'lost') this.toast('', 'The autopilot cannot see debris. You have the controls.');
    else if (status === 'stopped') this.toast('Autopilot off', 'You are under attack, so it has given you the controls.');
    else if (status === 'off') this.toast('', 'Autopilot off. You have the controls.');
    else this.toast('', `Autopilot off. Arrived at ${name}${place.kind === 'wormhole' && isSealed(place) ? '' : place.kind === 'wormhole' ? `; fly in to go ${this.course ? `to ${this.course}` : 'through'}` : place.kind === 'sphere' && !this.world.sphere ? '; the way in is ahead' : place.kind === 'freighter' ? ', just out of reach of its guns' : place.kind === 'train' ? '. Fly along with it, and the driver may notice' : place.kind === 'ring' ? '; the way through is straight ahead' : place.kind === 'comet' ? ' and riding along with it' : place.kind === 'hole' ? ', just outside its pull' : place.kind === 'derelict' ? '; the way in is straight ahead' : place.kind === 'fortress' ? ', just out of reach of its guns' : place.kind === 'ruin' ? '; its face is straight ahead' : place.kind === 'nest' ? ', and no closer than is wise' : place.hasLand ? '; fly on down to enter its air' : ''}.`);
  }

  private showGear({ id, phase }: Extract<WorldEvent, { type: 'gear' }>): void {
    if (phase === 'ready' && !SINGLE_USE.includes(id)) this.toast('', `${GEAR[id].name} ready.`);
    if (id === 'cloak' && phase === 'active') this.toast('Cloaked', 'Nobody can see you. Firing or being hit ends it.');
    if (id === 'cloak' && phase === 'cooling') this.toast('', `Cloak down. It needs ${GEAR_TIMES.cloak.cooling} seconds.`);
    if (id === 'aegis' || id === 'aegisOnce') {
      if (phase === 'active') this.toast(`${GEAR[id].name} up`, 'Weapons cannot hurt you for a minute, and you cannot fire.');
      if (phase === 'cooling') this.toast('', id === 'aegis' ? 'Battleship shield down.' : 'One-shot shield burnt out. Stations sell more.');
    }
    if (id === 'emp' && phase === 'cooling') this.toast('', 'Raiders and turrets in range are knocked out.');
    if (id === 'slingshot' && phase === 'cooling') this.toast('', 'Engine cut to keep your speed. ' + (onTouch() ? 'Tap Start engine when you want it back.' : 'Z starts it again.'));
  }

  private refusal({ id, reason }: Extract<WorldEvent, { type: 'gear-refused' }>): string {
    const { name } = GEAR[id];
    if (reason === 'missing') return `No ${id === 'emp' ? 'EMP' : name.toLowerCase()} fitted. Stations sell them.`;
    if (reason === 'shield') return id === 'emp' ? 'The EMP cannot reach through your shield.' : 'You already have a shield up.';
    if (reason === 'bubble') return `${name} will not work this close to a wormhole.`;
    if (reason === 'warp') return `${name} will not work during warp.`;
    if (reason === 'debris') return `${name} will not work among debris.`;
    return `${name} is still recharging.`;
  }

  private updateHold(): void {
    const { hold, stats, pilot } = this.world;
    write(el('credits'), credits(pilot.credits));
    const count = el('hold-count');
    write(count, `Hold ${holdUsed(hold)} of ${stats.holdSize}`);
    count.classList.toggle('full', holdSpace(hold, stats) < 1);
    const wanted = GOOD_IDS.filter((id) => hold[id]).map((id) => `${GOODS[id].name}\t${hold[id]}`);
    wanted.push(...pilot.keys.map((k) => `${k.name}\tkey`));
    if (wanted.join() === this.holdShown) return;
    this.holdShown = wanted.join();
    el('hold').replaceChildren(...wanted.map((line) => {
      const item = document.createElement('li');
      item.append(...line.split('\t').map((text) => Object.assign(document.createElement('span'), { textContent: text })));
      return item;
    }));
  }

  /** Something is out there. More bars mean that it is closer. */
  private updateSignal(): void {
    const { signal } = this.world;
    const line = el('signal');
    line.hidden = signal <= 0;
    const share = `${Math.ceil(signal * 10) * 10}%`;
    if (this.signalShown === share) return;
    this.signalShown = share;
    line.style.setProperty('--signal', share);
    line.firstChild!.textContent = signal > 0.75 ? 'Very strong signal' : signal > 0.4 ? 'Strong signal' : 'Faint signal';
  }

  /** Counts down to a storm and through it, and points at the nearest place to hide. */
  private updateWeather(frame: Frame, toScreen: ToScreen): void {
    const { storm, relaunchIn } = this.world;
    const line = el('weather');
    line.hidden = !storm || storm.phase === 'calm';
    this.gale.style.opacity = String(gale(this.world) * (storm?.sheltered ? 0.15 : 0.8));
    if (!storm || storm.phase === 'calm') return this.shelter.hide();
    const { sheltered } = storm;
    write(line, `${storm.phase === 'coming' ? 'Solar storm in' : 'Solar storm,'} ${formatCountdown(storm.left)}${storm.phase === 'coming' ? '' : ' left'}: ${sheltered ? 'sheltered' : 'in the open'}`);
    line.classList.toggle('exposed', !sheltered);
    const shelter = sheltered || relaunchIn > 0 ? null : nearestShelter(this.world);
    const at = shelter && toScreen(frame.offsetTo(shelter.point));
    if (!at) return this.shelter.hide();
    this.shelter.show(at, `Shelter ${formatDistance(distance(shelter!.point, this.world.ship.position))}`);
  }

  /** Points at the nearest stone still asleep, close to a ruin that is still shut. */
  private updateStones(frame: Frame, toScreen: ToScreen): void {
    const ruin = this.world.ruins.find((r) => r.open === 0 && r.told);
    const next = ruin && nextStone(this.world, ruin);
    if (!next) return this.stone.hide();
    this.stone.show(toScreen(frame.offsetTo(next)), `Stone  ${formatDistance(distance(next, this.world.ship.position))}`);
  }

  /** The one thing the pilot could do right here, if there is one. */
  private updatePrompt(): void {
    const box = el('prompt');
    const prompt = this.prompt();
    box.hidden = !prompt;
    if (!prompt) return;
    if (!onTouch() || !prompt.buttons) {
      if (this.promptShown) box.classList.remove('buttons');
      this.promptShown = '';
      return write(box, onTouch() ? prompt.note ?? prompt.says : prompt.says);
    }
    const { buttons, note = '' } = prompt;
    // The same buttons stay, so that a finger can keep one down while the words on it change.
    const kind = buttons.map((b) => b.code).join();
    if (this.promptShown !== kind) {
      this.promptShown = kind;
      box.classList.add('buttons');
      box.replaceChildren(document.createElement('span'), ...buttons.map(({ code }) => {
        const button = Object.assign(document.createElement('button'), { type: 'button' });
        this.asKey(button, code);
        return button;
      }));
    }
    write(box.children[0]!, note);
    buttons.forEach(({ text }, i) => write(box.children[i + 1]!, text));
  }

  private prompt(): Prompt | null {
    const { mining, tractor, hold, stats, relaunchIn, haven, gravitySource } = this.world;
    if (relaunchIn > 0) return null;
    const duel = this.duelPrompt();
    if (duel) return duel;
    const beam = (active: boolean, doing: string, todo: string): Prompt =>
      ({ says: active ? doing : `Hold ${press('KeyN')} to ${todo}`, buttons: [{ text: active ? doing : `Hold to ${todo}`, code: 'KeyN' }] });
    if (tractor.target) {
      const what = describeSalvage(tractor.target.contents);
      return beam(tractor.active, `Pulling in ${what}`, `pull in ${what}`);
    }
    if (mining.target) {
      const what = describeYields(mining.target.yields);
      if (holdSpace(hold, stats) < 1) return { says: 'Your hold is full' };
      return mining.target.gas ? beam(mining.active, `Gathering ${what}`, `gather ${what}`) : beam(mining.active, `Mining ${what}`, `mine ${what}`);
    }
    if (haven && canDock(this.world)) return { says: `Press ${press('KeyL')} to dock at ${haven.name}`, buttons: [{ text: `Dock at ${haven.name}`, code: 'KeyL' }] };
    if (haven && mustFlyIn(this.world)) return { says: `Fly in to dock at ${haven.name}` };
    return gravitySource?.hasLand ? { says: `Fly down to enter the air of ${labelOf(gravitySource)}` } : null;
  }

  private duelPrompt(): Prompt | null {
    const { duel, pilot, ship } = this.world;
    if (!duel?.rival) return null;
    const { rival } = duel;
    const match = `their strength is ${strengthOfEscort(rival.escort)}, yours is ${strengthOfEscort(pilot.escort)}`;
    const note = match.replace('their', 'Their');
    const retreat = { text: 'Retreat', code: 'Backspace' };
    if (duel.stage === 'challenged') {
      const left = `(${Math.ceil(duel.left)} s)`;
      return { says: `${press('Enter')} to fight ${rival.name}, ${press('Backspace')} to retreat ${left}: ${match}`, note: `${note} ${left}`, buttons: [{ text: `Fight ${rival.name}`, code: 'Enter' }, retreat] };
    }
    if (duel.stage === 'fight') return { says: `${press('Backspace')} to retreat`, buttons: [retreat] };
    if (duel.stage !== 'met' || duel.safe || distance(rivalShip(this.world)!.position, ship.position) > MEETING_RANGE * 1.6) return null;
    return { says: `${press('Enter')} to challenge ${rival.name}: ${match}`, note, buttons: [{ text: `Challenge ${rival.name}`, code: 'Enter' }] };
  }

  private describeMode(speed: number): string {
    const { ship, stats, relaunchIn, gravitySource, autopilot, cloud, debris } = this.world;
    if (relaunchIn > 0) return 'Relaunching';
    if (this.world.heat > 0) return 'Burning: turn away';
    const { ground } = this.world;
    if (ground && ship.drive === 'normal') {
      const up = `${(Math.round(Math.max(0, altitude(ground, ship.position)) / 10) * 10).toLocaleString('en-GB')} m up`;
      return ship.engineCut ? `Falling, ${up}` : up;
    }
    if (ground) return `Leaving for space ${Math.round(ship.warpCharge * 100)}%`;
    if (this.world.swallowedBy) return 'Swallowed: start shooting';
    const hunter = this.world.worms.find((w) => w.hunting);
    if (hunter) return hunter.quietFor > 0.3 ? 'Silent: it is listening' : 'It can hear your engine';
    const breaking = this.world.fortresses.find((f) => f.stage === 'breaking');
    if (breaking) return `Get clear: ${formatCountdown(breaking.left)}`;
    const waking = this.world.ruins.find((r) => r.open === 0 && awakeIn(r) > 0);
    if (waking) return `Stones ${awakeIn(waking)} of ${waking.stones.length}: ${Math.ceil(Math.min(...waking.stones.filter((s) => s > 0)))} s`;
    if (this.world.duel?.stage === 'fight') {
      const { mine, theirs } = tally(this.world);
      return `Duel: ${mine} of yours, ${theirs} of theirs`;
    }
    if (this.world.jammed > 0) return `Warp knocked out: ${Math.ceil(this.world.jammed)} s`;
    if (autopilot) {
      if (ship.drive === 'charging') return `Autopilot, warp ${Math.round(ship.warpCharge * 100)}%`;
      if (ship.drive === 'warp') return 'Autopilot, in warp';
      if (tunnelsAround(this.world.places, ship.position)) return 'Autopilot, slow through tunnels';
      return gravitySource && gravitySource !== autopilot ? 'Autopilot, leaving gravity' : 'Autopilot on';
    }
    if (debris) return ship.thrusterLockout ? 'Thrusters recharging' : 'Debris: thrusters only';
    const { phase } = this.world.gear.timers.cloak;
    if (this.world.bubble && ship.drive === 'normal') return 'Safe bubble, no weapons';
    if (raisedShield(this.world) && ship.drive === 'normal') return 'Shield up, weapons blocked';
    if (phase === 'engaging') return 'Cloaking: no thrust or weapons';
    if (cloud) return cloud.water ? 'Under water, no warp' : 'Hidden in plasma, no warp';
    if (phase === 'active' && ship.drive === 'normal') return 'Cloaked';
    if (ship.drive === 'charging') return `Warp charging ${Math.round(ship.warpCharge * 100)}%`;
    if (ship.drive === 'warp') {
      const ahead = gravityAhead(this.world, GRAVITY_WARNING);
      if (!ahead) return 'Warp, weapons offline';
      if (ahead.debris) return 'Debris ahead';
      const coast = onTouch() ? 'cut engine to coast' : 'Z to coast';
      return ahead.water ? 'Water ahead' : ahead.kind === 'cloud' ? `Plasma ahead, ${coast}` : `Gravity ahead, ${coast}`;
    }
    if (this.world.ride) return 'Riding the comet';
    const out = wayOut(this.world);
    if (out && ship.engineCut) return 'Falling past the hole';
    if (out) return out === 'engine' ? 'Pulled in: turn away' : out === 'thruster' ? 'Too close: use thrusters' : 'Falling in: cut and swing past';
    if (ship.engineCut) return speed > stats.thrusterSpeed * 1.2 ? 'Coasting, weapons live' : 'Engine cut, drifting';
    return gravitySource ? 'Warp unavailable: gravity' : 'Warp ready';
  }

  private updateGauges(): void {
    const { ship, stats, defences, arms } = this.world;
    const fill = (id: string, amount: number): void => {
      el(id).style.transform = `scaleX(${amount})`;
    };
    fill('throttle', ship.throttle);
    fill('thruster', ship.thrusterEnergy / stats.thrusterCapacity);
    fill('shield', defences.shield / stats.shield);
    fill('hull', defences.hull / stats.hull);
    fill('power', arms.power / stats.weaponPower);
    el('thruster').closest('.gauge')!.classList.toggle('empty', ship.thrusterLockout);
    el('hull').closest('.gauge')!.classList.toggle('low', defences.hull < stats.hull * 0.35);
    [...el('torpedoes').children].forEach((pip, i) => pip.classList.toggle('loaded', i < arms.torpedoes));
  }

  private showScan({ nearby, ships, revealed, faintNear }: Extract<WorldEvent, { type: 'scan' }>): void {
    this.highlighted = nearby;
    this.scanned = ships;
    this.highlightUntil = this.world.time + HIGHLIGHT_SECONDS;
    const found = revealed[0];
    if (found) {
      this.target = found;
      const range = formatDistance(length(sub(found.position, this.world.ship.position)) - found.radius);
      this.toast('Hidden signal found', `Something is out there, ${range} away. It is now your target.`);
    } else if (faintNear) {
      this.target = faintNear;
      const name = faintNear.charted ? faintNear.name : `an ${UNCHARTED[faintNear.kind].toLowerCase()}`;
      this.toast('Faint signal', `Strongest near ${name}, now your target. Fly there and scan again.`);
    } else {
      this.toast('', `Scan complete. ${nearby.length > 0 ? `Nearby places are marked in blue${ships.length > 0 ? ', and enemy ships in red' : ''}.` : ships.length > 0 ? 'Enemy ships are marked in red.' : 'Nothing in range.'}`);
    }
  }

  private byDistance(): Place[] {
    const from = this.world.ship.position;
    return knownPlaces(this.world).sort((a, b) => length(sub(a.position, from)) - length(sub(b.position, from)));
  }

  private updateContacts(frame: Frame): void {
    const places = knownPlaces(this.world);
    const fixed = this.world.places.filter((p) => p.kind !== 'freighter' && p.kind !== 'train' && !p.image);
    // One that has been seen through is no use on a list.
    for (const p of this.world.places) if (p.image) this.rows.get(p.id)?.button.parentElement!.toggleAttribute('hidden', p.charted);
    const charted = fixed.filter((p) => p.charted).length;
    write(el('chart-count'), `${charted} of ${fixed.length} places charted`);
    // Reflections would give themselves away if they always came last.
    const listed = places.some((p) => p.image) ? [...places].sort((a, b) => shuffled(a) - shuffled(b)) : places;
    for (const p of listed) {
      let row = this.rows.get(p.id);
      if (!row) {
        const button = document.createElement('button');
        const name = document.createElement('span');
        const range = document.createElement('span');
        button.append(name, range);
        button.addEventListener('click', () => {
          this.choose(p);
          button.blur();
        });
        const item = document.createElement('li');
        item.append(button);
        this.list.append(item);
        row = { button, name, range };
        this.rows.set(p.id, row);
      }
      write(row.name, labelOf(p));
      write(row.range, formatDistance(length(frame.offsetTo(p.position)) - p.radius));
      row.button.classList.toggle('charted', p.charted);
      const pressed = String(p === this.target);
      if (row.button.getAttribute('aria-pressed') !== pressed) row.button.setAttribute('aria-pressed', pressed);
    }
  }

  private updatePlaces(frame: Frame, toScreen: ToScreen): void {
    const highlighting = this.world.time < this.highlightUntil;
    const describe = (p: Place): [ReturnType<ToScreen>, string] => {
      // From outside, a sphere is marked at its nearest door, and a fortress at its shaft.
      const open = this.world.fortresses.find((f) => f.place === p && f.stage === 'open' && distance(p.position, this.world.ship.position) > p.radius - 250);
      const door = open !== undefined || (isHollow(p) && p !== this.world.sphere);
      const offset = frame.offsetTo(open ? shaftMouth(open) : isHollow(p) && door ? nearestDoorstep(p, this.world.ship.position) : p.position);
      return [toScreen(offset), `${labelOf(p)}${door ? ', way in' : ''}  ${formatDistance(length(offset) - (door ? 0 : p.radius))}`];
    };
    for (const [p, marker] of this.scanMarkers) {
      if (highlighting && p !== this.target && this.highlighted.includes(p)) marker.show(...describe(p));
      else marker.hide();
    }
    if (this.target) this.navMarker.show(...describe(this.target));
    else this.navMarker.hide();
  }

  /** Marks drifting wreckage and enemy mines close enough to matter. */
  private updateLoose(frame: Frame, toScreen: ToScreen): void {
    const { crates, mines } = this.world;
    const loose = [...crates, ...mines.filter((m) => m.from === 'raider')];
    for (const [thing, marker] of this.looseMarkers) {
      if (loose.includes(thing)) continue;
      marker.remove();
      this.looseMarkers.delete(thing);
    }
    for (const thing of loose) {
      const isCrate = 'contents' in thing;
      let marker = this.looseMarkers.get(thing);
      if (!marker) this.looseMarkers.set(thing, (marker = new Marker(el('markers'), isCrate ? 'crate' : 'mine')));
      const offset = frame.offsetOf(thing);
      const at = toScreen(offset);
      if (length(offset) > (isCrate ? TRACTOR_RANGE * 2 : 1200) || !at.visible || (isCrate && isOutOfReach(thing, this.world.ship.position))) marker.hide();
      else marker.show(at, isCrate ? describeSalvage(thing.contents) : 'Mine');
    }
  }

  /** Shows what each piece of equipment is doing, with a bar that fills or drains. */
  private updateGadgets(): void {
    const { arms, gear, pilot } = this.world;
    // A one-shot shield has left the loadout by the time it is up, but the pilot still needs its timer.
    const up = raisedShield(this.world);
    const fitted = GEAR_IDS.filter((id) => pilot.loadout.gear.includes(id) || id === up);
    if (this.gadgetsShown !== fitted.join()) {
      this.gadgetsShown = fitted.join();
      this.gadgets.clear();
      this.addGadget('mines', '1', 'Mines');
      for (const id of fitted) this.addGadget(id, gearKey(id), GEAR[id].name);
      this.addGadget('torpedoes', '8', 'Torpedoes');
      el('gadgets').replaceChildren(...[...this.gadgets.values()].map((g) => g.item));
    }
    const show = (id: Gadget, state: string, look: string, amount = 0): void => {
      const gadget = this.gadgets.get(id);
      if (!gadget) return;
      write(gadget.state, state);
      gadget.item.className = look;
      gadget.bar.style.transform = `scaleX(${amount})`;
    };
    show('mines', String(arms.mines), arms.mines === 0 ? 'spent' : '');
    show('torpedoes', String(arms.torpedoes), arms.torpedoes === 0 ? 'spent' : '');
    show('turret', gear.turretOn ? 'On' : 'Off', gear.turretOn ? 'active' : '');
    for (const id of Object.keys(gear.timers) as TimedGear[]) {
      const { phase, left } = gear.timers[id];
      if (phase === 'ready') show(id, 'Ready', '');
      else {
        const share = left / GEAR_TIMES[id][phase];
        show(id, formatCountdown(left), phase, phase === 'active' ? share : 1 - share);
      }
    }

    const { phase, left } = gear.timers.cloak;
    const gauge = el('cloak-gauge');
    gauge.hidden = !fitted.includes('cloak');
    gauge.className = `gauge cloak ${phase}`;
    const share = phase === 'ready' ? 1 : left / GEAR_TIMES.cloak[phase];
    el('cloak').style.transform = `scaleX(${phase === 'active' ? share : 1 - share})`;
  }

  private addGadget(id: Gadget, key: string, name: string): void {
    const item = document.createElement('li');
    const [state, bar] = [document.createElement('b'), document.createElement('i')];
    // Kept right by the key settings if the pilot chooses another.
    const cap = document.createElement('kbd');
    cap.dataset.does = `flying:Digit${key}`;
    cap.textContent = keyFor(`Digit${key}`) ?? '';
    cap.hidden = cap.textContent === '';
    item.append(cap, ` ${name}`, state, bar);
    item.dataset.gadget = id;
    this.asKey(item, `Digit${key}`);
    this.gadgets.set(id, { item, state, bar });
  }

  private updateHostiles(frame: Frame, toScreen: ToScreen): void {
    const { lock, ship, stats } = this.world;
    const lost = (t: Target): boolean => t.kind === 'raider' && t.lostFor > 0;
    const label = (t: Target): string => (t.kind === 'raider' && t.role === 'rival' ? `${t.name}  ${formatDistance(distance(t.position, ship.position))}` : lost(t) ? 'Lost you' : t.kind === 'beast' ? t.name : t.kind === 'gun' && t.part === 'mast' ? 'Mast' : t.kind === 'gun' && t.part === 'core' ? 'Core' : '');
    const awake = new Set(targets(this.world));
    const scanned = this.world.time < this.highlightUntil ? this.scanned : [];
    const peaceful = (t: Target): string | null => {
      const ship = t.kind === 'raider' ? t : t.kind === 'gun' ? this.world.freighters.find((f) => f.guns.includes(t)) : undefined;
      if (t.kind === 'raider' && t.role) return DUEL_COLOURS[t.role];
      return ship && !isAgainst(this.world, ship) ? factionOf(this.world, ship.faction)!.colour : null;
    };
    for (const [target, marker] of this.hostileMarkers) {
      marker.tint(peaceful(target));
      const offset = frame.offsetOf(target);
      const isFar = length(offset) >= hostileRange(target);
      if (target.alive && awake.has(target) && target !== lock && (!isFar || scanned.includes(target))) marker.show(toScreen(offset), isFar ? `${target.name}  ${formatDistance(length(offset))}` : label(target));
      else marker.hide();
    }
    this.lead.hidden = true;
    if (!lock) {
      this.lockMarker.hide();
      return;
    }
    const offset = frame.offsetOf(lock);
    const range = length(offset);
    this.lockMarker.show(toScreen(offset), `${lock.name}  ${formatDistance(range)}${lost(lock) ? '  Lost you' : ''}`, {
      shield: lock.defences.shield / Math.max(1, strengthOf(lock).shield),
      hull: lock.defences.hull / strengthOf(lock).hull,
    });
    if (range > stats.laser.range || ship.drive === 'warp') return;
    const aim = toScreen(leadPoint(offset, sub(lock.velocity, ship.velocity), stats.laser.speed));
    this.lead.hidden = !aim.visible;
    place(this.lead, aim.x, aim.y);
  }

  private flashHurt(layer: 'shield' | 'hull'): void {
    this.hurt.classList.toggle('shielded', layer === 'shield');
    this.hurt.animate([{ opacity: layer === 'shield' ? 0.6 : 1 }, { opacity: 0 }], { duration: 380, easing: 'ease-out' });
  }

  private toast(title: string, body: string): void {
    const toast = document.createElement('div');
    toast.className = title ? 'toast' : 'toast brief';
    if (title) {
      const heading = document.createElement('strong');
      heading.textContent = title;
      toast.append(heading);
    }
    const text = document.createElement('p');
    text.textContent = body;
    toast.append(text);
    toast.addEventListener('animationend', () => toast.remove());
    const box = el('toasts');
    box.append(toast);
    while (box.children.length > 3) box.firstElementChild!.remove();
  }
}
