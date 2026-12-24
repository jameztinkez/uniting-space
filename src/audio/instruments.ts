import type { Drum, Voice } from './score';

/** Every instrument in the game, made from plain waves. Each is played once, off to one side, and the recording is used from then on, which is far less work than playing them all live. */

const RATE = 32_000;
/** Recordings this many halves of a tone apart, so that none has to be sped up or slowed down much. */
const APART = 5;

interface Instrument {
  /** How long the recording is, in seconds. */
  seconds: number;
  /** True for what sings on for as long as it is held. The rest die away by themselves. */
  held: boolean;
  /** Seconds to fall silent once let go. */
  release: number;
  play(kit: Studio, pitch: number): void;
}

/** A place to record in, with a few things to save writing them over and over. */
class Studio {
  constructor(readonly ctx: BaseAudioContext, readonly out: AudioNode, readonly noise: AudioBuffer) {}

  gain(level: number, to: AudioNode = this.out): GainNode {
    const node = this.ctx.createGain();
    node.gain.value = level;
    node.connect(to);
    return node;
  }

  /** A gain that rises, and then either stays or dies away over `fall` seconds. */
  swell(level: number, rise: number, fall: number | null, to: AudioNode = this.out): GainNode {
    const node = this.gain(0, to);
    node.gain.setValueAtTime(0, 0);
    node.gain.linearRampToValueAtTime(level, rise);
    if (fall !== null) node.gain.setTargetAtTime(0, rise, fall / 4);
    return node;
  }

  wave(type: OscillatorType, frequency: number, to: AudioNode, cents = 0): OscillatorNode {
    const node = this.ctx.createOscillator();
    node.type = type;
    node.frequency.value = frequency;
    node.detune.value = cents;
    node.connect(to);
    node.start();
    return node;
  }

  filter(type: BiquadFilterType, frequency: number, q: number, to: AudioNode = this.out): BiquadFilterNode {
    const node = this.ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    node.connect(to);
    return node;
  }

  hiss(to: AudioNode): void {
    const node = this.ctx.createBufferSource();
    node.buffer = this.noise;
    node.loop = true;
    node.connect(to);
    node.start();
  }

  /** Wavers up and down in pitch, once it has settled. */
  waver(waves: OscillatorNode[], rate: number, cents: number, after: number): void {
    const [slow, depth] = [this.ctx.createOscillator(), this.ctx.createGain()];
    slow.frequency.value = rate;
    depth.gain.setValueAtTime(0, 0);
    depth.gain.setValueAtTime(0, after);
    depth.gain.linearRampToValueAtTime(cents, after + 0.5);
    slow.connect(depth);
    for (const wave of waves) depth.connect(wave.detune);
    slow.start();
  }
}

/** A string or a bar that has been hit: many waves on top of each other, and the high ones die first. */
const struck = (partials: [times: number, level: number, fall: number][], rise = 0.004) => (kit: Studio, pitch: number): void => {
  for (const [times, level, fall] of partials) if (pitch * times < RATE * 0.45) kit.wave('sine', pitch * times, kit.swell(level, rise, fall));
};
const string = (many: number, fade: number, fall: number): [number, number, number][] =>
  Array.from({ length: many }, (_, i) => [(i + 1) * (1 + i * i * 0.00025), 0.34 / (i + 1) ** fade, fall / (1 + i * 0.55)]);
const singing = (seconds: number, release: number, play: Instrument['play']): Instrument => ({ seconds, held: true, release, play });
const dying = (seconds: number, play: Instrument['play'], release = 0.25): Instrument => ({ seconds, held: false, release, play });

export const INSTRUMENTS: Record<Voice, Instrument> = {
  pad: singing(6.5, 1.6, (kit, f) => {
    const soft = kit.filter('lowpass', Math.min(1500, f * 3.2), 0.4, kit.swell(0.15, 1.1, null));
    for (const cents of [-8, 0, 7]) kit.wave('sawtooth', f, soft, cents);
    kit.wave('sine', f / 2, kit.swell(0.07, 0.8, null));
  }),
  choir: singing(6.5, 1.5, (kit, f) => {
    const all = kit.swell(0.55, 0.9, null);
    const voices = [kit.wave('sawtooth', f, kit.gain(0), -6), kit.wave('sawtooth', f, kit.gain(0), 7)];
    // The shape of a mouth saying “ah”.
    for (const [at, q, level] of [[620, 5, 0.5], [1080, 7, 0.26], [2500, 9, 0.07]] as const) {
      const mouth = kit.filter('bandpass', at, q, kit.gain(level, all));
      for (const voice of voices) voice.connect(mouth);
    }
    kit.wave('sine', f, kit.swell(0.14, 0.9, null));
    kit.waver(voices, 4.6, 9, 0.9);
  }),
  organ: singing(5, 0.5, (kit, f) => {
    const all = kit.swell(0.24, 0.12, null);
    for (const [times, level] of [[0.5, 0.35], [1, 1], [2, 0.6], [3, 0.24], [4, 0.26], [6, 0.08], [8, 0.07]] as const) if (f * times < 9000) kit.wave('sine', f * times, kit.gain(level * 0.5, all), times * 0.6);
  }),
  drone: singing(6.5, 1.4, (kit, f) => {
    // Home and the fifth above it, buzzing a little.
    const soft = kit.filter('lowpass', 900, 1.2, kit.swell(0.2, 0.7, null));
    for (const [times, cents] of [[1, -3], [1, 4], [1.5, 0], [2, 2]] as const) kit.wave('sawtooth', f * times, kit.gain(times === 1.5 ? 0.35 : 0.5, soft), cents);
  }),
  glass: dying(4.5, struck([[1, 0.4, 4], [2.01, 0.1, 2.6], [2.76, 0.1, 2.2], [5.4, 0.04, 1.1], [8.9, 0.015, 0.5]], 0.012), 0.9),
  bell: dying(5, struck([[0.5, 0.12, 4.6], [1, 0.36, 4.2], [1.19, 0.08, 2.4], [2, 0.16, 2.6], [2.74, 0.09, 1.6], [4.1, 0.05, 0.9], [5.4, 0.03, 0.5]], 0.006), 1),
  box: dying(2.2, struck([[1, 0.42, 1.9], [2, 0.05, 1], [3.01, 0.1, 0.8], [6.3, 0.05, 0.16], [9.1, 0.03, 0.06]], 0.002), 0.6),
  pluck: dying(2.4, struck(string(14, 1.05, 2)), 0.3),
  harp: dying(3, struck(string(9, 1.5, 2.6), 0.007), 0.7),
  kalimba: dying(1.7, struck([[1, 0.5, 1.4], [2, 0.05, 0.7], [5.4, 0.09, 0.14], [9.2, 0.03, 0.05]], 0.003), 0.4),
  sitar: dying(3.4, (kit, f) => {
    struck(string(12, 0.9, 2.6))(kit, f);
    // The buzz of the strings against the bridge, which moves down as the note dies.
    const buzz = kit.filter('bandpass', f * 9, 3, kit.swell(0.12, 0.01, 2));
    buzz.frequency.setTargetAtTime(f * 4, 0.02, 0.5);
    const wave = kit.wave('sawtooth', f, buzz);
    // Pulled into tune from a little below.
    wave.detune.setValueAtTime(-60, 0);
    wave.detune.linearRampToValueAtTime(0, 0.09);
  }, 0.5),
  flute: singing(4.5, 0.22, (kit, f) => {
    const all = kit.swell(0.5, 0.09, null);
    const waves = [kit.wave('sine', f, kit.gain(0.8, all)), kit.wave('triangle', f, kit.gain(0.25, all)), kit.wave('sine', f * 2, kit.gain(0.1, all))];
    kit.waver(waves, 5, 14, 0.35);
    kit.hiss(kit.filter('bandpass', f * 2, 2, kit.gain(0.05, all)));
  }),
  reed: singing(4.5, 0.18, (kit, f) => {
    const all = kit.filter('lowpass', Math.min(3400, f * 7), 0.6, kit.swell(0.24, 0.07, null));
    const waves = [kit.wave('square', f, kit.gain(0.4, all)), kit.wave('sawtooth', f, kit.gain(0.34, all), 8), kit.wave('square', f, kit.gain(0.2, all), -7)];
    kit.waver(waves, 5.4, 11, 0.3);
  }),
  brass: singing(4.5, 0.3, (kit, f) => {
    const mellow = kit.filter('lowpass', f * 1.4, 0.8, kit.swell(0.34, 0.09, null));
    mellow.frequency.setValueAtTime(f * 1.4, 0);
    mellow.frequency.linearRampToValueAtTime(Math.min(2600, f * 5), 0.16);
    mellow.frequency.setTargetAtTime(Math.min(2000, f * 3.6), 0.2, 0.4);
    kit.waver([kit.wave('sawtooth', f, kit.gain(0.5, mellow), -5), kit.wave('sawtooth', f, kit.gain(0.5, mellow), 5)], 4.8, 8, 0.6);
  }),
  bass: dying(1.6, (kit, f) => {
    const round = kit.filter('lowpass', f * 8, 2.4, kit.swell(0.5, 0.005, 1.4));
    round.frequency.setTargetAtTime(f * 2.2, 0.01, 0.09);
    kit.wave('sawtooth', f, kit.gain(0.55, round));
    kit.wave('square', f, kit.gain(0.25, round), 5);
    kit.wave('sine', f, kit.swell(0.35, 0.006, 1.5));
  }, 0.08),
  lead: singing(4, 0.16, (kit, f) => {
    const bright = kit.filter('lowpass', Math.min(4200, f * 8), 1.2, kit.swell(0.26, 0.02, null));
    kit.waver([kit.wave('sawtooth', f, kit.gain(0.5, bright), -9), kit.wave('sawtooth', f, kit.gain(0.5, bright), 9), kit.wave('square', f / 2, kit.gain(0.18, bright))], 5.6, 12, 0.28);
  }),
  arp: dying(0.8, (kit, f) => {
    const shut = kit.filter('lowpass', Math.min(5200, f * 10), 3, kit.swell(0.34, 0.003, 0.6));
    shut.frequency.setTargetAtTime(f * 1.6, 0.01, 0.06);
    kit.wave('sawtooth', f, kit.gain(0.6, shut), -6);
    kit.wave('square', f, kit.gain(0.35, shut), 6);
  }, 0.12),

  kick: dying(0.5, (kit) => {
    const thump = kit.wave('sine', 150, kit.swell(1, 0.002, 0.42));
    thump.frequency.setTargetAtTime(46, 0, 0.032);
    kit.hiss(kit.filter('lowpass', 2600, 0.5, kit.swell(0.18, 0.001, 0.02)));
  }),
  snare: dying(0.4, (kit) => {
    kit.hiss(kit.filter('highpass', 1500, 0.6, kit.swell(0.42, 0.001, 0.24)));
    kit.wave('triangle', 190, kit.swell(0.4, 0.001, 0.12)).frequency.setTargetAtTime(150, 0, 0.03);
  }),
  hat: dying(0.14, (kit) => kit.hiss(kit.filter('highpass', 7800, 0.8, kit.swell(0.3, 0.001, 0.07)))),
  shaker: dying(0.2, (kit) => kit.hiss(kit.filter('bandpass', 6200, 1.1, kit.swell(0.4, 0.028, 0.1)))),
  clap: dying(0.35, (kit) => {
    const hands = kit.filter('bandpass', 1500, 1.1);
    // Nobody ever claps at quite the same time.
    for (const [late, fall] of [[0, 0.02], [0.012, 0.02], [0.024, 0.22]] as const) {
      const one = kit.gain(0, hands);
      one.gain.setValueAtTime(0, late);
      one.gain.linearRampToValueAtTime(0.8, late + 0.001);
      one.gain.setTargetAtTime(0, late + 0.002, fall / 3);
      kit.hiss(one);
    }
  }),
  tom: dying(0.7, (kit, f) => {
    kit.wave('sine', f * 0.62, kit.swell(0.8, 0.002, 0.6)).frequency.setTargetAtTime(f * 0.4, 0, 0.05);
    kit.hiss(kit.filter('lowpass', 900, 0.5, kit.swell(0.14, 0.001, 0.04)));
  }),
};

const ONE_PITCH: ReadonlySet<Voice> = new Set<Voice>(['kick', 'snare', 'hat', 'clap', 'shaker'] satisfies Drum[]);
export const hertz = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);

export interface Recording {
  buffer: AudioBuffer;
  /** How much faster to play it for the note that was asked for. */
  rate: number;
}

/** Records instruments when they are first needed, and keeps the recordings. */
export class Recordings {
  private readonly made = new Map<string, AudioBuffer | Promise<void>>();

  /** `noise` is any second or two of hiss. */
  constructor(private readonly noise: AudioBuffer) {}

  private key(voice: Voice, pitch: number): { key: string; from: number } {
    const from = ONE_PITCH.has(voice) ? 60 : Math.round(pitch / APART) * APART;
    return { key: `${voice} ${from}`, from };
  }

  /** The recording to use for a note, or null if it is not ready yet. */
  take(voice: Voice, pitch: number): Recording | null {
    const { key, from } = this.key(voice, pitch);
    const buffer = this.made.get(key);
    return buffer && !(buffer instanceof Promise) ? { buffer, rate: ONE_PITCH.has(voice) ? 1 : 2 ** ((pitch - from) / 12) } : null;
  }

  /** Makes the recording for a note, unless there is one already. */
  async prepare(voice: Voice, pitch: number): Promise<void> {
    const { key, from } = this.key(voice, pitch);
    const ready = this.made.get(key);
    if (ready) return ready instanceof Promise ? ready : undefined;
    const { seconds, play } = INSTRUMENTS[voice];
    const ctx = new OfflineAudioContext(1, Math.ceil(RATE * seconds), RATE);
    const making = (async () => {
      play(new Studio(ctx, ctx.destination, this.noise), hertz(from));
      this.made.set(key, await ctx.startRendering());
    })();
    this.made.set(key, making);
    return making;
  }
}
