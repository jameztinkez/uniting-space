import { THEMES, type Theme } from '../sim/themes';

/** The music, before anybody plays it: which notes, when, and on what. It is made up as it goes along, by rule, and is always the same for the same place. */

/** What can play a tune, or stand behind one. */
export const TUNED = ['pad', 'choir', 'organ', 'glass', 'bell', 'box', 'pluck', 'harp', 'sitar', 'kalimba', 'flute', 'reed', 'brass', 'bass', 'drone', 'lead', 'arp'] as const;
export const DRUMS = ['kick', 'snare', 'hat', 'tom', 'clap', 'shaker'] as const;
export type Tuned = (typeof TUNED)[number];
export type Drum = (typeof DRUMS)[number];
export type Voice = Tuned | Drum;

/** `calm` always plays in space. `fight` only does while somebody is shooting. The rest are for races, and join in one by one. */
export type Part = 'calm' | 'fight' | 'beat' | 'drive' | 'tune';

export interface Note {
  /** In beats, from the start of the bar. */
  at: number;
  voice: Voice;
  /** Halves of a tone, where 60 is middle C. */
  pitch: number;
  /** In beats. */
  length: number;
  /** From 0 to 1. */
  loud: number;
  part: Part;
}

const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  minor: [0, 2, 3, 5, 7, 8, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
  desert: [0, 1, 4, 5, 7, 8, 10],
} as const;

/** The notes of the scale, counted from 0, that a tune may use. Five are enough for a tune that people can hum. */
const ALL = [0, 1, 2, 3, 4, 5, 6];
const FIVE_BRIGHT = [0, 1, 2, 4, 5];
const FIVE_DARK = [0, 2, 3, 4, 6];

export interface Style {
  /** The home note, near the bottom of the piano. */
  root: number;
  scale: keyof typeof SCALES;
  tune: number[];
  /** Beats a minute, in space. Races have their own. */
  tempo: number;
  beats: 3 | 4;
  /** The chord of each bar, as a note of the scale. */
  chords: number[];
  pad: Tuned;
  lead: Tuned;
  /** What fills in underneath, and where in the bar its notes fall. */
  under: Tuned;
  figure: number[];
  /** From 0, hardly a note, to 1. */
  busy: number;
  /** A note held for ever underneath. */
  drone?: boolean;
  /** Something soft to keep time. */
  soft?: { voice: Drum; at: number[]; loud: number };
  /** How its drums go when it is in a hurry. */
  drums: 'four' | 'break' | 'tribal' | 'gallop';
}

const rolling = [0, 1, 2, 3];
const style = (root: number, scale: Style['scale'], tempo: number, chords: number[], pad: Tuned, lead: Tuned, under: Tuned, more: Partial<Style> = {}): Style =>
  ({ root, scale, tempo, chords, pad, lead, under, tune: ALL, beats: 4, figure: rolling, busy: 0.45, drums: 'four', ...more });

export const STYLES: Record<Theme | 'plain', Style> = {
  /** Wide open, and a little bit lonely. */
  plain: style(38, 'lydian', 66, [0, 4, 5, 1, 0, 2, 5, 4], 'pad', 'bell', 'harp', { tune: FIVE_BRIGHT, busy: 0.4 }),
  ice: style(40, 'lydian', 56, [0, 1, 0, 4, 5, 1, 2, 4], 'choir', 'glass', 'glass', { figure: [0.5, 2.5], busy: 0.3 }),
  fire: style(33, 'minor', 72, [0, 5, 0, 3, 0, 5, 6, 4], 'pad', 'brass', 'bass', { tune: FIVE_DARK, figure: [0, 1.5, 3], busy: 0.35, soft: { voice: 'tom', at: [0, 2.5], loud: 0.3 }, drums: 'tribal' }),
  cloud: style(41, 'major', 62, [0, 4, 5, 3, 0, 2, 3, 4], 'choir', 'flute', 'harp', { tune: FIVE_BRIGHT, figure: [0, 0.5, 1, 1.5, 2, 3], busy: 0.35 }),
  forest: style(38, 'dorian', 76, [0, 3, 0, 6, 0, 2, 3, 4], 'pad', 'flute', 'harp', { figure: [0, 0.5, 1, 2, 2.5, 3], busy: 0.5, drums: 'tribal' }),
  buddhist: style(36, 'major', 50, [0, 0, 3, 0, 5, 3, 1, 0], 'choir', 'bell', 'bell', { tune: FIVE_BRIGHT, figure: [0], busy: 0.18, drone: true, drums: 'tribal' }),
  maya: style(33, 'minor', 74, [0, 6, 0, 2, 5, 6, 0, 0], 'pad', 'flute', 'kalimba', { tune: FIVE_DARK, figure: [0, 1.5, 2, 3.5], busy: 0.45, soft: { voice: 'tom', at: [0, 1.5, 2], loud: 0.32 }, drums: 'tribal' }),
  roman: style(38, 'mixolydian', 70, [0, 6, 3, 0, 4, 3, 6, 0], 'pad', 'brass', 'pluck', { figure: [0, 1, 1.5, 2, 3], busy: 0.4, drums: 'gallop' }),
  frontier: style(43, 'major', 84, [0, 0, 3, 0, 4, 3, 0, 4], 'pad', 'reed', 'pluck', { tune: FIVE_BRIGHT, figure: [0, 1, 1.5, 2, 3, 3.5], busy: 0.45, soft: { voice: 'shaker', at: [1, 3], loud: 0.22 }, drums: 'gallop' }),
  harbour: style(40, 'dorian', 92, [0, 0, 3, 3, 6, 6, 0, 4], 'pad', 'reed', 'pluck', { beats: 3, figure: [0, 1, 2], busy: 0.5, drums: 'gallop' }),
  egyptian: style(38, 'desert', 68, [0, 0, 1, 0, 3, 1, 6, 0], 'pad', 'reed', 'sitar', { figure: [0, 1.5, 2.5], busy: 0.5, drone: true, soft: { voice: 'tom', at: [0, 1, 1.5, 3], loud: 0.26 }, drums: 'tribal' }),
  neon: style(33, 'minor', 88, [0, 5, 2, 6, 0, 5, 3, 4], 'pad', 'lead', 'arp', { figure: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], busy: 0.4, drums: 'four' }),
  safari: style(36, 'major', 86, [0, 3, 0, 4, 5, 3, 1, 4], 'choir', 'kalimba', 'kalimba', { tune: FIVE_BRIGHT, figure: [0, 0.5, 1.5, 2, 3], busy: 0.5, soft: { voice: 'shaker', at: [0, 1, 2, 3], loud: 0.16 }, drums: 'tribal' }),
  gothic: style(36, 'harmonic', 58, [0, 5, 3, 4, 0, 3, 5, 4], 'organ', 'choir', 'organ', { figure: [0, 2], busy: 0.35, drums: 'gallop' }),
  machine: style(36, 'dorian', 96, [0, 0, 6, 6, 3, 3, 4, 4], 'pad', 'arp', 'arp', { figure: [0, 0.75, 1.5, 2, 2.75, 3.5], busy: 0.45, soft: { voice: 'hat', at: [0, 1.5, 3], loud: 0.16 }, drums: 'four' }),
  toy: style(48, 'major', 100, [0, 3, 4, 0, 5, 1, 4, 0], 'glass', 'box', 'box', { beats: 3, figure: [0, 1, 2], busy: 0.55, drums: 'four' }),
  living: style(35, 'lydian', 60, [0, 1, 0, 2, 5, 1, 4, 0], 'choir', 'glass', 'harp', { figure: [0, 1.5, 3], busy: 0.3, soft: { voice: 'kick', at: [0, 0.5], loud: 0.3 }, drums: 'break' }),
  football: style(41, 'major', 96, [0, 4, 5, 3, 0, 4, 3, 4], 'organ', 'brass', 'pluck', { figure: [0, 2], busy: 0.45, soft: { voice: 'clap', at: [1, 3], loud: 0.16 }, drums: 'four' }),
  cats: style(38, 'dorian', 92, [0, 0, 3, 3, 0, 0, 4, 3], 'pad', 'reed', 'pluck', { tune: FIVE_DARK, figure: [0, 1, 2, 3], busy: 0.45, soft: { voice: 'shaker', at: [1, 3], loud: 0.24 }, drums: 'break' }),
  lions: style(36, 'mixolydian', 78, [0, 6, 3, 0, 0, 6, 3, 4], 'choir', 'brass', 'kalimba', { tune: FIVE_BRIGHT, figure: [0, 0.5, 1.5, 2, 3], busy: 0.4, soft: { voice: 'tom', at: [0, 2, 2.5], loud: 0.28 }, drums: 'tribal' }),
  hindu: style(38, 'lydian', 60, [0, 0, 4, 0, 5, 1, 4, 0], 'choir', 'sitar', 'harp', { tune: FIVE_BRIGHT, figure: [0, 1, 2, 3], busy: 0.35, drone: true, drums: 'tribal' }),
};
export const STYLE_NAMES = ['plain', ...THEMES] as const;

/** Numbers between 0 and 1 that are always the same for the same words. */
export const dice = (words: string): (() => number) => {
  let n = 2166136261;
  for (const c of words) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return () => {
    n = Math.imul(n ^ (n >>> 15), 2246822519) + 0x9e3779b9;
    return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
  };
};

/** The pitch of a note of the scale, where 7 is the home note again, one octave up. */
const degree = ({ root, scale }: Style, n: number): number => root + SCALES[scale][((n % 7) + 7) % 7]! + 12 * Math.floor(n / 7);
/** Moves a pitch by octaves until it is at or above `low`, and less than an octave above it. */
const fold = (pitch: number, low: number): number => low + ((((pitch - low) % 12) + 12) % 12);
/** The three notes of a bar's chord, as close as they can be to a place on the piano. That way each moves only a little to the next. */
const chordOf = (style: Style, bar: number, low: number): number[] => {
  const base = style.chords[bar % style.chords.length]!;
  return [0, 2, 4].map((n) => fold(degree(style, base + n), low)).sort((a, b) => a - b);
};

/** The rhythms that tunes are made of: where each note starts in the bar, and how long it is. */
const RHYTHMS: Record<3 | 4, [at: number, long: number][][]> = {
  4: [[[0, 2], [2, 2]], [[0, 1.5], [1.5, 0.5], [2, 2]], [[0, 1], [1, 1], [2, 2]], [[0, 3], [3, 1]], [[0.5, 0.5], [1, 1], [2, 1.5]], [[0, 0.5], [0.5, 0.5], [1, 1], [2, 1], [3, 1]], [[0, 1.5], [1.5, 1.5], [3, 1]]],
  3: [[[0, 2], [2, 1]], [[0, 1], [1, 1], [2, 1]], [[0, 3]], [[0, 1.5], [1.5, 0.5], [2, 1]], [[0, 1], [1, 2]]],
};

interface Step { at: number; long: number; pitch: number }

/**
 * Eight bars of tune. The first two bars come back in bars 3 and 7, which is what makes it a tune and not just some notes.
 * Whatever falls on a strong beat belongs to the chord, and the last note is home.
 */
const draft = (style: Style, words: string, low: number, quick: boolean): Step[][] => {
  const roll = dice(words);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(roll() * from.length)]!;
  const rhythms = RHYTHMS[style.beats].filter((r) => (quick ? r.length >= 3 || style.beats === 3 : style.busy > 0.4 || r.length < 4));
  // Every pitch the tune may use, from low to high, over an octave and a half.
  const ladder = Array.from({ length: 21 }, (_, n) => n).filter((n) => style.tune.includes(n % 7)).map((n) => degree(style, n)).map((p) => p + 12 * Math.round((low - style.root) / 12)).filter((p) => p >= low - 1 && p <= low + 18);
  const nearest = (pitch: number, among: number[]): number => among.reduce((best, p) => (Math.abs(p - pitch) < Math.abs(best - pitch) ? p : best));
  const inChord = (bar: number): number[] => {
    const chord = chordOf(style, bar, 0).map((p) => p % 12);
    const both = ladder.filter((p) => chord.includes(p % 12));
    return both.length > 0 ? both : ladder;
  };
  /** Two bars: rhythms, and how far up or down the ladder each note goes from the last. */
  const idea = () => [0, 1].map(() => pick(rhythms).map(([at, long]) => ({ at, long, move: pick([-2, -1, -1, 1, 1, 2, 0]) })));
  const [first, second] = [idea(), idea()];
  let now = nearest(low + 8, ladder);
  const start = now;
  const play = (bar: number, notes: ReturnType<typeof idea>[number]): Step[] => notes.map(({ at, long, move }) => {
    const i = ladder.indexOf(now);
    // It turns back before it runs off the end.
    const to = i + move < 0 || i + move >= ladder.length ? i - move : i + move;
    now = ladder[Math.min(ladder.length - 1, Math.max(0, to))]!;
    if (at === 0 || at === 2) now = nearest(now, inChord(bar));
    return { at, long, pitch: now };
  });
  const bars: Step[][] = [];
  for (const [bar, from] of [first, first, second, first].entries()) {
    if (bar !== 2) now = start;
    for (const half of [0, 1]) bars.push(play(bar * 2 + half, from[half]!));
  }
  const home = nearest(now, ladder.filter((p) => (p - style.root) % 12 === 0));
  // The last bar comes to rest, over whatever chord there is there.
  const end = nearest(home, inChord(7));
  bars[7] = [{ at: 0, long: style.beats, pitch: Math.abs(end - home) <= 2 ? home : end }];
  return bars;
};

/** Better for more notes and more rhythms, and worse for standing still or jumping about. */
const interest = (tune: Step[][]): number => {
  const pitches = tune.flat().map((s) => s.pitch);
  const moves = pitches.slice(1).map((p, i) => Math.abs(p - pitches[i]!));
  const spread = Math.max(...pitches) - Math.min(...pitches);
  return new Set(pitches).size + new Set(tune.map((bar) => bar.map((s) => s.at).join())).size
    - (18 * moves.filter((m) => m === 0).length) / moves.length - moves.filter((m) => m > 7).length * 2 + (spread >= 7 && spread <= 15 ? 3 : 0);
};

const written = new Map<string, Step[][]>();
/** A tune for a place. Twelve are written, and the best of them is kept. */
export const tuneFor = (style: Style, words: string, low: number, quick = false): Step[][] => {
  const key = `${words} ${low} ${quick} ${style.root} ${style.scale} ${style.beats} ${style.chords.join()} ${style.tune.join()} ${style.busy}`;
  const known = written.get(key);
  if (known) return known;
  const best = Array.from({ length: 12 }, (_, i) => draft(style, `${words} ${i}`, low, quick)).reduce((a, b) => (interest(b) > interest(a) ? b : a));
  // Enough for wherever the pilot has just been.
  if (written.size > 40) written.clear();
  written.set(key, best);
  return best;
};

/** Bars before the same shape comes round again. */
const ROUND = 40;
/** The style of a place: that of its theme, a little higher or lower than the next place with the same one. */
export const styleOf = (theme: Theme | undefined, words: string): Style => {
  const style = STYLES[theme ?? 'plain'];
  const roll = dice(`${words} style`);
  // The flute that somebody plays in Vrindavan is in D, and so is everything round it.
  const shift = theme === 'hindu' ? 0 : Math.floor(roll() * 6) - 2;
  return { ...style, root: style.root + shift, tempo: Math.round(style.tempo * (0.95 + roll() * 0.1)) };
};

const DRUMMING: Record<Style['drums'], Partial<Record<Drum, [at: number, loud: number][]>>> = {
  four: { kick: [[0, 1], [1, 0.95], [2, 1], [3, 0.95]], clap: [[1, 0.6], [3, 0.65]], hat: [[0.5, 0.55], [1.5, 0.55], [2.5, 0.55], [3.5, 0.6], [3.75, 0.3]] },
  break: { kick: [[0, 1], [1.75, 0.55], [2.5, 0.9]], snare: [[1, 0.85], [2.25, 0.25], [3, 0.9], [3.75, 0.3]], hat: [[0, 0.4], [0.5, 0.5], [1, 0.4], [1.5, 0.5], [2, 0.4], [2.5, 0.5], [3, 0.4], [3.5, 0.55]] },
  tribal: { kick: [[0, 1], [2, 0.9], [2.75, 0.5]], tom: [[0.75, 0.5], [1.5, 0.7], [3, 0.6], [3.5, 0.75]], shaker: [[0, 0.5], [0.5, 0.3], [1, 0.5], [1.5, 0.3], [2, 0.5], [2.5, 0.3], [3, 0.5], [3.5, 0.35]], clap: [[1, 0.4], [3, 0.5]] },
  gallop: { kick: [[0, 1], [0.75, 0.5], [2, 1], [2.75, 0.5]], snare: [[1, 0.75], [3, 0.8], [3.5, 0.3]], shaker: [[0, 0.5], [0.5, 0.35], [0.75, 0.35], [1, 0.5], [1.5, 0.35], [1.75, 0.35], [2, 0.5], [2.5, 0.35], [2.75, 0.35], [3, 0.5], [3.5, 0.35], [3.75, 0.35]] },
};

/** Drums for a bar of any length. Every eighth bar ends with something extra, so that you hear the corner coming. */
const drumsFor = (style: Style, bar: number, part: Part, level: number, per = 1): Note[] => {
  const notes: Note[] = [];
  for (const [voice, hits] of Object.entries(DRUMMING[style.drums]) as [Drum, [number, number][]][]) {
    for (let turn = 0; turn < per; turn++) for (const [at, loud] of hits) {
      const when = (at + turn * 4) / per;
      if (when < style.beats) notes.push({ at: when, voice, pitch: 60, length: 0.25, loud: loud * level, part });
    }
  }
  if (bar % 8 === 7) for (const [i, back] of [1, 0.75, 0.5, 0.25].entries()) notes.push({ at: style.beats - back, voice: style.drums === 'four' || style.drums === 'break' ? 'snare' : 'tom', pitch: 64 - i * 3, length: 0.25, loud: (0.4 + i * 0.12) * level, part });
  return notes;
};

/** One bar of the music of a place in space. It leaves gaps, because nobody wants a tune in their ear all day. */
export const spaceBar = (style: Style, words: string, bar: number): Note[] => {
  const notes: Note[] = [];
  const { beats, busy } = style;
  const [turn, at] = [Math.floor(bar / ROUND), bar % ROUND];
  const roll = dice(`${words} ${bar}`);
  const chord = chordOf(style, bar, 50);
  const push = (voice: Voice, when: number, pitch: number, length: number, loud: number, part: Part = 'calm'): void => { notes.push({ voice, at: when, pitch, length, loud, part }); };

  // A chord that spreads out, and a low note under it.
  for (const [i, pitch] of chord.entries()) push(style.pad, i * 0.06, pitch, beats * 1.08, 0.5);
  const low = fold(degree(style, style.chords[bar % style.chords.length]!), 34);
  if (style.drone) push('drone', 0, fold(style.root, 34), beats * 1.05, 0.55);
  else push('bass', 0, low, beats * 0.9, 0.34);

  // Four bars of nothing much, a tune, a rest, the tune again with something new, and a long rest.
  const playing = at >= 4 && at < 12 ? at - 4 : at >= 16 && at < 24 ? at - 16 : -1;
  const under = at >= 2 && at < 28;
  if (under) {
    const [first, ...rest] = chordOf(style, bar, 57);
    const up = [first!, ...rest, first! + 12];
    for (const [i, when] of style.figure.filter((w) => w < beats).entries()) {
      if (i > 0 && roll() > 0.35 + busy) continue;
      push(style.under, when, up[(i * (turn % 2 ? 1 : 2) + bar) % up.length]!, style.under === 'organ' ? 1.8 : 1.5, 0.3 + (i === 0 ? 0.08 : 0));
    }
    if (style.soft) for (const when of style.soft.at) if (when < beats) push(style.soft.voice, when, 57, 0.4, style.soft.loud);
  }
  if (playing >= 0) {
    // Two tunes for every place, and the first is played more often.
    const tune = tuneFor(style, `${words} ${turn % 3 === 2 ? 'other' : 'tune'}`, LEAD_FROM[style.lead] ?? 62);
    for (const step of tune[playing]!) push(style.lead, step.at, step.pitch, step.long * 0.96, 0.5);
    // The second time, another voice answers from far away.
    if (at >= 16 && playing % 2 === 1) for (const step of tune[playing]!.slice(-1)) push('glass', step.at + 0.5, step.pitch + 12, 2, 0.16);
  } else if (roll() < 0.3 * busy + 0.06) push(style.under === 'bass' ? 'bell' : style.under, Math.floor(roll() * beats), chord[Math.floor(roll() * 3)]! + 12, 2, 0.22);

  // Somebody is shooting. Everything under it is twice as fast.
  for (let i = 0; i < beats * 2; i++) push('bass', i / 2, i % 8 === 6 ? low + 7 : i % 4 === 3 ? low + 12 : low, 0.4, i % 2 ? 0.55 : 0.75, 'fight');
  notes.push(...drumsFor(style, bar, 'fight', 0.75, 2));
  for (let i = 0; i < beats; i++) push('arp', i + 0.5, chordOf(style, bar, 62)[(i * 2 + bar) % 3]!, 0.3, 0.26, 'fight');
  return notes;
};

/** Where the bottom of a tune is, for voices that do not sound right in the middle. */
const LEAD_FROM: Partial<Record<Tuned, number>> = { flute: 67, glass: 69, box: 67, bell: 67, brass: 55, reed: 60, choir: 60, kalimba: 64, lead: 62, arp: 64, sitar: 57 };

/** How a race sounds: the same people, in a great hurry. Three beats in a bar would trip them up, so they always have four. */
export const raceStyle = (theme: Theme | undefined, words: string, chase: boolean): Style => {
  const style = styleOf(theme, words);
  const roll = dice(`${words} race`);
  return { ...style, beats: 4, tempo: (chase ? 152 : 138) + Math.floor(roll() * 9), drums: chase ? 'break' : style.drums, busy: 0.7 };
};

/** One bar of a race. It has everything in it, and the player leaves out what it is not time for yet. */
export const raceBar = (style: Style, words: string, bar: number): Note[] => {
  const notes: Note[] = [];
  // Each chord lasts two bars at this speed.
  const slow = Math.floor(bar / 2);
  const push = (voice: Voice, at: number, pitch: number, length: number, loud: number, part: Part): void => { notes.push({ voice, at, pitch, length, loud, part }); };
  const low = fold(degree(style, style.chords[slow % style.chords.length]!), 33);
  const chord = chordOf(style, slow, 60);
  notes.push(...drumsFor(style, bar, 'beat', 1));
  const line = [[0, 0.75, 1.5, 2, 2.75, 3.5], [0.5, 1, 1.5, 2.5, 3, 3.5], [0, 0.5, 0.75, 1.5, 2, 2.5, 2.75, 3.5]][style.drums === 'four' ? 1 : style.drums === 'break' ? 0 : 2]!;
  for (const [i, at] of line.entries()) push('bass', at, i === line.length - 1 && bar % 2 === 1 ? low + 12 : low, 0.42, i === 0 ? 0.95 : 0.8, 'beat');
  // A run up and down the chord, on every quarter of a beat, that leans on some more than others.
  const run = [chord[0]!, chord[1]!, chord[2]!, chord[0]! + 12, chord[2]!, chord[1]!];
  for (let i = 0; i < 16; i++) if (i % 8 !== 5) push('arp', i / 4, run[(i + (bar % 4 === 3 ? 2 : 0)) % run.length]!, 0.22, i % 4 === 0 ? 0.46 : 0.32, 'drive');
  if (bar % 2 === 0) for (const pitch of chordOf(style, slow, 55)) push('pad', 0, pitch, 8.1, 0.34, 'drive');
  // The tune takes sixteen bars: once at half speed for two chords a phrase, so that it fits over them.
  const [half, inside] = [Math.floor((bar % 16) / 2), bar % 2];
  const lead: Tuned = style.lead === 'choir' || style.lead === 'glass' || style.lead === 'bell' ? 'lead' : style.lead;
  for (const step of tuneFor({ ...style, busy: 1 }, `${words} race`, LEAD_FROM[lead] ?? 62, true)[half]!) {
    const at = step.at * 2 - inside * 4;
    if (at < 0 || at >= 4) continue;
    push(lead, at, step.pitch, step.long * 1.9, 0.62, 'tune');
    if (lead !== 'lead') push('lead', at, step.pitch, step.long * 1.9, 0.2, 'tune');
  }
  return notes;
};
