import { Sound } from './audio/sound';
import type { Progress } from './sim/pilot';
import { Pace, SHARPNESS } from './render/pace';
import { FrameQueue } from './render/queue';
import { createEngine, setSharpness, unnoticed } from './render/engine';
import { type Detail, STARTS_AT } from './render/race/detail';
import { Frame } from './render/frame';
import { Painter } from './render/painter';
import type { SystemPainting } from './render/painting';
import { type Passage, Tunnel } from './render/tunnel';
import { airOf } from './render/looks';
import { View } from './render/view';
import { RaceDay } from './race-day';
import { pack, unpack } from './sim/race/chase';
import type { RaceDef } from './sim/race/events';
import { skinOf, skinWorn } from './sim/race/skins';
import { settle } from './sim/race/race';
import { leadPoint, lockOn } from './sim/combat';
import { type Vec3, angleBetween, distance, normalize, sub } from './sim/math';
import { undock } from './sim/docking';
import { progressOf } from './sim/pilot';
import { type Controls, forwardOf } from './sim/ship';
import type { SystemDef } from './sim/system';
import { type Universe, ascend, descend, exileFrom, exitOf, jump, likelyNext, neighbours, setCourse, surfaceBelow } from './sim/travel';
import { type Trip, leadsOn, nextLeg, startTrip, tripProblem } from './sim/trips';
import { checkRaces } from './sim/stories';
import { type Place, type World, type WorldEvent, stepWorld } from './sim/world';
import { Hud } from './ui/hud';
import { MapScreen, type MapTab } from './ui/map';
import { type Command, Input } from './ui/input';
import { PauseScreen } from './ui/pause';
import { Station } from './ui/station';
import { InventoryScreen } from './ui/inventory';
import { FrameRate, bindGraphics } from './ui/graphics';
import { onBack } from './app';
import { bindFullScreen, fillPhone, keepAwake } from './ui/full-screen';
import { TouchControls } from './ui/touch';
import { type TouchSettings, bindTouchSettings } from './ui/touch-settings';
import { pickAt } from './ui/pick';
import { setUpKeys } from './ui/key-settings';
import { bindMouseControls } from './ui/mouse-controls';
import { bindSoundControls } from './ui/sound-controls';

/** The simulation always advances in equal steps, so it behaves the same on any screen. */
const STEP = 1 / 60;
const MAX_CATCH_UP = 0.25;
/** The shortest a trip between systems takes. It lasts longer only if the next one is still being painted. */
const TUNNEL_SECONDS = 3.4;
/** The longest to wait for shaders. Past this, whatever is ready will do. */
const SHADER_PATIENCE = 12;
const SAVE_EVERY = 10;
/** How often, in seconds, to work out where the pilot may go next, and how many of those systems to have ready. */
const LOOK_AHEAD = 2;
const DOORS_AHEAD = 3;
/** The least time between frames while a station or the title fills the screen. The mouse needs the computer more than the view does. */
const CALM_FRAME = 1 / 31;
/**
 * The least time between frames. Some screens show 120 or more a second, but the game only moves 60 times a second, and
 * drawing the rest would only make heat. These sit between what screens do: 60, 75 and 90 a second pass, and 120 is halved.
 */
const LEAST_FRAME = 1 / 95;
/** The same when saving power, which gives about 30 frames a second on any screen. */
const SAVING_FRAME = 1 / 36;
/** A thumb is less exact than a mouse, so its shots go to the enemy it is locked on to from this far off, in radians. */
const THUMB_AIM = 0.11;
/** Narrower than this, upright, there is no room for the controls. */
const NARROW = 600;

/** What a command key may still do during a race. */
const RACE_COMMANDS: ReadonlySet<Command> = new Set<Command>(['mute', 'music', 'full-screen', 'pause', 'settings']);

interface Journey {
  /** Moves the ship to the other end. */
  arrive: () => World;
  elapsed: number;
  /** Set once the next system is ready to show. */
  painting: SystemPainting | null;
  /** Set while waiting for the browser to get the next system's shaders ready. */
  landing: boolean;
}

/** Runs the game: steps the simulation and hands each moment to the screen, instruments and speakers. */
export class Game {
  view: View;
  readonly input: Input;
  readonly sound = new Sound();
  private readonly engine;
  private readonly pace = new Pace();
  private readonly tunnel: Tunnel;
  private readonly queue: FrameQueue;
  private readonly hud: Hud;
  private readonly station: Station;
  private readonly map: MapScreen;
  private readonly inventory: InventoryScreen;
  private readonly pauseScreen = new PauseScreen(() => this.unpause());
  private readonly touch: TouchControls;
  private readonly touchSettings: TouchSettings;
  private readonly frameRate = new FrameRate();
  /** Set to draw races as simply as we can. */
  private simpleRaces = false;
  /** How sharply the pilot's own ship was drawn before a race, as a step. */
  private sharpnessBefore = 0;
  /** Time since the last frame drawn. */
  private waited = 0;
  private leastFrame = LEAST_FRAME;
  /** Set when the window changed size, which wipes the picture. */
  private wiped = false;
  private saveIn = SAVE_EVERY;
  private lookAhead = LOOK_AHEAD;
  private journey: Journey | null = null;
  private race: RaceDay | null = null;
  /** How many races have started, so that no two are the same. */
  private races = 0;
  private pending = 0;
  private started = false;
  /** Place to hand the autopilot at the next step, if the pilot asked. */
  private course: string | null = null;
  /** Set when a trip starts on a planet, and the ship has to leave it first. */
  private climbing = false;

  /** `keep` is given the pilot's progress every so often, to store. */
  static async create(canvas: HTMLCanvasElement, universe: Universe, keep: (progress: Progress) => void): Promise<Game> {
    const painter = new Painter();
    const game = new Game(canvas, universe, painter, await painter.prepare(universe.current.def), keep);
    const giveUp = performance.now() + SHADER_PATIENCE * 1000;
    while (!game.view.ready && performance.now() < giveUp) await new Promise((done) => setTimeout(done, 50));
    return game;
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    readonly universe: Universe,
    private readonly painter: Painter,
    painting: SystemPainting,
    private readonly keep: (progress: Progress) => void,
  ) {
    this.engine = createEngine(canvas);
    this.queue = new FrameQueue(this.engine);
    window.addEventListener('resize', () => {
      this.wiped = true;
    });
    document.getElementById('pause')!.addEventListener('click', () => this.pause());
    document.getElementById('hide-display')!.addEventListener('click', () => {
      this.hud.toggleDisplay();
      this.input.hold();
    });
    this.view = new View(this.engine, canvas, this.world, painting);
    this.tunnel = new Tunnel(this.engine);
    this.hud = new Hud(this.world);
    const sounds = bindSoundControls(this.sound);
    const toggleFullScreen = bindFullScreen(() => this.hud.explainFullScreen());
    this.input = new Input(canvas, (command) => {
      // The controls of a race are on the pause screen.
      if (this.race && command === 'help') return this.pause();
      if (this.race && !RACE_COMMANDS.has(command)) return;
      if (command === 'next-target') this.hud.nextTarget();
      else if (command === 'story') this.hud.targetStory();
      else if (command === 'mute') sounds.mute();
      else if (command === 'music') sounds.music();
      else if (command === 'autopilot') this.toggleAutopilot();
      else if (command === 'full-screen') toggleFullScreen();
      else if (command === 'pause') this.pause();
      else if (command === 'inventory') this.openInventory();
      else if (command === 'display') this.hud.toggleDisplay();
      else if (command === 'map' || command === 'galaxy' || command === 'journal') this.openMap(command === 'map' ? 'system' : command);
      else {
        if (command === 'settings') this.hud.toggleSettings();
        else this.hud.toggleHelp();
        // Settings need the mouse. Everything else can be read while flying.
        if (this.hud.panelOpen) this.input.release();
        else this.input.hold();
      }
    });
    bindMouseControls(this.input);
    setUpKeys(() => this.pause());
    this.touch = new TouchControls(this.input);
    this.touchSettings = bindTouchSettings(this.input.tilt, this.touch);
    this.hud.asKey = (button, code) => this.touch.asKey(button, code);
    this.input.onTap = (x, y) => this.tap(x, y);
    this.pauseScreen.onMenu = (choice) => {
      if (choice === 'settings') return this.hud.toggleSettings();
      if (choice === 'help') return this.hud.toggleHelp();
      if (choice === 'race-leave' || choice === 'race-again') {
        this.pauseScreen.close();
        return choice === 'race-leave' ? this.leaveRace() : this.startRace(this.race!.def, true);
      }
      this.unpause();
      if (choice === 'story') this.hud.targetStory();
      else this.openInventory();
    };
    // Ctrl can be a key for racing, and with W it closes the page. The browser then asks first.
    window.addEventListener('beforeunload', (e) => {
      if (this.race && this.input.ctrlDown) e.preventDefault();
    });
    // A phone goes from one app to another without asking.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      if (this.input.touch) this.pause();
      // It may close the game while it is away, without saying so.
      if (this.started) this.save();
    });
    bindGraphics(({ savePower, simpleRaces, showFrameRate }) => {
      this.leastFrame = savePower ? SAVING_FRAME : LEAST_FRAME;
      this.pace.limit = savePower ? 30 : 60;
      this.simpleRaces = simpleRaces;
      this.frameRate.show(showFrameRate);
    });
    // Choosing somewhere else with the autopilot on changes course.
    this.hud.onChoose = (place) => {
      if (this.world.autopilot && this.world.autopilot !== place) this.course = place.id;
    };
    this.station = new Station({
      onChange: (kind) => {
        this.sound.cue(kind === 'trade' ? 'traded' : kind === 'fit' ? 'fitted' : kind === 'story' ? 'discovery' : 'collected');
        this.save();
      },
      onLeave: () => this.leaveStation(),
      onTrip: (trip) => {
        this.leaveStation();
        this.beginTrip(trip);
      },
      tripProblem: (trip) => tripProblem(this.universe, trip),
      onRace: (race) => this.startRace(race),
      onLead: (place) => this.hud.choose(place),
    });
    this.inventory = new InventoryScreen({
      onFit: () => {},
      onTrip: (trip) => {
        this.closeInventory();
        this.beginTrip(trip);
      },
      tripProblem: (trip) => tripProblem(this.universe, trip),
    }, () => this.closeInventory());
    this.map = new MapScreen({
      onChoose: (place) => this.hud.choose(place),
      onFly: (place) => {
        this.hud.choose(place);
        this.closeMap();
        // The same request again would switch the autopilot off.
        if (this.world.autopilot !== place) this.course = place.id;
      },
      onTrip: (trip) => {
        this.closeMap();
        this.beginTrip(trip);
      },
      onCourse: (id) => {
        setCourse(this.universe, id);
        this.showCourse();
        this.prepareNeighbours();
        this.save();
      },
      onClose: () => this.closeMap(),
    });
    this.showCourse();
    window.addEventListener('pagehide', () => {
      if (this.started) this.save();
    });
    onBack(() => this.back());
    this.prepareNeighbours();
    this.engine.runRenderLoop(() => this.frame(this.engine.getDeltaTime() / 1000));
  }

  get world(): World {
    return this.universe.current;
  }

  start(): void {
    this.started = true;
    this.input.enabled = true;
    this.input.hold();
    this.sound.start(this.input.touch);
    this.hud.show();
    if (!this.input.touch) return;
    void fillPhone();
    void keepAwake(true);
    void this.input.tilt.listen();
  }

  private frame(seconds: number): void {
    // Everything waits while the pilot reads the map.
    if (this.map.isOpen || this.isUpright()) return;
    if (this.pauseScreen.isOpen || this.inventory.isOpen) {
      if (this.wiped) this.redraw();
      return;
    }
    this.waited += seconds;
    if (this.waited < this.leastFrame) return;
    // Frames queueing for the graphics chip hold up the mouse pointer and every button. While steering, one may wait.
    // Phones often finish a frame late while keeping up perfectly well.
    const { holding, touch } = this.input;
    if (this.queue.length > (touch ? 2 : holding ? 1 : 0)) return;
    if (!this.input.enabled && this.waited < CALM_FRAME) return;
    const passed = this.waited;
    this.waited = 0;
    this.wiped = false;
    this.frameRate.add(passed, this.pace.sharpness);
    this.queue.add(() => {
      if (this.race) this.runRace(this.race, passed);
      else if (this.journey) this.travel(this.journey, passed);
      else this.fly(passed);
    });
  }

  /** Paints the same moment again. */
  private redraw(): void {
    this.wiped = false;
    if (this.race) this.race.redraw();
    else if (this.journey) this.tunnel.render(Math.min(1, this.journey.elapsed / TUNNEL_SECONDS), 0);
    else this.view.render(new Frame(this.world, this.pending / STEP), 0, this.input.look);
  }

  private fly(seconds: number): void {
    this.pending += Math.min(seconds, MAX_CATCH_UP);
    while (this.pending >= STEP) {
      this.pending -= STEP;
      if (!this.input.enabled) continue;
      for (const event of stepWorld(this.world, this.readControls(), STEP)) this.announce(event);
      if (this.world.swing) this.input.centre();
      this.input.lookAround(this.world.autopilot !== null);
      if (this.journey) return;
    }
    this.saveIn -= seconds;
    if (this.input.enabled && this.saveIn <= 0) this.save();
    this.lookAhead -= seconds;
    if (this.lookAhead <= 0) this.prepareNeighbours();
    // Changing the sharpness wipes the picture, so do it just before drawing a new one.
    this.pace.unnoticed = unnoticed(SHARPNESS);
    this.pace.phone = this.input.touch;
    if (this.input.enabled && this.pace.add(seconds, this.queue.takeCost())) setSharpness(this.engine, this.pace.sharpness);
    // Draw between the last two steps so motion stays smooth at any frame rate.
    const frame = new Frame(this.world, this.pending / STEP);
    this.view.onPhone = this.input.touch;
    this.view.render(frame, seconds, this.input.look);
    if (!this.input.enabled) return;
    this.hud.update(frame, this.input, (offset) => this.view.toScreen(offset));
    this.touch.update(this.world, this.hud.heading);
    this.sound.update(this.world);
  }

  private announce(event: WorldEvent): void {
    this.watchTrip(event);
    if (this.departs(event)) return;
    this.hud.announce(event);
    // Nobody wants to come out of these still firing, or to set off a cloak and then shoot it down.
    if (event.type === 'weapons-locked' || event.type === 'player-destroyed' || (event.type === 'ship' && event.event === 'warp-engaged')
      || (event.type === 'gear' && event.phase !== 'ready')) this.touch.ceaseFire();
    this.view.react(event, this.world);
    this.sound.react(event, this.world);
    if (event.type === 'docked') this.enterStation(event.place);
    if (event.type === 'duel' && event.phase === 'retreated') flash(700);
    if (event.type === 'duel' && ['begun', 'won', 'lost', 'retreated', 'fled'].includes(event.phase)) this.save();
  }

  private pause(): void {
    if (!this.input.enabled) return;
    this.input.pause();
    this.sound.hush();
    document.body.classList.remove('steering');
    this.pauseScreen.open();
    void keepAwake(false);
    this.save();
  }

  /** The back button of a phone: closes whatever is on top, or pauses. False if there is nothing left but to leave. */
  private back(): boolean {
    const box = document.querySelector<HTMLDialogElement>('dialog[open]');
    if (box) {
      box.close();
      return true;
    }
    if (!this.started) return false;
    if (this.hud.closePanels()) return true;
    if (this.pauseScreen.isOpen) return false;
    if (this.race?.isOver) this.leaveRace();
    else if (this.input.enabled) this.pause();
    // Stations, maps and the inventory all close with Esc.
    else window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', cancelable: true }));
    return true;
  }

  private unpause(): void {
    this.pauseScreen.close();
    this.resume();
  }

  private openMap(tab: MapTab): void {
    if (this.journey) return;
    this.input.pause();
    // The map covers everything, so the browser need not keep the view underneath up to date.
    this.canvas.style.visibility = 'hidden';
    this.hud.setAside(true);
    this.sound.hush();
    this.map.open(this.universe, this.hud.target, tab);
  }

  private closeMap(): void {
    this.map.close();
    this.canvas.style.visibility = '';
    this.hud.setAside(false);
    this.resume();
  }

  private openInventory(): void {
    if (this.journey || this.world.docked) return;
    this.input.pause();
    this.hud.setAside(true);
    this.sound.hush();
    this.inventory.open(this.world);
  }

  private closeInventory(): void {
    this.inventory.close();
    this.hud.setAside(false);
    this.resume();
  }

  /** Has the autopilot fly to a station, however many wormholes that takes. */
  private beginTrip(trip: Trip): void {
    if (!startTrip(this.universe, trip)) return;
    this.showCourse();
    this.prepareNeighbours();
    this.flyLeg();
  }

  private flyLeg(): void {
    const { universe, world } = this;
    if (!universe.trip) return;
    const leg = nextLeg(universe);
    if (!leg) {
      this.hud.tellTrip(`The autopilot knows no way to ${universe.trip.name} from here.`);
      universe.trip = null;
    } else if (leg === 'up') this.climbing = true;
    else {
      this.hud.choose(leg);
      if (world.autopilot !== leg) this.course = leg.id;
    }
  }

  /** Ends a trip once the pilot has arrived, or has something else in mind. */
  private watchTrip(event: WorldEvent): void {
    const { universe } = this;
    if (!universe.trip) return;
    if (event.type === 'docked' || event.type === 'player-destroyed' || event.type === 'banished') universe.trip = null;
    if (event.type !== 'autopilot') return;
    const leg = nextLeg(universe);
    if (event.status !== 'engaged' || leg === 'up' || event.place.id !== leg?.id) universe.trip = null;
  }

  private showCourse(): void {
    const { bound, systems } = this.universe;
    this.hud.showCourse((bound && systems.get(bound)?.name) || null);
  }

  private enterStation(place: Place, events: WorldEvent[] = []): void {
    this.input.pause();
    this.course = null;
    this.hud.setAside(true);
    this.station.open(this.world, place, events);
    this.save();
  }

  private leaveStation(): void {
    undock(this.world);
    this.station.close();
    this.hud.setAside(false);
    this.sound.cue('undocked');
    this.resume();
    this.save();
  }

  /** Takes the pilot from an outpost to a race. Their own ship stays docked. */
  private startRace(def: RaceDef, brief = false): void {
    if (!this.race) this.sharpnessBefore = this.pace.at;
    this.endRace();
    this.station.close();
    // Only its panels can show during a race.
    this.hud.closePanels();
    this.hud.setAside(false);
    this.input.racing = true;
    this.input.lookAround(false);
    this.sound.hush();
    this.sound.scoreRace(def, this.world.def.theme);
    this.races += 1;
    const detail: Detail = this.simpleRaces ? 'least' : this.input.touch ? 'phone' : 'all';
    this.sharpen(Math.max(this.sharpnessBefore, STARTS_AT[detail]));
    this.race = new RaceDay(this.engine, def, this.input, this.sound, {
      help: () => this.touchSettings.raceHelp,
      onFinish: (race) => {
        const winnings = settle(race, this.world, []);
        this.save();
        return winnings;
      },
      onResults: () => {
        this.input.pause();
        document.body.classList.remove('steering');
      },
      onAgain: () => this.startRace(def, true),
      onLeave: () => this.leaveRace(),
    }, Math.floor(performance.now()) + this.races, brief, skinOf(skinWorn(this.world)), detail, def.chase ? pack(this.world.pilot.stockpile, this.world.pilot.packing) : undefined);
    this.resume();
    this.input.centre();
  }

  /** Starts somewhere new at one of the steps of sharpness. */
  private sharpen(step: number): void {
    this.pace.startAt(step);
    setSharpness(this.engine, this.pace.sharpness);
  }

  private runRace(race: RaceDay, seconds: number): void {
    this.pace.unnoticed = unnoticed(SHARPNESS);
    this.pace.phone = this.input.touch;
    if (this.input.enabled && this.pace.add(seconds, this.queue.takeCost())) setSharpness(this.engine, this.pace.sharpness);
    document.body.classList.toggle('steering', this.input.enabled && this.input.mouseFlight);
    race.frame(seconds);
  }

  /** Clears away a race. What was used in a chase that was given up is gone. */
  private endRace(): void {
    const { race } = this;
    if (!race) return;
    const { chase, player } = race.race;
    if (chase && !race.isSettled) {
      unpack(this.world.pilot.stockpile, chase.brought, player.slots);
      this.save();
    }
    race.dispose();
    this.race = null;
  }

  private leaveRace(): void {
    this.endRace();
    this.input.racing = false;
    this.input.pause();
    document.body.classList.remove('steering');
    this.sound.hush();
    this.sound.score(this.world);
    this.sharpen(this.sharpnessBefore);
    this.pending = 0;
    flash(500);
    if (!this.world.docked) return;
    const events: WorldEvent[] = [];
    checkRaces(this.world, events);
    this.enterStation(this.world.docked, events);
  }

  /** Hands the controls back after another screen. Anything pressed there should not take effect now. */
  private resume(): void {
    this.input.enabled = true;
    this.input.forget();
    this.input.tilt.level();
    this.input.hold();
    if (this.input.touch) void keepAwake(true);
  }

  private save(): void {
    this.saveIn = SAVE_EVERY;
    this.universe.progress = progressOf(this.universe.worlds.values(), this.world, this.universe.progress, this.universe.bound);
    this.keep(this.universe.progress);
  }

  /** Hands the simulation the pilot's controls, aimed at whatever is under the mouse. */
  private readControls(): Controls {
    const { lock, ship } = this.world;
    const range = lock ? distance(lock.position, ship.position) : 800;
    const { pointer } = this.input;
    const aim = this.steadied(pointer ? this.view.aimPoint(pointer.x, pointer.y, range) : null);
    const { course } = this;
    this.course = null;
    const place = course ? this.world.places.find((p) => p.id === course) : undefined;
    const controls: Controls = { ...this.input.take(), autopilot: course, aim, flyInto: place !== undefined && leadsOn(this.universe, place) };
    if (!this.climbing) return controls;
    // Warp is the quickest way up. Until it is ready, the pilot flies.
    if (ship.drive !== 'normal' || this.world.jammed > 0) return controls;
    this.climbing = false;
    return { ...controls, toggleWarp: true };
  }

  /** Helps a thumb to hit what it is locked on to. */
  private steadied(aim: Vec3 | null): Vec3 | null {
    const { lock, ship, stats } = this.world;
    if (!this.input.touch || !lock) return aim;
    const lead = leadPoint(sub(lock.position, ship.position), sub(lock.velocity, ship.velocity), stats.laser.speed);
    return angleBetween(normalize(aim ?? forwardOf(ship)), normalize(lead)) < THUMB_AIM ? lead : aim;
  }

  /** Picks whatever the pilot tapped. A second tap on a place flies there. */
  private tap(x: number, y: number): void {
    const { world, hud } = this;
    if (this.race || this.journey || world.relaunchIn > 0) return;
    const found = pickAt(world, this.view.aimPoint(x, y, 1000));
    if (!found) return;
    if ('enemy' in found) lockOn(world, found.enemy);
    else if (found.place !== hud.target) hud.choose(found.place);
    else if (world.autopilot !== found.place) this.input.keyDown('KeyP');
  }

  /** True while a phone is held upright, which is too narrow to fly with. Everything waits until it is turned. */
  private isUpright(): boolean {
    const upright = this.input.touch && this.input.enabled && window.innerWidth < NARROW && window.innerHeight > window.innerWidth;
    if (document.body.classList.toggle('upright', upright)) this.sound.hush();
    return upright;
  }

  private toggleAutopilot(): void {
    if (!this.world.autopilot) this.universe.trip = null;
    // A scan may have moved the target since, but the same key must still turn it off.
    this.course = (this.world.autopilot ?? this.hud.target)?.id ?? null;
  }

  /** Begins a trip somewhere else, if that is what the event means. */
  private departs(event: WorldEvent): boolean {
    const { universe, world } = this;
    const here = world.def.star.colour;
    if (event.type === 'wormhole') {
      const exit = exitOf(universe, event.place);
      if (!exit) return false;
      this.depart('wormhole', exit.system, here, exit.system.star.colour, () => jump(universe, exit));
      return true;
    }
    // Hiding on a planet is no way round it.
    if (event.type === 'banished' || (event.type === 'atmosphere' && world.duel?.stage === 'lost')) {
      const exit = exileFrom(universe);
      this.depart('wormhole', exit.system, here, exit.system.star.colour, () => jump(universe, exit));
      return true;
    }
    if (event.type === 'atmosphere') {
      const surface = surfaceBelow(universe, event.place);
      if (!surface) return false;
      this.depart('down', surface, here, airOf(surface.ground!), () => descend(universe, surface));
      return true;
    }
    if (event.type === 'skyward') {
      this.depart('up', neighbours(universe)[0]!, here, airOf(world.def.ground!), () => ascend(universe));
      return true;
    }
    return false;
  }

  private depart(passage: Passage, to: SystemDef, from: string, towards: string, arrive: () => World): void {
    const journey: Journey = { arrive, elapsed: 0, painting: null, landing: false };
    this.journey = journey;
    void this.painter.prepare(to).then((painting) => {
      journey.painting = painting;
    });
    this.tunnel.begin(passage, from, towards, this.world.pilot.loadout);
    this.hud.setTravelling(true);
    this.sound.travel('enter');
    flash(500);
  }

  private travel(journey: Journey, seconds: number): void {
    journey.elapsed += Math.min(seconds, MAX_CATCH_UP);
    const progress = Math.min(1, journey.elapsed / TUNNEL_SECONDS);
    if (progress === 1 && journey.painting && !journey.landing) {
      // Building the scene takes a moment too. The bright end of the tunnel covers it.
      const world = journey.arrive();
      this.view.dispose();
      this.view = new View(this.engine, this.canvas, world, journey.painting);
      this.view.onPhone = this.input.touch;
      journey.landing = true;
      journey.elapsed = TUNNEL_SECONDS;
    }
    if (journey.landing && (this.view.ready || journey.elapsed > TUNNEL_SECONDS + SHADER_PATIENCE)) this.arrive();
    else this.tunnel.render(progress, seconds);
  }

  private arrive(): void {
    this.pace.forgive();
    this.hud.enter(this.world);
    this.showCourse();
    this.hud.setTravelling(false);
    this.sound.travel('exit');
    flash(1100);
    // Anything pressed in the tunnel should not take effect now.
    this.input.forget();
    this.course = null;
    this.pending = 0;
    this.journey = null;
    this.prepareNeighbours();
    this.save();
    this.flyLeg();
  }

  /** Paints the systems the pilot is likeliest to visit next, so that a wormhole is as short as it can be. */
  private prepareNeighbours(): void {
    this.lookAhead = LOOK_AHEAD;
    this.painter.expect(likelyNext(this.universe, (this.world.autopilot ?? this.hud.target)?.id ?? null, DOORS_AHEAD));
  }
}

/** Fades the screen in from white. */
const flash = (duration: number): void => {
  document.getElementById('flash')!.animate([{ opacity: 1 }, { opacity: 0 }], { duration, easing: 'ease-out' });
};
