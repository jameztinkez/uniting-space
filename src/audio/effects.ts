/** What a sound needs to play. Works the same live or rendered offline for checking. */
export interface Kit {
  ctx: BaseAudioContext;
  out: AudioNode;
  noise: AudioBuffer;
}

interface Shape {
  /** Seconds after the sound starts. */
  after?: number;
  attack?: number;
  decay: number;
  peak: number;
}

const SILENCE = 0.0001;

/** Two seconds of white noise, the raw material for engines, wind and explosions. */
export const createNoiseBuffer = (ctx: BaseAudioContext): AudioBuffer => {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
};

/** Plays a source through a quick rise and a longer fade, then lets it go. */
const shaped = (kit: Kit, source: AudioScheduledSourceNode, last: AudioNode, at: number, shape: Shape): void => {
  const start = at + (shape.after ?? 0);
  const peakAt = start + (shape.attack ?? 0.004);
  const end = peakAt + shape.decay;
  const gain = kit.ctx.createGain();
  gain.gain.setValueAtTime(SILENCE, start);
  gain.gain.linearRampToValueAtTime(shape.peak, peakAt);
  gain.gain.exponentialRampToValueAtTime(SILENCE, end);
  last.connect(gain).connect(kit.out);
  source.start(start);
  source.stop(end + 0.02);
};

/** A pitched sound sliding from one frequency to another. */
const tone = (
  kit: Kit, at: number, type: OscillatorType, from: number, to: number, shape: Shape, lowpass?: number,
): void => {
  const start = at + (shape.after ?? 0);
  const oscillator = kit.ctx.createOscillator();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, start);
  oscillator.frequency.exponentialRampToValueAtTime(to, start + (shape.attack ?? 0) + shape.decay);
  let last: AudioNode = oscillator;
  if (lowpass) {
    const filter = kit.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpass;
    last = oscillator.connect(filter);
  }
  shaped(kit, oscillator, last, at, shape);
};

/** Filtered noise with the filter sliding from one frequency to another. */
const rush = (
  kit: Kit, at: number, type: BiquadFilterType, from: number, to: number, shape: Shape, q = 0.8,
): void => {
  const start = at + (shape.after ?? 0);
  const source = kit.ctx.createBufferSource();
  source.buffer = kit.noise;
  source.loop = true;
  source.loopStart = Math.random();
  const filter = kit.ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, start);
  filter.frequency.exponentialRampToValueAtTime(to, start + (shape.attack ?? 0) + shape.decay);
  shaped(kit, source, source.connect(filter), at, shape);
};

const chime = (kit: Kit, at: number, notes: number[], gap: number, peak: number): void =>
  notes.forEach((note, i) => {
    tone(kit, at, 'sine', note, note, { after: i * gap, attack: 0.012, decay: 0.9, peak });
    tone(kit, at, 'triangle', note * 2, note * 2, { after: i * gap, attack: 0.008, decay: 0.35, peak: peak * 0.25 });
  });

/** Slight pitch changes keep repeated shots from sounding like a machine. */
const vary = (): number => 0.96 + Math.random() * 0.08;

export const EFFECTS = {
  laser: (kit, at) => {
    const v = vary();
    tone(kit, at, 'sawtooth', 1900 * v, 280 * v, { decay: 0.14, peak: 0.4 }, 4200);
    tone(kit, at, 'sine', 520 * v, 110, { decay: 0.11, peak: 0.6 });
  },
  raiderLaser: (kit, at) => {
    const v = vary();
    tone(kit, at, 'square', 820 * v, 150 * v, { decay: 0.19, peak: 0.4 }, 2400);
    rush(kit, at, 'bandpass', 1500, 500, { decay: 0.1, peak: 0.32 });
  },
  torpedo: (kit, at) => {
    tone(kit, at, 'sine', 170, 48, { decay: 0.4, peak: 0.84 });
    rush(kit, at, 'bandpass', 320, 1700, { attack: 0.09, decay: 1.1, peak: 0.77 }, 1.1);
  },
  explosion: (kit, at) => {
    rush(kit, at, 'lowpass', 2600, 60, { decay: 2.1, peak: 1 });
    tone(kit, at, 'sine', 105, 27, { decay: 1.2, peak: 0.95 });
    for (let i = 0; i < 5; i++) {
      rush(kit, at, 'bandpass', 900 + Math.random() * 1600, 300, { after: 0.08 + Math.random() * 0.6, decay: 0.14, peak: 0.28 }, 2);
    }
  },
  shieldHit: (kit, at) => {
    const v = vary();
    tone(kit, at, 'triangle', 1250 * v, 420 * v, { decay: 0.24, peak: 0.54 });
    tone(kit, at, 'sine', 1890 * v, 1600 * v, { decay: 0.3, peak: 0.18 });
    rush(kit, at, 'bandpass', 2800, 1400, { decay: 0.09, peak: 0.45 });
  },
  hullHit: (kit, at) => {
    rush(kit, at, 'lowpass', 1500, 160, { decay: 0.24, peak: 1.6 });
    tone(kit, at, 'triangle', 190, 58, { decay: 0.22, peak: 1.2 });
  },
  targetHit: (kit, at) => {
    rush(kit, at, 'bandpass', 2300 * vary(), 1100, { decay: 0.07, peak: 1.2 }, 1.6);
  },
  shieldDown: (kit, at) => {
    [740, 554, 415].forEach((note, i) =>
      tone(kit, at, 'square', note, note * 0.98, { after: i * 0.13, decay: 0.16, peak: 0.18 }, 1900));
  },
  hullAlarm: (kit, at) => {
    for (const after of [0, 0.17]) tone(kit, at, 'square', 880, 870, { after, decay: 0.1, peak: 0.16 }, 2200);
  },
  hostile: (kit, at) => {
    [330, 247, 330, 247].forEach((note, i) =>
      tone(kit, at, 'sawtooth', note, note, { after: i * 0.16, attack: 0.01, decay: 0.17, peak: 0.32 }, 1300));
  },
  refused: (kit, at) => {
    for (const after of [0, 0.1]) tone(kit, at, 'square', 150, 115, { after, decay: 0.08, peak: 0.24 }, 900);
  },
  scan: (kit, at) => {
    tone(kit, at, 'sine', 1240, 1180, { attack: 0.006, decay: 1.5, peak: 0.18 });
    tone(kit, at, 'sine', 420, 2600, { attack: 0.25, decay: 0.9, peak: 0.05 });
  },
  charted: (kit, at) => chime(kit, at, [659, 988, 1319], 0.11, 0.09),
  discovery: (kit, at) => chime(kit, at, [440, 554, 831, 1109, 1661], 0.13, 0.11),
  relaunched: (kit, at) => chime(kit, at, [330, 494, 659], 0.14, 0.09),
  engineCut: (kit, at) => {
    tone(kit, at, 'sawtooth', 170, 26, { decay: 0.95, peak: 0.42 }, 520);
  },
  engineRestored: (kit, at) => {
    tone(kit, at, 'sawtooth', 36, 150, { attack: 0.4, decay: 0.35, peak: 0.18 }, 520);
  },
  warpEngaged: (kit, at) => {
    tone(kit, at, 'sine', 130, 30, { decay: 1.4, peak: 0.95 });
    rush(kit, at, 'bandpass', 240, 5200, { attack: 0.05, decay: 1.5, peak: 0.85 }, 0.7);
  },
  warpExit: (kit, at) => {
    rush(kit, at, 'bandpass', 4200, 130, { attack: 0.02, decay: 1.0, peak: 0.75 }, 0.7);
    tone(kit, at, 'sine', 150, 38, { decay: 0.7, peak: 0.7 });
  },
} satisfies Record<string, (kit: Kit, at: number) => void>;

export type EffectName = keyof typeof EFFECTS;
