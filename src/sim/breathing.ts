/** Ways to breathe while being still. No part of any of them is shorter than four seconds, so nobody has to rush. */

type Part = 'in' | 'hold' | 'out' | 'rest';
interface Turn { part: Part; seconds: number; says: string }
interface Technique {
  name: string;
  /** What to do, for pilots who have not started yet. */
  how: string;
  /** Once all the way through. */
  turns: Turn[];
}

const SAYS: Record<Part, string> = { in: 'Breathe in', hold: 'Hold', out: 'Breathe out', rest: 'Rest' };
const PARTS: Part[] = ['in', 'hold', 'out', 'rest'];

/** One breath, as the seconds for in, hold, out and rest. A part of no seconds is left out. */
const breath = (seconds: number[], says: Partial<Record<Part, string>> = {}): Turn[] =>
  PARTS.flatMap((part, i) => (seconds[i] ? [{ part, seconds: seconds[i], says: says[part] ?? SAYS[part] }] : []));

const technique = (name: string, seconds: number[], says: Partial<Record<Part, string>> = {}, how?: string): Technique => {
  const turns = breath(seconds, says);
  return { name, turns, how: how ?? turns.map((t) => `${t.part} for ${t.seconds}`).join(', ') };
};

export const TECHNIQUES = {
  box: technique('Box breathing', [4, 4, 4, 4]),
  'four-seven-eight': technique('4-7-8 breathing', [4, 7, 8, 0]),
  'seven-eleven': technique('7-11 breathing', [7, 0, 11, 0]),
  'slow-box': technique('Slow box breathing', [5, 5, 5, 5]),
  triangle: technique('Triangle breathing', [5, 5, 5, 0]),
  even: technique('Even breathing', [4, 0, 4, 0]),
  heart: technique('Heart breathing', [5, 0, 5, 0]),
  circle: technique('Circle breathing', [6, 0, 6, 0], {}, 'in for 6, out for 6, with no gap between'),
  candle: technique('Flower and candle', [4, 0, 6, 0], { in: 'Smell the flower', out: 'Blow out the candle' }, 'in for 4 to smell the flower, out for 6 to blow out the candle'),
  sip: technique('A slow sip', [4, 4, 6, 0], { in: 'Breathe in the steam', out: 'Blow it cool' }),
  humming: technique('Humming breath', [4, 0, 8, 0], { out: 'Hum it out' }, 'in for 4, then hum it out for 8'),
  listening: technique('Listening breath', [4, 0, 4, 4], { rest: 'Listen' }, 'in for 4, out for 4, then listen for 4'),
  slowing: { name: 'Slowing down', how: 'in for 4, and out a little longer each time', turns: [4, 5, 6, 7, 8].flatMap((out) => breath([4, 0, out, 0])) },
  growing: { name: 'Growing breath', how: 'in and out, a little longer each time', turns: [4, 5, 6, 7].flatMap((long) => breath([long, 0, long, 0])) },
} satisfies Record<string, Technique>;
export type TechniqueId = keyof typeof TECHNIQUES;
export const TECHNIQUE_IDS = Object.keys(TECHNIQUES) as [TechniqueId, ...TechniqueId[]];

/** Seconds to get comfortable before the first breath. */
export const SETTLE = 4;

const onceThrough = (id: TechniqueId): number => TECHNIQUES[id].turns.reduce((sum, t) => sum + t.seconds, 0);

/** How long to breathe for, so that it never stops half way through a breath. */
export const breathingTime = (id: TechniqueId, atLeast: number): number => Math.max(1, Math.ceil(atLeast / onceThrough(id))) * onceThrough(id);

export interface Moment {
  /** Which turn this is, counting from 0. It is -1 while the pilot gets comfortable. */
  turn: number;
  part: Part;
  says: string;
  /** Counts up from 1 to the length of the turn, or null while the pilot gets comfortable. */
  count: number | null;
  /** How full of air to be, from 0 to 1. */
  full: number;
  breath: number;
  breaths: number;
}

const smooth = (x: number): number => x * x * (3 - 2 * x);

/** What to do after being still for some seconds. Null once it is all over. */
export const momentAt = (id: TechniqueId, atLeast: number, still: number): Moment | null => {
  const { turns } = TECHNIQUES[id];
  const times = breathingTime(id, atLeast) / onceThrough(id);
  const each = turns.filter((t) => t.part === 'in').length;
  const breaths = each * times;
  let left = still - SETTLE;
  if (left < 0) return { turn: -1, part: 'rest', says: 'Get comfortable', count: null, full: 0, breath: 0, breaths };
  let breath = 0;
  for (let i = 0; i < turns.length * times; i++) {
    const { part, seconds, says } = turns[i % turns.length]!;
    if (part === 'in') breath += 1;
    if (left < seconds) {
      const through = smooth(left / seconds);
      return { turn: i, part, says, count: Math.floor(left) + 1, full: part === 'in' ? through : part === 'hold' ? 1 : part === 'out' ? 1 - through : 0, breath, breaths };
    }
    left -= seconds;
  }
  return null;
};
