import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Sound } from './audio/sound';
import type { Detail } from './render/race/detail';
import { RaceView } from './render/race/race-view';
import { clamp } from './sim/math';
import { ABOUT, type Slots, gapBetween, missileIn } from './sim/race/equipment';
import type { RaceDef } from './sim/race/events';
import { type Help, helped } from './sim/race/help';
import type { Skin } from './sim/race/skins';
import { COUNTDOWN, HANDS_OFF, type Race, type RaceEvent, type Winnings, createRace, placeOf, resultsOf, stepRace } from './sim/race/race';
import { MISS, RACER, type Steering, speedOf } from './sim/race/racer';
import type { Input } from './ui/input';
import { keyFor } from './ui/keys';
import { RaceScreen, lapTime } from './ui/race-screen';

const STEP = 1 / 60;
const MAX_CATCH_UP = 0.25;
/** The longest to wait for the track to be ready to draw, in seconds. */
const PATIENCE = 12;
/** Seconds between crossing the line and seeing the results. */
const SAVOUR = 2.6;

export interface RaceDayEvents {
  /** How much help with steering the pilot wants now. */
  help(): Help;
  /** The pilot crossed the line for the last time. Pays them, and says what they won. */
  onFinish(race: Race): Winnings;
  onResults(): void;
  onAgain(): void;
  onLeave(): void;
}

/** Runs one race from the grid to the results, in its own place and with its own rules of flight. */
export class RaceDay {
  readonly race: Race;
  private readonly view: RaceView;
  private readonly screen: RaceScreen;
  private pending = 0;
  private waited = 0;
  /** True once the pilot has been told what to do in the air. */
  private jumped = false;
  /** And how to use what they pick up. */
  private collected = false;
  /** And what a beam does. */
  private gripped = false;
  private beepIn = 0;
  /** How many of the lines in a chase have been said. */
  private said = 0;
  private covered = true;
  /** Seconds since the pilot finished, and what they won. */
  private over: { since: number; winnings: Winnings; shown: boolean } | null = null;

  /** `brief` leaves out the look round the track, for somebody who has just seen it. */
  constructor(engine: Engine, readonly def: RaceDef, private readonly input: Input, private readonly sound: Sound, private readonly events: RaceDayEvents, seed: number, brief: boolean, skin: Skin, detail: Detail, brought?: Slots) {
    this.race = createRace(def, seed, undefined, brought);
    [this.race.player.colour, this.race.player.trim] = [skin.colours[0], skin.trim];
    if (brief) this.race.clock = -COUNTDOWN - 0.7;
    this.view = new RaceView(engine, this.race, skin, detail);
    this.screen = new RaceScreen(this.race);
  }

  /** True once the pilot has been paid. */
  get isSettled(): boolean {
    return this.over !== null;
  }

  /** True once the results are up. */
  get isOver(): boolean {
    return this.over?.shown === true;
  }

  dispose(): void {
    this.screen.close();
    this.view.dispose();
  }

  /** Paints the same moment again. */
  redraw(): void {
    this.view.render(this.pending / STEP, 0);
  }

  frame(seconds: number): void {
    if (this.covered) {
      this.waited += seconds;
      this.view.render(1, 0);
      if (!this.view.ready && this.waited < PATIENCE) return;
      this.covered = false;
      this.screen.uncover();
      this.input.forget();
      return;
    }
    this.pending += Math.min(seconds, MAX_CATCH_UP);
    while (this.pending >= STEP) {
      this.pending -= STEP;
      const steering = this.steering();
      // Whoever cannot wait may skip the look round.
      if (steering.boost && this.race.clock < -COUNTDOWN - 0.5) this.race.clock = -COUNTDOWN - 0.5;
      this.view.remember();
      for (const event of stepRace(this.race, steering, STEP)) this.announce(event);
    }
    this.view.render(this.pending / STEP, seconds);
    this.screen.update(this.input, seconds);
    this.hum();
    if (this.def.crates) this.warn(seconds);
    this.chat();
    if (!this.over || this.over.shown) return;
    this.over.since += seconds;
    if (this.over.since < SAVOUR) return;
    this.over.shown = true;
    this.events.onResults();
    this.screen.showResults(resultsOf(this.race), this.over.winnings, () => this.events.onAgain(), () => this.events.onLeave());
  }

  /** Every way of flying a ship left or right also steers a racer. */
  private steering(): Steering {
    if (!this.input.enabled) return HANDS_OFF;
    const c = this.input.take();
    const steering = { turn: clamp(c.yaw + c.strafeX, -1, 1), boost: c.thruster || c.fireLaser, brake: c.brake || c.throttleChange < 0 || c.fireTorpedo, use: this.input.takeSlot() };
    return this.input.touch ? helped(steering, this.race.player.racer, this.race.track, this.events.help()) : steering;
  }

  private announce(event: RaceEvent): void {
    const { race, screen, sound } = this;
    this.view.react(event);
    if (event.type === 'light') {
      screen.say(String(event.left), 'light');
      return sound.cue('raceLight');
    }
    if (event.type === 'go') {
      screen.say('Go!', 'go');
      sound.cue('raceGo');
      return sound.cue('cheer');
    }
    if (event.type === 'blast') {
      const near = Math.abs(gapBetween(race.track, race.player.racer.travelled, event.at));
      if (near < (event.big ? 700 : 260)) sound.cue('explosion');
      return;
    }
    if (event.type === 'hit' && event.by === race.player && event.entrant !== race.player) {
      sound.cue('targetHit');
      if (event.with !== 'emp') screen.tell(`You got ${event.entrant.name}`, true);
      return;
    }
    if (event.type === 'out') {
      sound.cue('explosion');
      return screen.tell(`${event.entrant.name} has given up`, true);
    }
    if (event.type === 'gripped') {
      sound.cue(event.entrant === race.player ? 'collected' : 'hullAlarm');
      if (this.gripped) return;
      this.gripped = true;
      return screen.say(event.entrant === race.player ? 'You have hold of them. Stay close!' : 'They have hold of you. Get away!', 'tip');
    }
    if (!event.entrant.isPlayer) return;
    if (event.type === 'pad' || event.type === 'launch') sound.cue('slingshot');
    else if (event.type === 'wall') sound.cue(event.hard > 18 ? 'hullHit' : 'shieldHit');
    else if (this.useEquipment(event)) return;
    else if (event.type === 'bump') sound.cue('shieldHit');
    else if (event.type === 'landed') sound.cue('mineDropped');
    else if (event.type === 'empty') sound.cue('refused');
    else if (event.type === 'jumped' && !this.jumped) {
      this.jumped = true;
      screen.say('Point at the track, then boost', 'tip');
    } else if (event.type === 'lost') {
      sound.cue(event.into === 'gap' ? 'refused' : 'hullHit');
      screen.say(`${{ gap: 'You missed the track!', rock: 'The cliff won!', building: 'That was a building!' }[event.into]} ${MISS.costs} seconds lost`, 'tip');
    } else if (event.type === 'returned') sound.cue('shieldHit');
    else if (event.type === 'lap' && event.lap < race.def.laps) {
      sound.cue('collected');
      sound.cue('cheer');
      screen.say(event.lap === race.def.laps - 1 ? 'Last lap!' : lapTime(event.time));
    } else if (event.type === 'finished') {
      const { chase } = race;
      if (chase?.over !== 'lost') sound.cue('cheer');
      sound.cue(chase ? (chase.over === 'won' ? 'discovery' : 'hullAlarm') : placeOf(race, race.player) <= race.def.prizes.length ? 'discovery' : 'charted');
      screen.say(chase ? race.def.chase![chase.over ?? 'won'] : 'Finished');
      this.over = { since: 0, winnings: this.events.onFinish(race), shown: false };
    }
  }

  /** Everything about the pilot's own equipment. False if the event is about something else. */
  private useEquipment(event: RaceEvent): boolean {
    const { screen, sound, race } = this;
    if (event.type === 'collected') {
      sound.cue('collected');
      if (this.collected) return true;
      this.collected = true;
      screen.tell(this.input.touch ? `${ABOUT[event.kind].name}! Tap it to use it` : `${ABOUT[event.kind].name}! Press ${keyFor(`Digit${event.slot + 1}`, 'racing') ?? event.slot + 1} to use it`, true);
    } else if (event.type === 'full') screen.tell(`No room for the ${event.kind === 'emp' ? 'EMP' : ABOUT[event.kind].name.toLowerCase()}`, false);
    else if (event.type === 'nothing') sound.cue('refused');
    else if (event.type === 'used') sound.cue(({ shield: 'aegisOn', mine: 'mineDropped', rockets: 'torpedo', missile: 'torpedo', nuke: 'hullAlarm', cloak: 'cloakOn', emp: 'emp' } as const)[event.kind]);
    else if (event.type === 'blocked') {
      sound.cue('shieldDown');
      screen.tell(`Your shield stopped ${event.by.name}`, true);
    } else if (event.type === 'hit') {
      sound.cue(event.with === 'emp' ? 'emp' : 'hullHit');
      const what = ABOUT[event.with].name;
      screen.tell(event.by === race.player ? `That was your own ${what.toLowerCase()}!` : `${event.by.name} got you: ${what}`, false);
    } else return false;
    return true;
  }

  /** Whoever is chased, or saved, has things to say. */
  private chat(): void {
    const { chase, laps } = this.def;
    const next = chase?.says[this.said];
    if (!next || this.race.chase!.over || this.race.chase!.quarry.racer.travelled < next[0] * laps * this.race.track.length) return;
    this.said += 1;
    this.screen.speak(`${chase.who}: “${next[1]}”`);
  }

  /** Beeps faster and faster as a missile gets closer. */
  private warn(seconds: number): void {
    const coming = this.race.player.time === null ? missileIn(this.race, this.race.player) : null;
    this.beepIn -= seconds;
    if (coming === null || coming > 4 || this.beepIn > 0) return;
    this.beepIn = clamp(coming * 0.22, 0.09, 0.6);
    this.sound.cue('ping');
  }

  /** The racer's own whine and wind, which rise with its speed. */
  private hum(): void {
    const { racer } = this.race.player;
    const speed = speedOf(racer) / RACER.top;
    const pushing = racer.boosting || racer.pushed > 0;
    const waiting = this.race.clock < 0;
    // The music gets going with the race. The last lap, or the end of a chase, turns it up.
    const { laps } = this.def;
    const done = clamp(racer.travelled / (laps * this.race.track.length), 0, 1);
    this.sound.heat(waiting ? 0 : this.over || done < 0.3 / laps ? 1 : done >= (laps > 1 ? 1 - 1 / laps : 0.68) ? 3 : 2);
    this.sound.hum({ engine: waiting ? 0.35 : 0.5 + speed * 0.5, charge: waiting ? 0.12 : clamp(0.16 + speed * 0.46 + (pushing ? 0.12 : 0), 0, 0.9), coast: clamp(speed * 0.62, 0, 0.85), thruster: pushing ? 0.8 : Math.max(racer.scrape * 0.5, racer.braking ? Math.min(0.6, Math.abs(racer.slide)) : 0) });
  }
}
