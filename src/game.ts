import { Sound } from './audio/sound';
import { createEngine } from './render/engine';
import { Frame } from './render/frame';
import { Painter } from './render/painter';
import type { SystemPainting } from './render/painting';
import { Tunnel } from './render/tunnel';
import { View } from './render/view';
import { distance } from './sim/math';
import type { Controls } from './sim/ship';
import { type Exit, type Universe, exitOf, jump, neighbours } from './sim/travel';
import { type Place, type World, type WorldEvent, stepWorld } from './sim/world';
import { Hud } from './ui/hud';
import { Input } from './ui/input';
import { bindMouseControls } from './ui/mouse-controls';
import { bindSoundControls } from './ui/sound-controls';

/** The simulation always advances in equal steps, so it behaves the same on any screen. */
const STEP = 1 / 60;
const MAX_CATCH_UP = 0.25;
/** The shortest a trip between systems takes. It lasts longer only if the next one is still being painted. */
const TUNNEL_SECONDS = 3.4;

interface Journey {
  exit: Exit;
  elapsed: number;
  /** Set once the next system is ready to show. */
  painting: SystemPainting | null;
}

/** Runs the game: steps the simulation and hands each moment to the screen, instruments and speakers. */
export class Game {
  view: View;
  readonly input: Input;
  readonly sound = new Sound();
  private readonly engine;
  private readonly tunnel: Tunnel;
  private readonly hud: Hud;
  private journey: Journey | null = null;
  private pending = 0;
  /** Place to hand the autopilot at the next step, if the pilot asked. */
  private course: string | null = null;

  static async create(canvas: HTMLCanvasElement, universe: Universe): Promise<Game> {
    const painter = new Painter();
    return new Game(canvas, universe, painter, await painter.prepare(universe.current.def));
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    readonly universe: Universe,
    private readonly painter: Painter,
    painting: SystemPainting,
  ) {
    this.engine = createEngine(canvas);
    this.view = new View(this.engine, canvas, this.world, painting);
    this.tunnel = new Tunnel(this.engine);
    this.hud = new Hud(this.world);
    const toggleMute = bindSoundControls(this.sound);
    this.input = new Input(canvas, (command) => {
      if (command === 'next-target') this.hud.nextTarget();
      else if (command === 'mute') toggleMute();
      else if (command === 'autopilot') this.toggleAutopilot();
      else if (command === 'settings') this.hud.toggleSettings();
      else this.hud.toggleHelp();
    });
    bindMouseControls(this.input);
    // Choosing somewhere else with the autopilot on changes course.
    this.hud.onChoose = (place) => {
      if (this.world.autopilot && this.world.autopilot !== place) this.course = place.id;
    };
    this.prepareNeighbours();
    this.engine.runRenderLoop(() => this.frame(this.engine.getDeltaTime() / 1000));
  }

  get world(): World {
    return this.universe.current;
  }

  start(): void {
    this.input.enabled = true;
    this.sound.start();
    this.hud.show();
  }

  private frame(seconds: number): void {
    if (this.journey) this.travel(this.journey, seconds);
    else this.fly(seconds);
  }

  private fly(seconds: number): void {
    this.pending += Math.min(seconds, MAX_CATCH_UP);
    while (this.pending >= STEP) {
      this.pending -= STEP;
      if (!this.input.enabled) continue;
      for (const event of stepWorld(this.world, this.readControls(), STEP)) this.announce(event);
      if (this.journey) return;
    }
    // Draw between the last two steps so motion stays smooth at any frame rate.
    const frame = new Frame(this.world, this.pending / STEP);
    this.view.render(frame, seconds);
    if (!this.input.enabled) return;
    this.hud.update(frame, this.input, (offset) => this.view.toScreen(offset));
    this.sound.update(this.world);
  }

  private announce(event: WorldEvent): void {
    if (event.type === 'wormhole' && this.enter(event.place)) return;
    this.hud.announce(event);
    this.view.react(event, this.world);
    this.sound.react(event, this.world);
  }

  /** Hands the simulation the pilot's controls, aimed at whatever is under the mouse. */
  private readControls(): Controls {
    const { lock, ship } = this.world;
    const range = lock ? distance(lock.position, ship.position) : 800;
    const { pointer } = this.input;
    const aim = pointer ? this.view.aimPoint(pointer.x, pointer.y, range) : null;
    const { course } = this;
    this.course = null;
    return { ...this.input.take(), autopilot: course, aim };
  }

  private toggleAutopilot(): void {
    // A scan may have moved the target since, but the same key must still turn it off.
    this.course = (this.world.autopilot ?? this.hud.target)?.id ?? null;
  }

  /** Begins the trip through a wormhole. Returns false if it leads nowhere. */
  private enter(wormhole: Place): boolean {
    const exit = exitOf(this.universe, wormhole);
    if (!exit) return false;
    const journey: Journey = { exit, elapsed: 0, painting: null };
    this.journey = journey;
    void this.painter.prepare(exit.system).then((painting) => {
      journey.painting = painting;
    });
    this.tunnel.begin(this.world.def.star.colour, exit.system.star.colour);
    this.hud.setTravelling(true);
    this.sound.travel('enter');
    flash(500);
    return true;
  }

  private travel(journey: Journey, seconds: number): void {
    journey.elapsed += Math.min(seconds, MAX_CATCH_UP);
    const progress = Math.min(1, journey.elapsed / TUNNEL_SECONDS);
    if (progress === 1 && journey.painting) this.arrive(journey.exit, journey.painting);
    else this.tunnel.render(progress, seconds);
  }

  private arrive(exit: Exit, painting: SystemPainting): void {
    // Building the scene takes a moment. The flash covers it.
    const world = jump(this.universe, exit);
    this.view.dispose();
    this.view = new View(this.engine, this.canvas, world, painting);
    this.hud.enter(world);
    this.hud.setTravelling(false);
    this.sound.travel('exit');
    flash(1100);
    // Anything pressed in the tunnel should not take effect now.
    this.input.take();
    this.course = null;
    this.pending = 0;
    this.journey = null;
    this.prepareNeighbours();
  }

  private prepareNeighbours(): void {
    const next = neighbours(this.universe);
    this.painter.keepOnly([this.world.def, ...next]);
    for (const def of next) void this.painter.prepare(def);
  }
}

/** Fades the screen in from white. */
const flash = (duration: number): void => {
  document.getElementById('flash')!.animate([{ opacity: 1 }, { opacity: 0 }], { duration, easing: 'ease-out' });
};
