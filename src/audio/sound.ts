import type { Vec3 } from '../sim/math';
import type { ShipEvent } from '../sim/ship';
import type { World, WorldEvent } from '../sim/world';
import { EFFECTS, type EffectName, type Kit, createNoiseBuffer } from './effects';
import { Loops } from './loops';
import { loopLevels, placeSound } from './mix';

const STORAGE_KEY = 'uniting-space-sound';
const HULL_ALARM_BELOW = 0.35;
const HULL_ALARM_EVERY = 1.6;
/** The alarm stops once the fight has clearly moved on. */
const HULL_ALARM_FOR = 10;
const SAME_MOMENT = 0.03;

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
}

/** Turns what happens in the game into sound. Silent until `start` runs from a click, as browsers require. */
export class Sound {
  settings: SoundSettings = loadSettings();
  private kit: Kit | null = null;
  private master: GainNode | null = null;
  private loops: Loops | null = null;
  private nextAlarm = 0;
  private readonly lastPlayed = new Map<EffectName, number>();

  start(): void {
    if (this.kit) return;
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    const { input, master } = buildOutput(ctx, ctx.destination);
    this.master = master;
    this.kit = { ctx, out: input, noise: createNoiseBuffer(ctx) };
    this.loops = new Loops(this.kit);
    this.applySettings();
    // Frames stop while the page is hidden, so the engine would drone on without this.
    document.addEventListener('visibilitychange', () => {
      void (document.hidden ? ctx.suspend() : ctx.resume());
    });
  }

  change(settings: Partial<SoundSettings>): void {
    this.settings = { ...this.settings, ...settings };
    saveSettings(this.settings);
    this.applySettings();
  }

  update(world: World): void {
    if (!this.kit || !this.loops) return;
    this.loops.set(loopLevels(world));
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
        if (event.from === 'raider') return this.playAt('raiderLaser', world, event.position, 350);
        return this.play(event.weapon);
      case 'hit':
        if (!event.onPlayer) return this.playAt('targetHit', world, event.position, 500);
        this.play(event.layer === 'shield' ? 'shieldHit' : 'hullHit');
        if (event.layer === 'shield' && world.defences.shield === 0) this.play('shieldDown');
        return;
      case 'explosion':
        return this.playAt('explosion', world, event.position, 700);
      case 'under-attack':
        return this.play('hostile');
      case 'scan':
        this.play('scan');
        if (event.revealed.length > 0) this.play('discovery', 0.5);
        return;
      case 'charted':
        return this.play('charted', 0.15);
      case 'weapons-locked':
      case 'no-torpedoes':
        return this.play('refused');
      case 'relaunched':
        return this.play('relaunched');
      case 'ship': {
        // Cutting the engine in warp reports two events, so the warp exit and the power-down play together.
        const name = SHIP_SOUNDS[event.event];
        if (name) this.play(name);
      }
    }
  }

  private play(name: EffectName, delay = 0, out?: AudioNode): void {
    if (!this.kit || this.kit.ctx.state !== 'running' || this.settings.muted) return;
    const now = this.kit.ctx.currentTime;
    // Two of the same sound at the same instant add nothing but volume.
    if (now - (this.lastPlayed.get(name) ?? -1) < SAME_MOMENT) return;
    this.lastPlayed.set(name, now);
    EFFECTS[name]({ ...this.kit, out: out ?? this.kit.out }, now + delay);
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
    const { volume, muted } = this.settings;
    // Squared, because loudness is not heard in a straight line.
    this.master.gain.setTargetAtTime(muted ? 0 : volume ** 2, this.kit.ctx.currentTime, 0.03);
  }
}

/** Dry sound plus a touch of echo, then a limiter so a busy fight never distorts. */
export const buildOutput = (ctx: BaseAudioContext, destination: AudioNode): { input: GainNode; master: GainNode } => {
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
  const master = ctx.createGain();
  input.connect(limiter);
  input.connect(echo).connect(echoLevel).connect(limiter);
  limiter.connect(master).connect(destination);
  return { input, master };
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

const DEFAULTS: SoundSettings = { volume: 0.7, muted: false };

const loadSettings = (): SoundSettings => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<SoundSettings>;
    return {
      volume: typeof saved.volume === 'number' && saved.volume >= 0 && saved.volume <= 1 ? saved.volume : DEFAULTS.volume,
      muted: saved.muted === true,
    };
  } catch {
    return DEFAULTS;
  }
};

const saveSettings = (settings: SoundSettings): void => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private browsing can refuse storage. The setting still applies until the page closes.
  }
};
