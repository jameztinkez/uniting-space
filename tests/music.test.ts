import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { type Note, STYLES, STYLE_NAMES, TUNED, raceBar, raceStyle, spaceBar, styleOf, tuneFor } from '../src/audio/score';
import { RACES } from '../src/sim/race/events';

const SCALE = { major: [0, 2, 4, 5, 7, 9, 11], lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10], dorian: [0, 2, 3, 5, 7, 9, 10], minor: [0, 2, 3, 5, 7, 8, 10], harmonic: [0, 2, 3, 5, 7, 8, 11], desert: [0, 1, 4, 5, 7, 8, 10] };
const isTuned = (n: Note): boolean => (TUNED as readonly string[]).includes(n.voice);
const theme = (name: (typeof STYLE_NAMES)[number]) => (name === 'plain' ? undefined : name);

describe.each(STYLE_NAMES)('the music of %s places', (name) => {
  const calm = styleOf(theme(name), 'here');
  const race = raceStyle(theme(name), 'here', false);
  const [space, laps] = [Array.from({ length: 80 }, (_, bar) => spaceBar(calm, 'here', bar)), Array.from({ length: 32 }, (_, bar) => raceBar(race, 'here', bar))];

  it('stays in its scale', () => {
    for (const [style, bars] of [[calm, space], [race, laps]] as const) for (const n of bars.flat().filter(isTuned)) {
      // A bass may jump to the fifth above it, which can be just outside.
      if (n.voice === 'bass') continue;
      expect(SCALE[style.scale], `${n.voice} ${n.pitch}`).toContain((((n.pitch - style.root) % 12) + 12) % 12);
    }
  });

  it('keeps inside the bar, and within reach of ears and phones', () => {
    for (const [style, bars, most] of [[calm, space, 8], [race, laps, 30]] as const) for (const bar of bars) {
      for (const n of bar) {
        expect(n.at).toBeGreaterThanOrEqual(0);
        expect(n.at).toBeLessThan(style.beats);
        expect(n.loud).toBeGreaterThan(0);
        expect(n.loud).toBeLessThanOrEqual(1);
        if (isTuned(n)) expect(n.pitch).toBeGreaterThanOrEqual(31);
        expect(n.pitch).toBeLessThanOrEqual(98);
      }
      const heard = bar.filter((n) => n.part !== 'fight');
      expect(heard.length / ((style.beats * 60) / style.tempo)).toBeLessThan(most);
    }
  });

  it('puts the tune on notes of the chord where it counts, and ends at home or next door', () => {
    for (const words of ['one', 'two', 'three', 'four']) {
      const tune = tuneFor(calm, words, 62);
      expect(tune).toHaveLength(8);
      for (const [bar, steps] of tune.slice(0, 7).entries()) {
        const base = calm.chords[bar]!;
        const chord = [0, 2, 4].map((n) => SCALE[calm.scale][(base + n) % 7]!);
        const strong = steps.find((s) => s.at === 0);
        // A tune of only five notes has no note at all for some chords.
        if (strong && calm.tune.some((n) => chord.includes(SCALE[calm.scale][n]!))) expect(chord).toContain((((strong.pitch - calm.root) % 12) + 12) % 12);
      }
      // The first idea comes back.
      expect(tune[2]!.map((s) => s.at)).toEqual(tune[0]!.map((s) => s.at));
      expect(tune[6]!.map((s) => s.at)).toEqual(tune[0]!.map((s) => s.at));
      const spread = tune.flat().map((s) => s.pitch);
      expect(Math.max(...spread) - Math.min(...spread)).toBeGreaterThanOrEqual(4);
      expect(Math.max(...spread) - Math.min(...spread)).toBeLessThanOrEqual(19);
    }
  });

  it('leaves the pilot in peace for at least a third of the time', () => {
    const lead = STYLES[name].lead;
    const quiet = space.slice(0, 40).filter((bar) => bar.filter((n) => n.voice === lead && n.loud === 0.5 && n.part === 'calm').length === 0).length;
    expect(quiet).toBeGreaterThanOrEqual(14);
  });
});

it('is always the same in the same place, and never the same in two', () => {
  const systems = loadSystems();
  const heard = systems.map((s) => JSON.stringify([4, 5, 6, 7, 8].map((bar) => spaceBar(styleOf(s.theme, s.id), s.id, bar))));
  expect(new Set(heard).size).toBe(systems.length);
  expect(JSON.stringify([4, 5, 6, 7, 8].map((bar) => spaceBar(styleOf(systems[0]!.theme, systems[0]!.id), systems[0]!.id, bar)))).toBe(heard[0]);
  const races = RACES.map((r) => JSON.stringify([0, 1, 2, 3].map((bar) => raceBar(raceStyle(undefined, r.id, false), r.id, bar))));
  expect(new Set(races).size).toBe(RACES.length);
});
