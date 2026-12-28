import type { Theme } from '../sim/themes';
import { INSTRUMENTS, Recordings } from './instruments';
import { type Note, type Part, type Style, type Voice, raceBar, raceStyle, spaceBar, styleOf } from './score';

/** What to play. The same words always give the same music. */
export interface Piece {
  kind: 'space' | 'race' | 'chase';
  /** The place, or the race. */
  words: string;
  theme: Theme | undefined;
}

/** How loud each instrument is next to the others, which side it stands on, and how much of it echoes. */
const PLACES: Partial<Record<Voice, [level: number, side: number, echo: number]>> = {
  pad: [0.62, 0, 0], choir: [0.6, 0, 0], organ: [0.6, 0, 0.05], drone: [0.5, 0, 0], glass: [0.5, 0.35, 0.5], bell: [0.55, -0.3, 0.4], box: [0.6, 0.15, 0.35],
  pluck: [0.6, -0.35, 0.25], harp: [0.75, -0.3, 0.4], sitar: [0.5, 0.2, 0.3], kalimba: [0.7, 0.3, 0.35], flute: [0.42, 0.15, 0.45], reed: [0.4, 0.15, 0.3], brass: [0.5, -0.1, 0.35],
  bass: [0.8, 0, 0], lead: [0.42, 0.05, 0.35], arp: [0.4, 0.4, 0.3], kick: [0.95, 0, 0], snare: [0.5, 0, 0.06], hat: [0.34, 0.3, 0], shaker: [0.34, -0.35, 0], clap: [0.42, 0.1, 0.12], tom: [0.6, -0.15, 0.08],
};
/** How loud it is as a whole. It stays behind everything that tells the pilot something. */
const LOUDNESS: Record<Piece['kind'], number> = { space: 1.05, race: 0.82, chase: 0.82 };
/** Seconds of music that are ready before anybody hears them. A phone can be busy for a while. */
const AHEAD = 1.6;
const EVERY = 200;
const FADE = 2.2;

/** Which parts of a race are playing: 0 on the grid, 1 from the start, 2 once it has got going, and 3 on the last lap. */
export type Heat = 0 | 1 | 2 | 3;
const JOINS: Record<Part, number> = { calm: 0, fight: 0, drive: 0, beat: 1, tune: 2 };

/** Everybody who plays one piece, from the moment it fades in until it has faded out. */
export class Band {
  readonly out: GainNode;
  /** Only heard in a fight. */
  readonly fight: GainNode;
  private readonly desks = new Map<string, GainNode>();
  private readonly echo: DelayNode;
  private readonly style: Style;
  private readonly beat: number;
  private bar = 0;
  private next: number | null = null;
  private heat: Heat = 0;
  private fighting = false;
  private closed = false;

  constructor(private readonly ctx: BaseAudioContext, to: AudioNode, private readonly recordings: Recordings, readonly piece: Piece) {
    const { kind, theme, words } = piece;
    this.style = kind === 'space' ? styleOf(theme, words) : raceStyle(theme, words, kind === 'chase');
    this.beat = 60 / this.style.tempo;
    this.out = ctx.createGain();
    this.out.connect(to);
    this.fight = ctx.createGain();
    this.fight.gain.value = 0;
    this.fight.connect(this.out);
    // An echo that comes back in time with the music, duller every time.
    this.echo = ctx.createDelay(2);
    this.echo.delayTime.value = Math.min(1.9, this.beat * (this.style.beats === 3 ? 1 : 0.75));
    const [again, dull] = [ctx.createGain(), ctx.createBiquadFilter()];
    again.gain.value = 0.42;
    dull.type = 'lowpass';
    dull.frequency.value = 2200;
    this.echo.connect(dull).connect(again).connect(this.echo);
    dull.connect(this.out);
  }

  private notes(bar: number): Note[] {
    const { kind, words } = this.piece;
    return kind === 'space' ? spaceBar(this.style, words, bar) : raceBar(this.style, words, bar);
  }

  /** Gets the instruments out for the next few bars. */
  async tuneUp(from = this.bar, bars = 4): Promise<void> {
    const needed = Array.from({ length: bars }, (_, i) => this.notes(from + i)).flat().filter((n) => n.part !== 'fight' || this.fighting);
    await Promise.all(needed.map((n) => this.recordings.prepare(n.voice, n.pitch)));
  }

  setHeat(heat: Heat): void {
    this.heat = heat;
  }

  setFight(on: boolean): void {
    if (this.fighting === on) return;
    this.fighting = on;
    this.fight.gain.setTargetAtTime(on ? 0.62 : 0, this.ctx.currentTime, on ? 0.5 : 1.6);
    if (on) void this.tuneUp(this.bar, 2);
  }

  /** Writes down everything up to `until`, in seconds, so that it is played on time. */
  playUntil(until: number): void {
    if (this.closed) return;
    const now = this.ctx.currentTime;
    // After a long stop it carries on from here, and does not try to catch up.
    if (this.next === null || this.next < now - 0.05) this.next = now + 0.08;
    while (this.next < until) {
      for (const note of this.notes(this.bar)) if (this.wanted(note)) this.play(note, this.next + note.at * this.beat);
      this.next += this.style.beats * this.beat;
      this.bar += 1;
      void this.tuneUp(this.bar + 1, 3);
    }
  }

  private wanted({ part }: Note): boolean {
    if (this.piece.kind === 'space') return part === 'calm' || this.fighting;
    return this.heat >= JOINS[part];
  }

  private play(note: Note, at: number): void {
    const recording = this.recordings.take(note.voice, note.pitch + this.lift(note));
    // Not ready yet. Nobody will miss one note.
    if (!recording) return;
    const { ctx } = this;
    const { held, release } = INSTRUMENTS[note.voice];
    const [source, level] = [ctx.createBufferSource(), ctx.createGain()];
    source.buffer = recording.buffer;
    source.playbackRate.value = recording.rate;
    level.gain.setValueAtTime(note.loud, at);
    source.connect(level).connect(this.desk(note));
    source.start(at);
    const end = at + Math.min(note.length * this.beat, recording.buffer.duration / recording.rate - (held ? release : 0));
    if (held || note.voice === 'bass' || note.voice === 'arp') level.gain.setTargetAtTime(0, Math.max(at + 0.02, end), release / 3);
    source.stop(end + (held ? release * 2 : note.voice === 'bass' || note.voice === 'arp' ? release * 3 : recording.buffer.duration));
    source.onended = () => level.disconnect();
  }

  /** The last lap is a tone higher. It is an old trick, and it still works. */
  private lift({ voice }: Note): number {
    return this.piece.kind !== 'space' && this.heat === 3 && !['kick', 'snare', 'hat', 'clap', 'shaker'].includes(voice) ? 2 : 0;
  }

  private desk({ voice, part }: Note): GainNode {
    const key = `${voice} ${part === 'fight'}`;
    const found = this.desks.get(key);
    if (found) return found;
    const { ctx } = this;
    const [level, side, wet] = PLACES[voice] ?? [0.5, 0, 0];
    const [desk, pan] = [ctx.createGain(), ctx.createStereoPanner()];
    desk.gain.value = level;
    pan.pan.value = side;
    desk.connect(pan).connect(part === 'fight' ? this.fight : this.out);
    if (wet > 0 && part !== 'fight') {
      const send = ctx.createGain();
      send.gain.value = wet;
      desk.connect(send).connect(this.echo);
    }
    this.desks.set(key, desk);
    return desk;
  }

  /** Fades away, and goes home. */
  close(over: number): void {
    this.closed = true;
    const now = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setTargetAtTime(0, now, over / 3);
    setTimeout(() => this.out.disconnect(), over * 1000 + 3000);
  }
}

/** How loud the music is under the bells of a breath. */
const HUSHED = 0.3;

/** Plays one piece at a time, and passes gently from one to the next. While it is off, it does nothing at all. */
export class Music {
  private band: Band | null = null;
  /** The band, once it has its instruments out. */
  private tuned: Band | null = null;
  private wanted: Piece | null = null;
  private heat: Heat = 0;
  private fighting = false;
  private on = false;
  private hushed = false;
  private readonly level: GainNode;
  /** Turned down while the pilot listens for something else. */
  private readonly quiet: GainNode;
  private readonly recordings: Recordings;

  constructor(private readonly ctx: AudioContext, to: AudioNode, noise: AudioBuffer) {
    this.level = ctx.createGain();
    this.level.gain.value = 0;
    this.quiet = ctx.createGain();
    this.level.connect(this.quiet).connect(to);
    this.recordings = new Recordings(noise);
    setInterval(() => this.keepUp(), EVERY);
  }

  /** Says what should be playing. Saying it again changes nothing. */
  play(piece: Piece | null): void {
    if (piece?.kind === this.wanted?.kind && piece?.words === this.wanted?.words) return;
    this.wanted = piece;
    this.heat = 0;
    this.change();
  }

  setHeat(heat: Heat): void {
    this.heat = heat;
    this.band?.setHeat(heat);
  }

  setFight(on: boolean): void {
    this.fighting = on;
    this.band?.setFight(on);
  }

  setHush(on: boolean): void {
    if (on === this.hushed) return;
    this.hushed = on;
    this.quiet.gain.setTargetAtTime(on ? HUSHED : 1, this.ctx.currentTime, 0.8);
  }

  /** `volume` runs from 0 to 1. Nothing at all is played at 0. */
  setVolume(volume: number): void {
    const on = volume > 0;
    this.level.gain.setTargetAtTime(volume ** 2, this.ctx.currentTime, 0.1);
    if (on === this.on) return;
    this.on = on;
    this.change();
  }

  private change(): void {
    this.band?.close(this.on ? FADE : 0.3);
    this.band = null;
    if (!this.on || !this.wanted) return;
    const band = this.band = new Band(this.ctx, this.level, this.recordings, this.wanted);
    band.setHeat(this.heat);
    band.setFight(this.fighting);
    band.out.gain.value = 0;
    void band.tuneUp().then(() => {
      if (this.band !== band) return;
      this.tuned = band;
      band.out.gain.setTargetAtTime(LOUDNESS[band.piece.kind], this.ctx.currentTime, band.piece.kind === 'space' ? 1.2 : 0.2);
      this.keepUp();
    }).catch(() => { /* No music is better than no game. */ });
  }

  private keepUp(): void {
    if (!this.tuned || this.tuned !== this.band || this.ctx.state !== 'running') return;
    this.tuned.playUntil(this.ctx.currentTime + AHEAD);
  }
}
