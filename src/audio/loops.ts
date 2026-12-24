import type { Kit } from './effects';

/** The state of the ship that continuous sounds follow. Every value runs from 0 to 1 unless noted. */
export interface LoopLevels {
  engine: number;
  thruster: number;
  /** 0 when not charging. */
  charge: number;
  /** The roar of the warp drive itself. */
  warp: number;
  /** Speed left over from warp while coasting with the engine cut. */
  coast: number;
  wormhole: number;
  /** Crackle of the plasma around the ship. */
  plasma: number;
  /** The mining beam. */
  beam: number;
  /** Fire licking at the hull near a star. */
  heat: number;
  /** The gas of a comet blowing past. */
  gas: number;
  /** The groan of a black hole pulling at the ship. */
  pull: number;
  /** Hiss and crackle on every surface of the ship. */
  storm: number;
}

const SETTLE = 0.09;
/** Seconds of silence after which a sound is unplugged, so that nothing works on sounds that nobody hears. */
const UNPLUG_AFTER = 1.5;

/** Sounds that never stop, only rise and fall: engine, thruster, warp and nearby wormholes. */
export class Loops {
  private readonly last = new Map<AudioParam, number>();
  /** Every sound's volume, whether it is plugged in, and when it last went quiet. */
  private readonly faders = new Map<AudioParam, { node: GainNode; on: boolean; quietAt: number }>();
  private readonly engine;
  private readonly thruster;
  private readonly charge;
  private readonly warp;
  private readonly coast;
  private readonly wormhole;
  private readonly plasma;
  private readonly beam;
  private readonly heat;
  private readonly gas;
  private readonly pull;
  private readonly storm;

  constructor(private readonly kit: Kit) {
    const hum = this.filter('lowpass', 200, 1.4);
    const [low, high] = [this.oscillator('sawtooth', 44, hum), this.oscillator('sawtooth', 44.6, hum)];
    const breath = this.filter('lowpass', 260, 0.6);
    this.noise(breath);
    this.engine = { hum: this.fader(hum), breath: this.fader(breath), low, high, tone: hum, air: breath };

    const roar = this.filter('bandpass', 620, 0.5);
    this.noise(roar);
    this.thruster = this.fader(roar);

    const whine = this.filter('lowpass', 2600, 0.7);
    this.charge = {
      a: this.oscillator('triangle', 90, whine), b: this.oscillator('sawtooth', 90.8, whine), level: this.fader(whine),
    };

    const tunnel = this.filter('bandpass', 420, 0.6);
    this.noise(tunnel);
    const drone = this.filter('lowpass', 420, 0.8);
    this.oscillator('sine', 55, drone);
    this.oscillator('triangle', 82.6, drone);
    this.oscillator('sine', 110.7, drone);
    // A slow sweep stops the roar sounding like plain static.
    const sweep = kit.ctx.createOscillator();
    const depth = kit.ctx.createGain();
    sweep.frequency.value = 0.23;
    depth.gain.value = 170;
    sweep.connect(depth).connect(tunnel.frequency);
    sweep.start();
    this.warp = { rush: this.fader(tunnel), drone: this.fader(drone) };

    const wind = this.filter('bandpass', 300, 1.2);
    this.noise(wind);
    this.coast = { level: this.fader(wind), tone: wind };

    const shimmer = this.filter('lowpass', 900, 0.7);
    for (const note of [69.3, 103.8, 138.9, 207.4]) this.oscillator('sine', note, shimmer);
    this.wormhole = this.fader(shimmer);

    const fizz = this.filter('bandpass', 1900, 1.1);
    this.noise(fizz);
    const swell = this.filter('lowpass', 150, 0.8);
    this.noise(swell);
    this.oscillator('triangle', 61, swell);
    this.oscillator('triangle', 61.7, swell);
    this.plasma = { fizz: this.fader(fizz), swell: this.fader(swell) };

    const buzz = this.filter('bandpass', 740, 2.2);
    this.oscillator('sawtooth', 92, buzz);
    this.oscillator('sawtooth', 93.7, buzz);
    this.oscillator('square', 368, buzz);
    this.noise(buzz);
    this.beam = this.fader(buzz);

    const blaze = this.filter('lowpass', 480, 1);
    this.noise(blaze);
    this.oscillator('sine', 48, blaze);
    const alarm = this.filter('lowpass', 1500, 0.8);
    // Swings between silent and full, twice a second.
    const pulse = kit.ctx.createGain();
    const half = kit.ctx.createGain();
    pulse.gain.value = half.gain.value = 0.5;
    const beat = kit.ctx.createOscillator();
    beat.type = 'square';
    beat.frequency.value = 2.2;
    this.oscillator('triangle', 620, alarm);
    alarm.connect(pulse);
    beat.connect(half).connect(pulse.gain);
    beat.start();
    this.heat = { blaze: this.fader(blaze), alarm: this.fader(pulse), tone: blaze };

    const gale = this.filter('bandpass', 1150, 0.7);
    this.noise(gale);
    const drift = kit.ctx.createOscillator();
    const span = kit.ctx.createGain();
    drift.frequency.value = 0.13;
    span.gain.value = 420;
    drift.connect(span).connect(gale.frequency);
    drift.start();
    // Thin, glassy notes for the ice.
    const chime = this.filter('bandpass', 1250, 0.5);
    for (const note of [830.6, 1244.5, 1247.9, 1661.2]) this.oscillator('sine', note, chime);
    const groan = this.filter('lowpass', 160, 1.6);
    this.oscillator('sawtooth', 31, groan);
    this.oscillator('sawtooth', 31.4, groan);
    this.oscillator('sine', 46.5, groan);
    this.noise(groan);
    this.pull = { level: this.fader(groan), tone: groan };
    const hiss = this.filter('highpass', 2600, 0.4);
    this.noise(hiss);
    const gust = kit.ctx.createOscillator();
    const surge = kit.ctx.createGain();
    gust.frequency.value = 0.31;
    surge.gain.value = 1100;
    gust.connect(surge).connect(hiss.frequency);
    gust.start();
    const rumble = this.filter('lowpass', 210, 0.9);
    this.noise(rumble);
    this.storm = { hiss: this.fader(hiss), roar: this.fader(rumble) };
    this.gas = { gale: this.fader(gale), chime: this.fader(chime) };
  }

  set(levels: LoopLevels): void {
    const { engine, thruster, charge, warp, coast, wormhole, plasma, beam, heat, gas, pull, storm } = levels;
    this.glide(this.engine.hum.gain, engine > 0 ? 0.014 + engine * 0.024 : 0);
    this.glide(this.engine.breath.gain, engine * 0.034);
    this.glide(this.engine.low.frequency, 42 + engine * 26);
    this.glide(this.engine.high.frequency, 42.7 + engine * 26.5);
    this.glide(this.engine.tone.frequency, 150 + engine * 210);
    this.glide(this.engine.air.frequency, 220 + engine * 420);
    this.glide(this.thruster.gain, thruster * 0.13);
    this.glide(this.charge.level.gain, charge > 0 ? 0.012 + charge * 0.045 : 0);
    this.glide(this.charge.a.frequency, 90 * 2 ** (charge * 3));
    this.glide(this.charge.b.frequency, 90.8 * 2 ** (charge * 3));
    this.glide(this.warp.rush.gain, warp * 0.11);
    this.glide(this.warp.drone.gain, warp * 0.052);
    this.glide(this.coast.level.gain, coast * 0.15);
    this.glide(this.coast.tone.frequency, 240 + coast * 500);
    this.glide(this.wormhole.gain, wormhole * 0.036);
    this.glide(this.plasma.fizz.gain, plasma * 0.012);
    this.glide(this.plasma.swell.gain, plasma * 0.06);
    this.glide(this.beam.gain, beam * 0.05);
    this.glide(this.heat.blaze.gain, heat * 0.22);
    this.glide(this.heat.tone.frequency, 260 + heat * 700);
    this.glide(this.pull.level.gain, pull * 0.2);
    this.glide(this.storm.hiss.gain, storm * 0.018);
    this.glide(this.storm.roar.gain, storm * 0.22);
    this.glide(this.pull.tone.frequency, 90 + pull * 260);
    this.glide(this.gas.gale.gain, gas * 0.045);
    this.glide(this.gas.chime.gain, gas * 0.005);
    this.glide(this.heat.alarm.gain, heat > 0 ? 0.012 + heat * 0.02 : 0);
    const now = this.kit.ctx.currentTime;
    for (const fader of this.faders.values()) {
      if (!fader.on || now - fader.quietAt < UNPLUG_AFTER) continue;
      fader.node.disconnect();
      fader.on = false;
    }
  }

  private glide(param: AudioParam, value: number): void {
    const previous = this.last.get(param);
    if (previous !== undefined && Math.abs(previous - value) <= Math.abs(value) * 0.004) return;
    this.last.set(param, value);
    const fader = this.faders.get(param);
    if (fader) {
      fader.quietAt = value > 0 ? Infinity : this.kit.ctx.currentTime;
      if (value > 0 && !fader.on) {
        fader.node.connect(this.kit.out);
        fader.on = true;
      }
    }
    param.setTargetAtTime(value, this.kit.ctx.currentTime, SETTLE);
  }

  private oscillator(type: OscillatorType, frequency: number, into: AudioNode): OscillatorNode {
    const node = this.kit.ctx.createOscillator();
    node.type = type;
    node.frequency.value = frequency;
    node.connect(into);
    node.start();
    return node;
  }

  private noise(into: AudioNode): void {
    const node = this.kit.ctx.createBufferSource();
    node.buffer = this.kit.noise;
    node.loop = true;
    node.connect(into);
    node.start(0, Math.random());
  }

  private filter(type: BiquadFilterType, frequency: number, q: number): BiquadFilterNode {
    const node = this.kit.ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    return node;
  }

  private fader(from: AudioNode): GainNode {
    const node = this.kit.ctx.createGain();
    node.gain.value = 0;
    from.connect(node);
    this.faders.set(node.gain, { node, on: false, quietAt: Infinity });
    return node;
  }
}
