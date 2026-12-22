import type { Frame } from '../render/frame';
import { leadPoint } from '../sim/combat';
import { GOODS, GOOD_IDS, holdSpace, holdUsed } from '../sim/goods';
import { length, normalize, scale, sub } from '../sim/math';
import { describeYields } from '../sim/mining';
import type { Mine } from '../sim/mines';
import { RAIDER, type Raider } from '../sim/raiders';
import { type Crate, type Salvage, TRACTOR_RANGE } from '../sim/salvage';
import { type Place, type World, type WorldEvent, gravityAhead, knownPlaces } from '../sim/world';
import type { Input } from './input';
import { Marker, type ToScreen, place } from './marker';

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
};
const HIGHLIGHT_SECONDS = 14;
const HOSTILE_RANGE = 8000;
/** Seconds of notice before gravity ends a warp, enough to cut the engine and keep the speed. */
const GRAVITY_WARNING = 2.5;

const labelOf = (p: Place): string => (p.charted ? p.name : p.debris ? 'Debris' : UNCHARTED[p.kind]);

const describeSalvage = (s: Salvage): string => {
  if (s.kind === 'goods') return `${s.count} ${GOODS[s.good].name.toLowerCase()}`;
  const one = s.kind === 'mines' ? 'mine' : 'torpedo';
  return `${s.count} ${s.count === 1 ? one : s.kind}`;
};

const formatDistance = (metres: number): string =>
  metres < 1000 ? `${Math.max(0, Math.round(metres / 10) * 10)} m` : `${(metres / 1000).toFixed(1)} km`;

export class Hud {
  target: Place | null = null;
  /** Called when the pilot picks a target, but not when a scan does. */
  onChoose: (place: Place) => void = () => {};
  private highlighted: Place[] = [];
  private highlightUntil = 0;
  private readonly rows = new Map<string, { button: HTMLButtonElement; name: HTMLElement; range: HTMLElement }>();
  private readonly root = el('hud');
  private readonly list = el('contacts');
  private readonly navMarker: Marker;
  private readonly lockMarker: Marker;
  private readonly scanMarkers = new Map<Place, Marker>();
  private readonly hostileMarkers = new Map<Raider, Marker>();
  private readonly looseMarkers = new Map<Crate | Mine, Marker>();
  private readonly lead = el('lead');
  private readonly drift = el('drift');
  private readonly reticle = el('reticle');
  private readonly mode = el('mode');
  private readonly speed = el('speed');
  private readonly help = el('help');
  private readonly settings = el('settings');
  private readonly hurt = el('hurt');

  private world!: World;
  private holdShown = '';
  private gadgetsShown = '';

  constructor(world: World) {
    this.navMarker = new Marker(el('markers'), 'nav');
    this.lockMarker = new Marker(el('markers'), 'locked');
    this.enter(world);
  }

  /** Points the instruments at a solar system, clearing whatever they showed of the last one. */
  enter(world: World): void {
    this.world = world;
    el('system-name').textContent = world.def.name;
    this.target = world.places.find((p) => p.id === world.def.spawn.facing) ?? null;
    this.highlighted = [];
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
    for (const r of world.raiders) this.hostileMarkers.set(r, new Marker(markers, 'hostile'));
    el('torpedoes').replaceChildren(
      ...Array.from({ length: world.stats.torpedo.capacity }, () => document.createElement('i')),
    );
  }

  show(): void {
    this.root.hidden = false;
    this.help.hidden = false;
  }

  /** Clears the view while the ship is between systems. */
  setTravelling(travelling: boolean): void {
    this.root.hidden = travelling;
    if (!travelling) this.toast(this.world.def.name, this.world.def.description);
  }

  toggleHelp(): void {
    this.help.hidden = !this.help.hidden;
    this.settings.hidden = true;
  }

  toggleSettings(): void {
    this.settings.hidden = !this.settings.hidden;
    this.help.hidden = true;
  }

  nextTarget(): void {
    const places = this.byDistance();
    const current = places.findIndex((p) => p === this.target);
    const next = places[(current + 1) % places.length];
    if (next) this.choose(next);
  }

  private choose(place: Place): void {
    this.target = place;
    this.onChoose(place);
  }

  announce(event: WorldEvent): void {
    switch (event.type) {
      case 'charted':
        return this.toast(event.place.name, event.place.description);
      case 'wormhole':
        return this.toast(event.place.name, 'The way through is closed.');
      case 'scan':
        return this.showScan(event);
      case 'cloud':
        if (event.inside && this.world.raiders.some((r) => r.alive && r.mode === 'attack')) this.toast('', 'Hidden in the plasma. Nothing can lock on to you.');
        return;
      case 'debris':
        if (event.inside) this.toast('', 'Debris has choked your engine. Thrusters only until you are clear.');
        return;
      case 'autopilot':
        return this.showAutopilot(event);
      case 'hold-full':
        return this.toast('', 'Your hold is full.');
      case 'salvaged':
        return this.toast('', `${describeSalvage(event.contents)} aboard.`);
      case 'no-mines':
        return this.toast('', 'No mines left. Some raiders carry them.');
      case 'mined-out':
        return this.toast('', 'Nothing left in that one.');
      case 'weapons-locked':
        return this.toast('', 'Weapons are offline during warp. Cut the engine with Z to coast and fire.');
      case 'no-torpedoes':
        return this.toast('', 'No torpedoes left. Stations restock them.');
      case 'under-attack':
        return this.toast(event.raider.name, 'Hostile, and closing on you.');
      case 'lock-broken':
        if (this.world.cloud) return;
        return this.toast('', 'You shook them off. They will need a moment to find you.');
      case 'raider-destroyed':
        return this.toast('', `${event.raider.name} destroyed.`);
      case 'player-destroyed':
        return this.toast('Ship destroyed', 'A new one is being readied.');
      case 'relaunched':
        return this.toast('', 'Relaunched with a fresh ship.');
      case 'hit':
        if (event.onPlayer) this.flashHurt(event.layer);
        return;
      case 'ship': {
        const source = event.gravitySource ? labelOf(event.gravitySource) : 'something large';
        if (event.gravitySource?.debris) {
          if (event.event === 'warp-blocked') this.toast('', 'The warp drive will not run among debris. Thrust clear first.');
          return;
        }
        const plasma = event.gravitySource?.kind === 'cloud';
        if (event.event === 'warp-blocked') this.toast('', plasma ? 'The warp drive will not run in plasma. Fly clear first.' : `Too close to ${source} to warp. Fly clear first.`);
        // The autopilot meant to stop there.
        if (event.event === 'warp-interrupted' && !this.world.autopilot) this.toast('', `${plasma ? 'The plasma stopped your warp drive' : `Pulled out of warp by ${source}`}. Cut the engine first to coast through.`);
      }
    }
  }

  update(frame: Frame, input: Input, toScreen: ToScreen): void {
    const { ship } = this.world;
    const speed = length(ship.velocity);
    this.speed.textContent = Math.round(speed).toLocaleString('en-GB');
    this.mode.textContent = this.describeMode(speed);
    this.updateGauges();
    this.updateHold();
    this.updatePrompt();
    this.updateGadgets();

    document.body.classList.toggle('steering', input.enabled && input.mouseFlight);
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
    this.updateLoose(frame, toScreen);
  }

  private showAutopilot({ status, place }: Extract<WorldEvent, { type: 'autopilot' }>): void {
    const name = labelOf(place);
    if (status === 'engaged') this.toast('', `Autopilot on. Heading for ${name}.`);
    else if (status === 'lost') this.toast('', 'The autopilot cannot see debris. You have the controls.');
    else if (status === 'off') this.toast('', 'Autopilot off. You have the controls.');
    else this.toast('', `Autopilot off. Arrived at ${name}${place.kind === 'wormhole' ? '; fly in to go through' : ''}.`);
  }

  private updateHold(): void {
    const { hold, stats } = this.world;
    const count = el('hold-count');
    count.textContent = `Hold ${holdUsed(hold)} of ${stats.holdSize}`;
    count.classList.toggle('full', holdSpace(hold, stats) < 1);
    const wanted = GOOD_IDS.filter((id) => hold[id]).map((id) => `${GOODS[id].name}\t${hold[id]}`);
    if (wanted.join() === this.holdShown) return;
    this.holdShown = wanted.join();
    el('hold').replaceChildren(...wanted.map((line) => {
      const item = document.createElement('li');
      item.append(...line.split('\t').map((text) => Object.assign(document.createElement('span'), { textContent: text })));
      return item;
    }));
  }

  /** The one thing the pilot could do right here, if there is one. */
  private updatePrompt(): void {
    const { mining, tractor, hold, stats, relaunchIn } = this.world;
    const prompt = el('prompt');
    prompt.hidden = !(mining.target || tractor.target) || relaunchIn > 0;
    if (tractor.target) {
      const what = describeSalvage(tractor.target.contents);
      prompt.textContent = tractor.active ? `Pulling in ${what}` : `Hold N to pull in ${what}`;
      return;
    }
    if (!mining.target) return;
    const what = describeYields(mining.target.yields);
    if (holdSpace(hold, stats) < 1) prompt.textContent = 'Your hold is full';
    else prompt.textContent = mining.active ? `Mining ${what}` : `Hold N to mine ${what}`;
  }

  private describeMode(speed: number): string {
    const { ship, stats, relaunchIn, gravitySource, autopilot, cloud, debris } = this.world;
    if (relaunchIn > 0) return 'Relaunching';
    if (autopilot) {
      if (ship.drive === 'charging') return `Autopilot, warp ${Math.round(ship.warpCharge * 100)}%`;
      if (ship.drive === 'warp') return 'Autopilot, in warp';
      return gravitySource && gravitySource !== autopilot ? 'Autopilot, leaving gravity' : 'Autopilot on';
    }
    if (debris) return ship.thrusterLockout ? 'Thrusters recharging' : 'Debris: thrusters only';
    if (cloud) return 'Hidden in plasma, no warp';
    if (ship.drive === 'charging') return `Warp charging ${Math.round(ship.warpCharge * 100)}%`;
    if (ship.drive === 'warp') {
      const ahead = gravityAhead(this.world, GRAVITY_WARNING);
      if (!ahead) return 'Warp, weapons offline';
      if (ahead.debris) return 'Debris ahead';
      return ahead.kind === 'cloud' ? 'Plasma ahead, Z to coast' : 'Gravity ahead, Z to coast';
    }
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

  private showScan({ nearby, revealed, faintNear }: Extract<WorldEvent, { type: 'scan' }>): void {
    this.highlighted = nearby;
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
      this.toast('', nearby.length > 0 ? 'Scan complete. Nearby places are marked in blue.' : 'Scan complete. Nothing in range.');
    }
  }

  private byDistance(): Place[] {
    const from = this.world.ship.position;
    return knownPlaces(this.world).sort((a, b) => length(sub(a.position, from)) - length(sub(b.position, from)));
  }

  private updateContacts(frame: Frame): void {
    const places = knownPlaces(this.world);
    const charted = places.filter((p) => p.charted).length;
    el('chart-count').textContent = `${charted} of ${this.world.places.length} places charted`;
    for (const p of places) {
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
      row.name.textContent = labelOf(p);
      row.range.textContent = formatDistance(length(frame.offsetTo(p.position)) - p.radius);
      row.button.classList.toggle('charted', p.charted);
      row.button.setAttribute('aria-pressed', String(p === this.target));
    }
  }

  private updatePlaces(frame: Frame, toScreen: ToScreen): void {
    const highlighting = this.world.time < this.highlightUntil;
    const describe = (p: Place): [ReturnType<ToScreen>, string] => {
      const offset = frame.offsetTo(p.position);
      return [toScreen(offset), `${labelOf(p)}  ${formatDistance(length(offset) - p.radius)}`];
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
      if (length(offset) > (isCrate ? TRACTOR_RANGE * 2 : 1200) || !at.visible) marker.hide();
      else marker.show(at, isCrate ? describeSalvage(thing.contents) : 'Mine');
    }
  }

  private updateGadgets(): void {
    const { arms } = this.world;
    const shown = [{ key: '1', name: 'Mines', state: String(arms.mines), spent: arms.mines === 0 }];
    const summary = JSON.stringify(shown);
    if (summary === this.gadgetsShown) return;
    this.gadgetsShown = summary;
    el('gadgets').replaceChildren(...shown.map(({ key, name, state, spent }) => {
      const item = document.createElement('li');
      item.classList.toggle('spent', spent);
      item.append(
        Object.assign(document.createElement('kbd'), { textContent: key }), ` ${name}`,
        Object.assign(document.createElement('b'), { textContent: state }),
      );
      return item;
    }));
  }

  private updateHostiles(frame: Frame, toScreen: ToScreen): void {
    const { lock, ship, stats } = this.world;
    for (const [raider, marker] of this.hostileMarkers) {
      const offset = frame.offsetOf(raider);
      if (raider.alive && raider !== lock && length(offset) < HOSTILE_RANGE) marker.show(toScreen(offset), raider.lostFor > 0 ? 'Lost you' : '');
      else marker.hide();
    }
    this.lead.hidden = true;
    if (!lock) {
      this.lockMarker.hide();
      return;
    }
    const offset = frame.offsetOf(lock);
    const range = length(offset);
    this.lockMarker.show(toScreen(offset), `${lock.name}  ${formatDistance(range)}${lock.lostFor > 0 ? '  Lost you' : ''}`, {
      shield: lock.defences.shield / RAIDER.shield,
      hull: lock.defences.hull / RAIDER.hull,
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
