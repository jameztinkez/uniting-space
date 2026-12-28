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
  /** Seconds to stay at full strength before fading. This is what gives a sound weight. */
  hold?: number;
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
  const fadeAt = peakAt + (shape.hold ?? 0);
  const end = fadeAt + shape.decay;
  const gain = kit.ctx.createGain();
  gain.gain.setValueAtTime(SILENCE, start);
  gain.gain.linearRampToValueAtTime(shape.peak, peakAt);
  gain.gain.setValueAtTime(shape.peak, fadeAt);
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
  oscillator.frequency.exponentialRampToValueAtTime(to, start + (shape.attack ?? 0) + (shape.hold ?? 0) + shape.decay);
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
  filter.frequency.exponentialRampToValueAtTime(to, start + (shape.attack ?? 0) + (shape.hold ?? 0) + shape.decay);
  shaped(kit, source, source.connect(filter), at, shape);
};

const chime = (kit: Kit, at: number, notes: number[], gap: number, peak: number): void =>
  notes.forEach((note, i) => {
    tone(kit, at, 'sine', note, note, { after: i * gap, attack: 0.012, decay: 0.9, peak });
    tone(kit, at, 'triangle', note * 2, note * 2, { after: i * gap, attack: 0.008, decay: 0.35, peak: peak * 0.25 });
  });

/** A bell, as notes above its lowest one: how loud each is, and how many seconds it takes to die away. */
const bell = (kit: Kit, at: number, note: number, peak: number, long: number, attack: number): void => {
  for (const [times, level, lasts] of [[1, 1, 1], [1.004, 0.5, 0.9], [2.01, 0.38, 0.6], [2.98, 0.2, 0.4], [4.16, 0.1, 0.22], [5.43, 0.05, 0.12]] as const) {
    tone(kit, at, 'sine', note * times, note * times, { attack, decay: long * lasts, peak: peak * level });
  }
};

const SATURATION = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 4));

/**
 * Overdrives everything played through it, then sets the level. The extra overtones make deep
 * sounds carry on small speakers, which cannot play the lowest notes themselves.
 */
const driven = (kit: Kit, drive: number, level: number): Kit => {
  const before = kit.ctx.createGain();
  const shaper = kit.ctx.createWaveShaper();
  const after = kit.ctx.createGain();
  // The curve already multiplies by four before it bends.
  before.gain.value = drive / 4;
  shaper.curve = SATURATION;
  after.gain.value = level;
  before.connect(shaper).connect(after).connect(kit.out);
  return { ...kit, out: before };
};

/** Slight pitch changes keep repeated shots from sounding like a machine. */
const vary = (): number => 0.96 + Math.random() * 0.08;

/** Notes above the first of the scale, and how long each lasts. All of them from the five of one old evening tune. */
const SA = 293.7;
const TUNES: [note: number, long: number][][] = [
  [[0, 0.7], [2, 0.35], [4, 1.5], [2, 0.4], [4, 0.4], [7, 2.2]],
  [[12, 1.6], [9, 0.4], [7, 0.4], [9, 0.8], [7, 0.4], [4, 1.9]],
  [[4, 0.4], [7, 0.4], [9, 0.8], [12, 1.8], [14, 0.4], [12, 2.1]],
  [[7, 1.1], [4, 0.4], [2, 0.4], [4, 0.7], [2, 0.4], [0, 2.4]],
  [[9, 0.9], [7, 0.3], [9, 0.3], [12, 1.2], [9, 0.5], [7, 0.5], [4, 0.5], [2, 0.5], [0, 2]],
];
export const EFFECTS = {
  laser: (kit, at) => {
    const v = vary();
    const hot = driven(kit, 2, 0.8);
    tone(hot, at, 'sawtooth', 2100 * v, 240 * v, { hold: 0.02, decay: 0.2, peak: 0.6 }, 4200);
    tone(hot, at, 'sine', 420 * v, 75, { hold: 0.03, decay: 0.17, peak: 1 });
    rush(kit, at, 'bandpass', 3200, 900, { attack: 0.002, decay: 0.05, peak: 0.8 });
  },
  raiderLaser: (kit, at) => {
    const v = vary();
    const hot = driven(kit, 2, 0.6);
    tone(hot, at, 'square', 900 * v, 120 * v, { hold: 0.03, decay: 0.24, peak: 0.7 }, 2600);
    tone(hot, at, 'sine', 260 * v, 60, { hold: 0.03, decay: 0.18, peak: 0.8 });
    rush(kit, at, 'bandpass', 1700, 500, { decay: 0.12, peak: 0.5 });
  },
  torpedo: (kit, at) => {
    const hot = driven(kit, 2.5, 1);
    tone(hot, at, 'sine', 210, 42, { hold: 0.08, decay: 0.6, peak: 1 });
    rush(hot, at, 'lowpass', 1400, 140, { decay: 0.3, peak: 0.9 });
    rush(kit, at, 'bandpass', 320, 2000, { attack: 0.09, hold: 0.25, decay: 1.2, peak: 1.3 }, 1.1);
  },
  explosion: (kit, at) => {
    const hot = driven(kit, 3, 1.2);
    // A sharp crack first, then the blast, then a long rumble.
    rush(kit, at, 'highpass', 1800, 900, { attack: 0.001, decay: 0.09, peak: 1.2 });
    rush(hot, at, 'lowpass', 3200, 70, { hold: 0.15, decay: 2.4, peak: 1 });
    tone(hot, at, 'sine', 130, 26, { hold: 0.12, decay: 1.6, peak: 1 });
    for (let i = 0; i < 6; i++) {
      rush(kit, at, 'bandpass', 900 + Math.random() * 1600, 300, { after: 0.12 + Math.random() * 0.8, decay: 0.2, peak: 0.7 }, 2);
    }
  },
  shieldHit: (kit, at) => {
    const v = vary();
    const hot = driven(kit, 2, 0.7);
    tone(hot, at, 'triangle', 1250 * v, 320 * v, { hold: 0.02, decay: 0.32, peak: 0.8 });
    tone(hot, at, 'sine', 240 * v, 70, { hold: 0.02, decay: 0.16, peak: 0.9 });
    tone(kit, at, 'sine', 1890 * v, 1600 * v, { decay: 0.4, peak: 0.3 });
    rush(kit, at, 'bandpass', 2800, 1400, { decay: 0.12, peak: 0.9 });
  },
  hullHit: (kit, at) => {
    const hot = driven(kit, 3, 1.1);
    rush(hot, at, 'lowpass', 2200, 160, { hold: 0.03, decay: 0.34, peak: 1.2 });
    tone(hot, at, 'triangle', 210, 48, { hold: 0.04, decay: 0.32, peak: 1 });
    // The ring of struck metal.
    for (const note of [523, 811]) tone(kit, at, 'triangle', note, note * 0.97, { decay: 0.45, peak: 0.22 });
  },
  targetHit: (kit, at) => {
    const v = vary();
    const hot = driven(kit, 2, 0.8);
    rush(hot, at, 'bandpass', 2300 * v, 900, { hold: 0.015, decay: 0.12, peak: 1.6 }, 1.2);
    tone(hot, at, 'triangle', 480 * v, 130, { hold: 0.01, decay: 0.12, peak: 0.8 });
  },
  shieldDown: (kit, at) => {
    [740, 554, 415].forEach((note, i) =>
      tone(kit, at, 'square', note, note * 0.98, { after: i * 0.13, hold: 0.05, decay: 0.16, peak: 0.26 }, 2400));
  },
  hullAlarm: (kit, at) => {
    for (const after of [0, 0.17]) tone(kit, at, 'square', 880, 870, { after, hold: 0.05, decay: 0.08, peak: 0.16 }, 2600);
  },
  hostile: (kit, at) => {
    [330, 247, 330, 247].forEach((note, i) =>
      tone(kit, at, 'sawtooth', note, note, { after: i * 0.16, attack: 0.01, hold: 0.06, decay: 0.12, peak: 0.48 }, 2000));
  },
  /** Something enormous, screaming. */
  screech: (kit, at) => {
    const raw = driven(kit, 3, 0.55);
    tone(raw, at, 'sawtooth', 640, 1750, { attack: 0.05, hold: 0.25, decay: 0.75, peak: 0.5 }, 3800);
    tone(raw, at, 'square', 655, 1690, { after: 0.02, attack: 0.05, hold: 0.22, decay: 0.7, peak: 0.28 }, 3000);
    tone(kit, at, 'sine', 90, 52, { attack: 0.04, hold: 0.3, decay: 0.8, peak: 0.5 });
    rush(kit, at, 'bandpass', 1500, 3600, { attack: 0.06, hold: 0.2, decay: 0.8, peak: 0.7 }, 2);
  },
  /** The same, from something with a much larger throat. */
  roar: (kit, at) => {
    const raw = driven(kit, 4, 0.7);
    tone(raw, at, 'sawtooth', 48, 92, { attack: 0.2, hold: 0.5, decay: 1.1, peak: 0.7 }, 700);
    tone(raw, at, 'sawtooth', 61, 41, { attack: 0.1, hold: 0.7, decay: 1, peak: 0.5 }, 500);
    rush(kit, at, 'lowpass', 300, 900, { attack: 0.25, hold: 0.4, decay: 1.1, peak: 1 }, 1.4);
  },
  gulp: (kit, at) => {
    tone(kit, at, 'sine', 210, 38, { attack: 0.02, hold: 0.1, decay: 0.7, peak: 0.9 });
    rush(kit, at, 'lowpass', 1400, 120, { attack: 0.02, hold: 0.1, decay: 0.8, peak: 1 });
    tone(kit, at, 'sine', 95, 34, { after: 0.55, attack: 0.03, decay: 0.8, peak: 0.8 });
  },
  raceLight: (kit, at) => {
    tone(kit, at, 'square', 392, 392, { attack: 0.005, hold: 0.16, decay: 0.22, peak: 0.16 }, 1500);
    tone(kit, at, 'sine', 98, 70, { decay: 0.4, peak: 0.5 });
  },
  raceGo: (kit, at) => {
    tone(kit, at, 'square', 784, 784, { attack: 0.005, hold: 0.42, decay: 0.5, peak: 0.17 }, 2600);
    tone(kit, at, 'sine', 120, 42, { hold: 0.1, decay: 0.8, peak: 0.8 });
    rush(kit, at, 'bandpass', 300, 2400, { attack: 0.08, hold: 0.2, decay: 0.9, peak: 0.5 });
  },
  cheer: (kit, at) => {
    // Many people at once is mostly noise, in the places where voices are.
    for (const [i, [from, to]] of [[620, 1050], [1150, 1500], [2300, 1900]].entries()) {
      rush(kit, at, 'bandpass', from!, to!, { after: i * 0.07, attack: 0.35, hold: 0.7, decay: 1.9, peak: 0.2 - i * 0.05 }, 1.6);
    }
    for (const [i, pitch] of [520, 690, 610, 840].entries()) tone(kit, at, 'sawtooth', pitch * 0.8, pitch, { after: 0.12 + i * 0.17, attack: 0.12, hold: 0.25, decay: 0.7, peak: 0.018 }, 1500);
  },
  splash: (kit, at) => {
    rush(kit, at, 'lowpass', 5200, 300, { attack: 0.01, hold: 0.12, decay: 1.1, peak: 0.8 });
    rush(kit, at, 'bandpass', 1800, 500, { after: 0.18, attack: 0.05, decay: 0.9, peak: 0.35 });
    for (const [i, pitch] of [420, 560, 380, 690, 510].entries()) tone(kit, at, 'sine', pitch, pitch * 1.9, { after: 0.4 + i * 0.13, attack: 0.01, decay: 0.09, peak: 0.12 });
  },
  whale: (kit, at) => {
    tone(kit, at, 'sine', 190, 330, { attack: 0.5, hold: 0.3, decay: 0.9, peak: 0.4 });
    tone(kit, at, 'sine', 330, 150, { after: 1.3, attack: 0.3, hold: 0.2, decay: 1.4, peak: 0.42 });
    tone(kit, at, 'triangle', 96, 74, { after: 0.2, attack: 0.6, hold: 0.8, decay: 1.5, peak: 0.12 }, 400);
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
  debris: (kit, at) => {
    EFFECTS.hullHit(kit, at);
    EFFECTS.hullHit(kit, at + 0.13);
    EFFECTS.engineCut(kit, at + 0.1);
  },
  salvaged: (kit, at) => chime(kit, at, [587, 740, 988], 0.07, 0.08),
  mineDropped: (kit, at) => {
    EFFECTS.engineCut(kit, at);
    chime(kit, at + 0.12, [1480, 1480], 0.09, 0.05);
  },
  docked: (kit, at) => {
    const hot = driven(kit, 2.5, 0.7);
    tone(hot, at, 'sine', 120, 46, { hold: 0.05, decay: 0.5, peak: 0.9 });
    rush(kit, at, 'bandpass', 900, 260, { after: 0.1, attack: 0.05, decay: 0.7, peak: 0.4 });
    chime(kit, at + 0.35, [392, 523, 659], 0.12, 0.08);
  },
  undocked: (kit, at) => {
    rush(kit, at, 'bandpass', 400, 1600, { attack: 0.05, decay: 0.8, peak: 0.45 });
    chime(kit, at + 0.1, [659, 523], 0.12, 0.07);
  },
  traded: (kit, at) => chime(kit, at, [988, 1319], 0.05, 0.06),
  fitted: (kit, at) => {
    tone(driven(kit, 2, 0.5), at, 'triangle', 300, 90, { hold: 0.02, decay: 0.14, peak: 0.8 });
    chime(kit, at + 0.12, [523, 784], 0.08, 0.07);
  },
  gearReady: (kit, at) => chime(kit, at, [784, 1047], 0.06, 0.05),
  emp: (kit, at) => {
    const hot = driven(kit, 3, 0.9);
    tone(hot, at, 'sawtooth', 1600, 40, { hold: 0.02, decay: 0.9, peak: 0.8 }, 3000);
    tone(hot, at, 'sine', 180, 28, { hold: 0.08, decay: 1.1, peak: 1 });
    for (let i = 0; i < 7; i++) rush(kit, at, 'highpass', 3000, 1800, { after: 0.1 + Math.random() * 0.7, decay: 0.05, peak: 0.5 });
  },
  aegisOn: (kit, at) => {
    [131, 196, 262, 392].forEach((note, i) =>
      tone(kit, at, 'triangle', note, note * 1.5, { after: i * 0.05, attack: 0.25, hold: 0.2, decay: 0.7, peak: 0.24 }));
    rush(kit, at, 'bandpass', 500, 3200, { attack: 0.2, decay: 0.7, peak: 0.45 });
  },
  slingshot: (kit, at) => {
    EFFECTS.torpedo(kit, at);
    EFFECTS.warpEngaged(kit, at + 0.05);
  },
  /** Lasts the five seconds the cloak needs, rising as it takes hold. */
  cloakOn: (kit, at) => {
    tone(kit, at, 'sine', 110, 440, { attack: 0.6, hold: 3.6, decay: 0.8, peak: 0.16 });
    tone(kit, at, 'triangle', 165, 662, { attack: 1.4, hold: 2.8, decay: 0.8, peak: 0.08 });
    rush(kit, at, 'bandpass', 400, 3600, { attack: 3, hold: 1, decay: 1, peak: 0.16 }, 2);
  },
  cloakOff: (kit, at) => {
    tone(kit, at, 'sine', 520, 90, { decay: 0.6, peak: 0.35 });
    rush(kit, at, 'bandpass', 3000, 300, { decay: 0.5, peak: 0.35 });
  },
  /** Soft bells for each part of a breath, so that nobody has to look. Higher to breathe in, and lower to breathe out. */
  breathIn: (kit, at) => bell(kit, at, 587.3, 0.07, 4.2, 0.02),
  breathHold: (kit, at) => bell(kit, at, 440, 0.06, 3.8, 0.02),
  breathOut: (kit, at) => bell(kit, at, 370, 0.085, 4.6, 0.02),
  /** The big bell, when it is time to open your eyes. */
  breathOver: (kit, at) => {
    bell(kit, at, 293.7, 0.3, 7, 0.006);
    bell(kit, at, 146.8, 0.24, 8, 0.01);
  },
  ping: (kit, at) => chime(kit, at, [1480], 0.05, 0.035),
  collected: (kit, at) => chime(kit, at, [880, 1175], 0.05, 0.06),
  autopilotOn: (kit, at) => chime(kit, at, [494, 740], 0.1, 0.09),
  autopilotOff: (kit, at) => chime(kit, at, [740, 494], 0.1, 0.09),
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
  /** Fills the length of a wormhole tunnel, rising all the way. */
  /** Somebody a long way off, playing a bamboo flute. A few notes at a time, never quite the same. */
  flute: (kit, at) => {
    const tune = TUNES[Math.floor(Math.random() * TUNES.length)]!;
    const { ctx, out } = kit;
    const [voice, reed, breath, level, wobble, depth] = [ctx.createOscillator(), ctx.createOscillator(), ctx.createBufferSource(), ctx.createGain(), ctx.createOscillator(), ctx.createGain()];
    const [soft, air, airLevel, reedLevel] = [ctx.createBiquadFilter(), ctx.createBiquadFilter(), ctx.createGain(), ctx.createGain()];
    voice.type = 'sine';
    reed.type = 'triangle';
    reedLevel.gain.value = 0.22;
    soft.type = 'lowpass';
    soft.frequency.value = 1900;
    breath.buffer = kit.noise;
    breath.loop = true;
    air.type = 'bandpass';
    air.Q.value = 1.6;
    airLevel.gain.value = 0.05;
    wobble.frequency.value = 5.1;
    depth.gain.value = 0;
    level.gain.setValueAtTime(0.0001, at);
    let from = at;
    tune.forEach(([note, long], i) => {
      const pitch = SA * 2 ** (note / 12);
      for (const [param, times] of [[voice.frequency, 1], [reed.frequency, 1], [air.frequency, 2]] as const) {
        // Fingers slide off the holes, so every note leans into the next.
        if (i === 0) param.setValueAtTime(pitch * 0.94 * times, from);
        param.setTargetAtTime(pitch * times, from, i === 0 ? 0.07 : 0.05);
      }
      level.gain.setTargetAtTime(0.055, from, 0.09);
      level.gain.setTargetAtTime(0.034, from + long * 0.6, 0.2);
      // The wobble only comes in on the long ones.
      depth.gain.setTargetAtTime(long > 0.9 ? pitch * 0.007 : 0, from + long * 0.35, 0.25);
      from += long;
    });
    level.gain.setTargetAtTime(0.0001, from - 0.15, 0.3);
    wobble.connect(depth);
    depth.connect(voice.frequency);
    depth.connect(reed.frequency);
    voice.connect(soft);
    reed.connect(reedLevel).connect(soft);
    breath.connect(air).connect(airLevel).connect(level);
    soft.connect(level).connect(out);
    for (const source of [voice, reed, breath, wobble]) {
      source.start(at);
      source.stop(from + 2);
    }
  },
  /** Lub, dub. */
  heartbeat: (kit, at) => {
    for (const [after, note, peak] of [[0, 62, 0.85], [0.36, 78, 0.6]] as const) {
      tone(kit, at, 'sine', note, note * 0.55, { after, attack: 0.025, hold: 0.05, decay: 0.3, peak });
      tone(kit, at, 'triangle', note * 2, note, { after, attack: 0.02, decay: 0.12, peak: peak * 0.3 }, 300);
    }
  },
  /** Two short blasts on a wooden whistle. */
  whistle: (kit, at) => {
    for (const [after, hold] of [[0, 0.1], [0.24, 0.38]] as const) {
      for (const [note, peak] of [[622, 0.1], [784, 0.08], [932, 0.05]] as const) tone(kit, at, 'triangle', note, note * 0.985, { after, attack: 0.03, hold, decay: 0.12, peak }, 2600);
    }
  },
  wormholeEnter: (kit, at) => {
    const hot = driven(kit, 2.5, 0.8);
    tone(hot, at, 'sine', 150, 30, { hold: 0.1, decay: 1.6, peak: 1 });
    rush(kit, at, 'bandpass', 5200, 300, { attack: 0.02, decay: 1.2, peak: 0.9 }, 0.7);
    rush(kit, at, 'bandpass', 220, 2600, { after: 0.3, attack: 2.6, decay: 0.7, peak: 0.75 }, 1.4);
    [69.3, 103.8, 138.9, 207.4].forEach((note, i) =>
      tone(kit, at, i % 2 ? 'sine' : 'triangle', note, note * 2, { after: 0.2 + i * 0.12, attack: 1.8, hold: 0.6, decay: 0.8, peak: 0.16 }));
  },
  wormholeExit: (kit, at) => {
    const hot = driven(kit, 2.5, 1);
    tone(hot, at, 'sine', 190, 34, { hold: 0.08, decay: 1.5, peak: 1 });
    rush(kit, at, 'bandpass', 3800, 160, { attack: 0.01, decay: 1.6, peak: 1 }, 0.7);
    chime(kit, at + 0.35, [415, 622, 831, 1245], 0.14, 0.09);
  },
  warpExit: (kit, at) => {
    rush(kit, at, 'bandpass', 4200, 130, { attack: 0.02, decay: 1.0, peak: 0.75 }, 0.7);
    tone(kit, at, 'sine', 150, 38, { decay: 0.7, peak: 0.7 });
  },
} satisfies Record<string, (kit: Kit, at: number) => void>;

export type EffectName = keyof typeof EFFECTS;
