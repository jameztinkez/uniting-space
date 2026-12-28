import { type Vec3, distance } from '../sim/math';
import { SINGLE_USE } from '../sim/parts';
import type { ShipEvent } from '../sim/ship';
import { breathNow, calmOf } from '../sim/stories';
import type { World, WorldEvent } from '../sim/world';
import { readSaved, save, savedNumber } from '../storage';
import { EFFECTS, type EffectName, type Kit, createNoiseBuffer } from './effects';
import { type LoopLevels, Loops } from './loops';
import { SILENT, loopLevels, placeSound } from './mix';
import { type Heat, Music } from './music';
import type { Theme } from '../sim/themes';

const STORAGE_KEY = 'uniting-space-sound';
const HULL_ALARM_BELOW = 0.35;
const HULL_ALARM_EVERY = 1.6;
/** The alarm stops once the fight has clearly moved on. */
const HULL_ALARM_FOR = 10;
const SAME_MOMENT = 0.03;
/** Metres at which each sound falls to half strength. Most fights happen between 300 and 900 m. */
const HEARD_FROM = { raiderLaser: 900, targetHit: 1300, explosion: 1800 };
/** These push the engine and warp hum into the background for a moment, so they stand out. */
const FOREGROUND: ReadonlySet<EffectName> = new Set<EffectName>([
  'laser', 'torpedo', 'explosion', 'shieldHit', 'hullHit', 'shieldDown', 'hullAlarm', 'hostile',
]);
/** How far ahead a phone prepares sound, in seconds. */
const PHONE_AHEAD = 0.06;
const DUCKED = 0.45;
const DUCK_FOR = 0.25;

const BREATH_BELLS = { in: 'breathIn', hold: 'breathHold', rest: 'breathHold', out: 'breathOut', over: 'breathOver' } as const satisfies Record<string, EffectName>;
/** Seconds that the big bell has to itself. */
const BELL_ALONE = 2;

const SHIP_SOUNDS: Partial<Record<ShipEvent, EffectName>> = {
  'warp-engaged': 'warpEngaged',
  'warp-exit': 'warpExit',
  'warp-interrupted': 'warpExit',
  'warp-blocked': 'refused',
  'engine-cut': 'engineCut',
  'engine-restored': 'engineRestored',
};

export interface SoundSettings {
  volume: number;
  muted: boolean;
  /** Off for people who would sooner listen to their own. */
  music: boolean;
  musicVolume: number;
}

/** Seconds after the last shot before the music calms down. */
const CALM_AFTER = 7;
/** Metres within which an enemy on the attack counts as a fight. */
const FIGHT_WITHIN = 3500;

/** Turns what happens in the game into sound. Silent until `start` runs from a click, as browsers require. */
export class Sound {
  settings: SoundSettings = loadSettings();
  private kit: Kit | null = null;
  private master: GainNode | null = null;
  private deep: BiquadFilterNode | null = null;
  private loops: Loops | null = null;
  /** Everything continuous passes through here, so it can dip under combat. */
  private background: GainNode | null = null;
  private nextAlarm = 0;
  private nextTune = 0;
  private bellUntil = 0;
  private music: Music | null = null;
  private fightUntil = 0;
  private readonly lastPlayed = new Map<EffectName, number>();

  /** `phone` prepares sound a little further ahead. A busy phone would otherwise fall behind, and it would crackle. */
  start(phone = false): void {
    if (this.kit) return;
    const ctx = new AudioContext({ latencyHint: phone ? PHONE_AHEAD : 'interactive' });
    this.deep = ctx.createBiquadFilter();
    this.deep.type = 'lowpass';
    this.deep.frequency.value = 20_000;
    this.deep.connect(ctx.destination);
    const { input, dry, master } = buildOutput(ctx, this.deep);
    this.master = master;
    this.kit = { ctx, out: input, noise: createNoiseBuffer(ctx) };
    this.background = ctx.createGain();
    this.background.connect(input);
    this.loops = new Loops({ ...this.kit, out: this.background });
    this.music = new Music(ctx, dry, this.kit.noise);
    this.applySettings();
    // Frames stop while the page is hidden, so the engine would drone on without this.
    document.addEventListener('visibilitychange', () => {
      void (document.hidden ? ctx.suspend() : ctx.resume());
    });
  }

  change(settings: Partial<SoundSettings>): void {
    this.settings = { ...this.settings, ...settings };
    save(STORAGE_KEY, this.settings);
    this.applySettings();
  }

  /** The music of the place the pilot is in, which speeds up when somebody attacks. */
  score(world: World): void {
    if (!this.music || !this.kit) return;
    this.music.play({ kind: 'space', words: world.def.id, theme: world.def.theme });
    const { currentTime } = this.kit.ctx;
    const attacked = world.relaunchIn <= 0 && !world.docked &&
      world.raiders.some((r) => r.alive && !r.leaving && !r.image && r.mode === 'attack' && r.role !== 'companion' && distance(r.position, world.ship.position) < FIGHT_WITHIN);
    if (attacked) this.fightUntil = currentTime + CALM_AFTER;
    this.music.setFight(currentTime < this.fightUntil);
    this.music.setHush(breathNow(world) !== null || currentTime < this.bellUntil);
  }

  /** The music of a race, in the style of the planet it is on. */
  scoreRace(race: { id: string; chase?: unknown }, theme: Theme | undefined): void {
    this.music?.setFight(false);
    this.music?.setHush(false);
    this.fightUntil = 0;
    this.music?.play({ kind: race.chase ? 'chase' : 'race', words: race.id, theme });
  }

  /** How far a race has got, from the grid to the last lap. */
  heat(to: Heat): void {
    this.music?.setHeat(to);
  }

  /** Entering or leaving the tunnel between two systems. */
  travel(stage: 'enter' | 'exit'): void {
    this.play(stage === 'enter' ? 'wormholeEnter' : 'wormholeExit');
    if (stage === 'enter') this.loops?.set(SILENT);
  }

  /** Quiets the ship while the game is held on another screen. The next update brings it back. */
  hush(): void {
    this.loops?.set(SILENT);
  }

  /** Sets the continuous sounds by hand, for something other than the ship. The rest stay silent. */
  hum(levels: Partial<LoopLevels>): void {
    this.loops?.set({ ...SILENT, ...levels });
  }

  /** Plays a sound for something that happened on a screen rather than in flight. */
  cue(name: EffectName): void {
    this.play(name);
  }

  update(world: World): void {
    if (!this.kit || !this.loops) return;
    this.loops.set(loopLevels(world));
    this.score(world);
    // Under water, everything sounds a long way off.
    this.deep?.frequency.setTargetAtTime(world.cloud?.water ? 950 : 20_000, this.kit!.ctx.currentTime, 0.12);
    // Somebody near the lotus plays the flute. They leave long gaps, and play a little more for whoever keeps still.
    if (world.def.star.look === 'lotus' && !world.ground) {
      const now = this.kit.ctx.currentTime;
      if (this.nextTune === 0) this.nextTune = now + 3;
      if (now > this.nextTune) {
        this.play('flute');
        this.nextTune = now + (calmOf(world) > 0 ? 8 : 16 + Math.random() * 16);
      }
    }
    const { defences, stats } = world;
    const inTrouble =
      world.relaunchIn <= 0 && defences.hull < stats.hull * HULL_ALARM_BELOW && defences.sinceHit < HULL_ALARM_FOR;
    if (inTrouble && this.kit.ctx.currentTime > this.nextAlarm) {
      this.play('hullAlarm');
      this.nextAlarm = this.kit.ctx.currentTime + HULL_ALARM_EVERY;
    }
  }

  react(event: WorldEvent, world: World): void {
    switch (event.type) {
      case 'shot':
        if (event.from !== 'player') return this.playAt('raiderLaser', world, event.position, HEARD_FROM.raiderLaser);
        return this.play(event.weapon);
      case 'hit':
        if (!event.onPlayer) return this.playAt('targetHit', world, event.position, HEARD_FROM.targetHit);
        if (this.kit) this.fightUntil = this.kit.ctx.currentTime + CALM_AFTER;
        this.play(event.layer === 'shield' ? 'shieldHit' : 'hullHit');
        if (event.layer === 'shield' && world.defences.shield === 0) this.play('shieldDown');
        return;
      case 'fizzled':
        return this.playAt('targetHit', world, event.position, HEARD_FROM.targetHit);
      case 'explosion':
        return this.playAt('explosion', world, event.position, HEARD_FROM.explosion);
      case 'duel':
        return event.phase === 'down' ? undefined : this.play(event.phase === 'won' ? 'discovery' : event.phase === 'lost' ? 'shieldDown' : event.phase === 'begun' || event.phase === 'challenged' ? 'hostile' : event.phase === 'retreated' ? 'wormholeExit' : 'collected');
      case 'scorched':
        return this.play('hullHit');
      case 'ping':
        return this.play('ping');
      case 'secret':
        return this.play('discovery');
      case 'duel-refused':
        return this.play('refused');
      case 'jammed':
        return this.play(event.on ? 'emp' : 'gearReady', event.on ? 0.4 : 0);
      case 'bandits':
      case 'under-attack':
        return this.play('hostile');
      case 'scan':
        this.play('scan');
        if (event.revealed.length > 0) this.play('discovery', 0.5);
        return;
      case 'charted':
        return this.play('charted', 0.15);
      case 'sight':
        return this.play(event.seen === event.total && event.credits > 0 ? 'discovery' : 'charted', 0.15);
      case 'weapons-locked':
      case 'no-torpedoes':
        return this.play('refused');
      case 'ring':
        return this.play(event.phase === 'firing' ? 'hostile' : 'collected');
      case 'image':
        return this.play('discovery');
      case 'cloud':
        return event.place.water ? this.play('splash') : undefined;
      case 'whale-song':
        return this.playAt('whale', world, event.position, 2600);
      case 'shatter':
        return this.playAt('shieldDown', world, event.position, HEARD_FROM.explosion);
      case 'slip':
        return this.play(event.phase === 'soon' ? 'ping' : 'wormholeEnter');
      case 'tap':
        return this.play(event.growing ? 'wormholeExit' : 'wormholeEnter');
      case 'train':
        return this.play(event.phase === 'parcel' ? 'discovery' : 'whistle');
      case 'freighter':
        return this.play(event.phase === 'firing' ? 'hostile' : event.phase === 'open' ? 'discovery' : 'collected');
      case 'storm':
        return this.play(event.phase === 'calm' ? 'collected' : 'hostile');
      case 'gate':
        return this.play(event.phase === 'sealed' ? 'refused' : event.phase === 'opening' ? 'wormholeEnter' : 'discovery');
      case 'fortress':
        if (event.phase === 'gone') this.play('discovery', 1.2);
        return this.play(event.phase === 'mast' ? 'collected' : event.phase === 'open' ? 'discovery' : event.phase === 'charging' ? 'emp' : event.phase === 'fired' || event.phase === 'gone' ? 'explosion' : 'hostile');
      case 'derelict':
        return this.play(event.phase === 'awake' ? 'hostile' : event.phase === 'entered' ? 'debris' : 'discovery');
      case 'breath':
        if (event.part === 'over' && this.kit) this.bellUntil = this.kit.ctx.currentTime + BELL_ALONE;
        return this.play(BREATH_BELLS[event.part]);
      case 'story':
        if (this.kit && this.kit.ctx.currentTime < this.bellUntil) return;
        return this.play(event.phase === 'over' ? 'discovery' : 'charted');
      case 'crashed':
        return this.play('debris');
      case 'beast':
        return this.play(event.phase === 'swallowed' || event.phase === 'spat-out' ? 'gulp' : event.beast.species === 'worm' && (event.phase === 'seen' || event.phase === 'strike') ? 'roar' : event.phase === 'caught' ? 'hullHit' : event.phase === 'lost' ? 'collected' : event.phase === 'driven-off' ? 'discovery' : 'screech');
      case 'ruin':
        return this.play(event.phase === 'quiet' ? 'refused' : event.phase === 'opening' ? 'wormholeEnter' : event.phase === 'stone' ? 'collected' : 'discovery');
      case 'comet':
      case 'hole':
        return event.inside ? this.play('hostile') : this.play('collected');
      case 'swallowed':
        return this.play('wormholeEnter');
      case 'sphere':
        return this.play(event.inside ? 'discovery' : 'collected');
      case 'debris':
        return event.inside ? this.play('debris') : undefined;
      case 'docked':
        this.loops?.set(SILENT);
        return this.play('docked');
      case 'dock-refused':
      case 'gear-refused':
        return this.play('refused');
      case 'heartbeat':
        return this.playAt('heartbeat', world, world.places.find((p) => p.id === world.def.star.id)!.position, 120_000);
      case 'lamp':
      case 'turret':
        return this.play(event.on ? 'autopilotOn' : 'autopilotOff');
      case 'gear':
        return this.gear(event);
      case 'salvaged':
        return this.play('salvaged');
      case 'no-mines':
        return this.play('refused');
      case 'mine-dropped':
        return event.from === 'player' ? this.play('mineDropped') : this.playAt('mineDropped', world, event.position, 700);
      case 'collected':
        return this.play('collected');
      case 'hold-full':
        return this.play('refused');
      case 'autopilot':
        return this.play(event.status === 'engaged' ? 'autopilotOn' : 'autopilotOff');
      case 'relaunched':
        return this.play('relaunched');
      case 'ship': {
        // Cutting the engine in warp reports two events, so the warp exit and the power-down play together.
        const name = SHIP_SOUNDS[event.event];
        if (name) this.play(name);
      }
    }
  }

  private gear({ id, phase }: Extract<WorldEvent, { type: 'gear' }>): void {
    if (phase === 'ready') return SINGLE_USE.includes(id) ? undefined : this.play('gearReady');
    if (id === 'cloak') return this.play(phase === 'engaging' ? 'cloakOn' : phase === 'cooling' ? 'cloakOff' : 'autopilotOn');
    if (id === 'aegis' || id === 'aegisOnce') return this.play(phase === 'active' ? 'aegisOn' : 'shieldDown');
    this.play(id === 'emp' ? 'emp' : 'slingshot');
  }

  private play(name: EffectName, delay = 0, out?: AudioNode): void {
    if (!this.kit || this.kit.ctx.state !== 'running' || this.settings.muted) return;
    const now = this.kit.ctx.currentTime;
    // Two of the same sound at the same instant add nothing but volume.
    if (now - (this.lastPlayed.get(name) ?? -1) < SAME_MOMENT) return;
    this.lastPlayed.set(name, now);
    EFFECTS[name]({ ...this.kit, out: out ?? this.kit.out }, now + delay);
    if (FOREGROUND.has(name)) this.duck(now + delay);
  }

  private duck(at: number): void {
    const level = this.background?.gain;
    if (!level) return;
    level.cancelScheduledValues(at);
    level.setTargetAtTime(DUCKED, at, 0.02);
    level.setTargetAtTime(1, at + DUCK_FOR, 0.3);
  }

  /** Plays a sound out in the world: quieter and duller with distance, and from the correct side. */
  private playAt(name: EffectName, world: World, position: Vec3, reach: number): void {
    if (!this.kit) return;
    const { gain, pan, dullness } = placeSound(world, position, reach);
    if (gain < 0.01) return;
    const { ctx, out } = this.kit;
    const [muffle, volume, side] = [ctx.createBiquadFilter(), ctx.createGain(), ctx.createStereoPanner()];
    muffle.type = 'lowpass';
    muffle.frequency.value = 16_000 * (1 - dullness) ** 2 + 500;
    volume.gain.value = gain;
    side.pan.value = pan;
    muffle.connect(volume).connect(side).connect(out);
    this.play(name, 0, muffle);
    // Longer than any effect, after which nothing is left to hear.
    setTimeout(() => side.disconnect(), 4000);
  }

  private applySettings(): void {
    if (!this.kit || !this.master) return;
    const { volume, muted, music, musicVolume } = this.settings;
    this.music?.setVolume(music && !muted && volume > 0 ? musicVolume : 0);
    // An iPhone stops whatever else is playing unless a page says that it doesn’t mind sharing.
    const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
    if (audioSession) audioSession.type = music ? 'auto' : 'ambient';
    // Squared, because loudness is not heard in a straight line.
    this.master.gain.setTargetAtTime(muted ? 0 : volume ** 2, this.kit.ctx.currentTime, 0.03);
  }
}

/** Dry sound plus a touch of echo, then a limiter so a busy fight never distorts. What goes in at `dry` has no echo. */
export const buildOutput = (ctx: BaseAudioContext, destination: AudioNode): { input: GainNode; dry: AudioNode; master: GainNode } => {
  const input = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.knee.value = 10;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.2;
  const echo = ctx.createConvolver();
  echo.buffer = createEcho(ctx);
  const echoLevel = ctx.createGain();
  echoLevel.gain.value = 0.16;
  // The limiter lets the sharpest peaks through, so leave them room.
  const headroom = ctx.createGain();
  headroom.gain.value = 0.82;
  const master = ctx.createGain();
  input.connect(limiter);
  input.connect(echo).connect(echoLevel).connect(limiter);
  limiter.connect(headroom).connect(master).connect(destination);
  return { input, dry: limiter, master };
};

const createEcho = (ctx: BaseAudioContext): AudioBuffer => {
  const seconds = 1.8;
  const buffer = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  }
  return buffer;
};

const DEFAULTS: SoundSettings = { volume: 0.7, muted: false, music: true, musicVolume: 0.7 };

const loadSettings = (): SoundSettings => {
  const saved = readSaved<SoundSettings>(STORAGE_KEY);
  return { volume: savedNumber(saved.volume, 0, 1, DEFAULTS.volume), muted: saved.muted === true, music: saved.music !== false, musicVolume: savedNumber(saved.musicVolume, 0, 1, DEFAULTS.musicVolume) };
};
