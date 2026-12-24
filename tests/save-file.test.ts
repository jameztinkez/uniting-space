import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { createPilot, progressOf } from '../src/sim/pilot';
import { readSaveFile, saveFileName, writeSaveFile } from '../src/sim/save-file';
import { createUniverse } from '../src/sim/travel';

const NOW = new Date('2026-12-23T19:05:00Z');
const systems = loadSystems();

/** A pilot with something in every pocket. */
const played = () => {
  const universe = createUniverse(systems, 'first-light', null, [], () => 0.5);
  const world = universe.current;
  world.pilot.credits = 41_250;
  world.pilot.stories['first-light/the-wrong-map'] = { step: 'own', count: 2, done: false };
  world.pilot.finery.push('peacock-feather');
  world.pilot.loadout.finery.push('peacock-feather');
  world.pilot.prices['first-light/haven'] = { system: 'first-light', planet: null, station: 'haven', name: 'Café “Ünïté” 🚀', at: 12, pays: { water: 9 } };
  world.hold = { water: 4, crystals: 2 };
  world.arms.torpedoes = 3;
  world.places[1]!.charted = true;
  const progress = progressOf([world], world, null, 'leo');
  // Courses are only for systems the pilot has been to.
  progress.found.leo = { charted: [], detected: [], named: [] };
  return progress;
};
const plain = (x: unknown): unknown => JSON.parse(JSON.stringify(x));

describe('saved game files', () => {
  it('gives back exactly the game that was saved', () => {
    const before = played();
    const { progress, saved } = readSaveFile(writeSaveFile(before, NOW));
    expect(plain(progress)).toEqual(plain(before));
    expect(saved).toEqual(NOW);
  });

  it('can be flown on from', () => {
    const { progress } = readSaveFile(writeSaveFile(played(), NOW));
    const { current, bound } = createUniverse(systems, 'first-light', progress, [], () => 0.5);
    expect(current.def.id).toBe('first-light');
    expect(current.pilot.credits).toBe(41_250);
    expect(current.hold).toEqual({ water: 4, crystals: 2 });
    expect(current.arms.torpedoes).toBe(3);
    expect(current.pilot.loadout.finery).toContain('peacock-feather');
    expect(current.places[1]!.charted).toBe(true);
    expect(bound).toBe('leo');
  });

  it('starts at home if the system is not in this game', () => {
    const { progress } = readSaveFile(writeSaveFile({ ...played(), system: 'somebody-elses' }, NOW));
    expect(createUniverse(systems, 'first-light', progress, [], () => 0.5).current.def.id).toBe('first-light');
  });

  it('is JSON with the progress encoded', () => {
    const file = JSON.parse(writeSaveFile(played(), NOW));
    expect(file).toMatchObject({ game: 'Uniting Space', format: 1, saved: NOW.toISOString() });
    expect(file.progress).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it('says so when a file is something else', () => {
    for (const text of ['', 'hello', 'null', '7', '[]', '{}', '"Uniting Space"', JSON.stringify(systems[0])]) {
      expect(() => readSaveFile(text), text.slice(0, 20)).toThrow('That is not a saved game');
    }
  });

  it('says so when a file is damaged', () => {
    const text = writeSaveFile(played(), NOW);
    const file = JSON.parse(text);
    const inside = (progress: unknown): string => JSON.stringify({ ...file, progress: btoa(JSON.stringify(progress)) });
    for (const bad of [
      JSON.stringify({ ...file, progress: file.progress.slice(0, 400) }),
      JSON.stringify({ ...file, progress: `!${file.progress}` }),
      JSON.stringify({ ...file, progress: undefined }),
      JSON.stringify({ ...file, saved: 'yesterday' }),
      inside(null), inside({}), inside({ version: 1, system: 'first-light' }),
      inside({ ...progressOf([], createUniverse(systems, 'first-light').current, null), pilot: { ...createPilot(), credits: 'lots' } }),
    ]) expect(() => readSaveFile(bad)).toThrow('damaged');
    expect(() => readSaveFile(text.slice(0, 300))).toThrow('not a saved game');
  });

  it('will not read a file from a newer version', () => {
    const file = JSON.parse(writeSaveFile(played(), NOW));
    expect(() => readSaveFile(JSON.stringify({ ...file, format: 2 }))).toThrow('newer version');
  });

  it('names files by date and system', () => {
    const now = new Date(2026, 11, 3, 9, 5);
    expect(saveFileName(played(), now)).toBe('uniting-space-2026-12-03-0905-first-light.json');
    expect(saveFileName({ ...played(), system: '../x y' }, now)).toBe('uniting-space-2026-12-03-0905-xy.json');
  });
});
