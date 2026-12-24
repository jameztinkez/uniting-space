import { z } from 'zod';
import { GOOD_IDS, type Hold } from './goods';
import {
  FINERY_IDS, type FineryId, SHIP_SHAPE_IDS, type ShipShape, GEAR_IDS, type GearId, type Loadout, PAINTED, PARTS, PART_IDS, type PartId, SLOTS, powerSupply, powerUse, starterLoadout,
} from './parts';
import type { Errand } from './errands';
import type { PriceNote } from './prices';
import { type Escort, MOST_COMPANIONS, RANKS, type Score, noScore } from './escort';
import { EQUIPMENT, type Equipment, type Stockpile } from './race/equipment';
import type { RaceRecord } from './race/race';
import { SKIN_IDS, type SkinId } from './race/skins';
import type { Thread } from './stories';
import type { World } from './world';

/** What belongs to the player rather than to a place, so it comes along everywhere. */
export interface Pilot {
  credits: number;
  parts: PartId[];
  gear: GearId[];
  loadout: Loadout;
  /** Things there was only ever one of, which this pilot has. */
  taken: string[];
  /** Keys to ancient gates. */
  keys: { id: string; name: string }[];
  /** What each faction thinks of this pilot, for those with a reason to have changed their minds. */
  standing: Record<string, number>;
  /** What factions think of each other, for pairs this pilot has had a hand in. */
  relations: Record<string, number>;
  /** Word being carried from one faction to another. */
  errand: Errand | null;
  /** Ids of the factions this pilot has come across. */
  met: string[];
  /** Stories begun, by system and story. */
  stories: Record<string, Thread>;
  /** The story whose next step is on the screen. */
  following: string | null;
  /** Small talk already had, oldest first. */
  heard: string[];
  /** Things to wear that this pilot has won. */
  finery: FineryId[];
  /** Which parts of each conversation this pilot has had, for the journal. */
  notes: Record<string, string[]>;
  /** Shapes for the ship that this pilot has won. */
  shapes: ShipShape[];
  /** How each shape was painted when the pilot last flew it. */
  coats: Partial<Record<ShipShape, Partial<Loadout['colours']>>>;
  /** Companions hired, who only turn up for duels. */
  escort: Escort;
  /** How this pilot's duels have gone. */
  score: Score;
  /** What that has done to the scores of other pilots, by id. */
  rivals: Record<string, Score>;
  /** Seconds until this pilot may go back to each system that has thrown them out. */
  banished: Record<string, number>;
  /** True in the middle of a duel. Leaving the game then counts as a retreat. */
  duelling: boolean;
  /** Seconds flown so far. */
  clock: number;
  /** What stations paid when the pilot was last there. */
  prices: Record<string, PriceNote>;
  /** The best this pilot has done in each race, by id. */
  races: Record<string, RaceRecord>;
  /** Racing equipment kept for the chases. */
  stockpile: Stockpile;
  /** The kinds the pilot likes to take to a chase. Null until they have picked. */
  packing: Equipment[] | null;
  /** Skins for the racer won in stories, and the one in use. Those for winning races are worked out from `races`. */
  skins: SkinId[];
  skin: SkinId;
}

export const createPilot = (): Pilot => {
  const loadout = starterLoadout();
  return { credits: 500, parts: SLOTS.map((slot) => loadout.parts[slot]), gear: [], loadout, taken: [], keys: [], standing: {}, relations: {}, errand: null, met: [], stories: {}, following: null, heard: [], notes: {}, finery: [], shapes: [], coats: {}, escort: [], score: noScore(), rivals: {}, banished: {}, duelling: false, clock: 0, prices: {}, races: {}, stockpile: {}, packing: null, skins: [], skin: 'standard' };
};

const count = z.number().int().min(0).max(1e9);
const colour = z.string().regex(/^#[0-9a-f]{6}$/i);
const score = z.object({ wins: count, losses: count, retreats: count, points: z.number().int().min(-1e9).max(1e9) });
const progressFile = z.object({
  version: z.literal(1),
  system: z.string(),
  pilot: z.object({
    credits: count,
    parts: z.array(z.enum(PART_IDS)),
    gear: z.array(z.enum(GEAR_IDS)),
    loadout: z.object({
      parts: z.record(z.enum(SLOTS), z.enum(PART_IDS)),
      gear: z.array(z.enum(GEAR_IDS)),
      finery: z.array(z.enum(FINERY_IDS)).default([]),
      shape: z.enum(SHIP_SHAPE_IDS).default('standard'),
      colours: z.partialRecord(z.enum(PAINTED), colour),
    }),
    taken: z.array(z.string()).default([]),
    keys: z.array(z.object({ id: z.string(), name: z.string() })).default([]),
    standing: z.record(z.string(), z.number().min(-100).max(100)).default({}),
    relations: z.record(z.string(), z.number().min(-100).max(100)).default({}),
    errand: z.object({ kind: z.enum(['peace', 'rumour']), from: z.string(), to: z.string() }).nullable().default(null),
    met: z.array(z.string()).default([]),
    stories: z.record(z.string(), z.object({ step: z.string(), count, done: z.boolean() })).default({}),
    following: z.string().nullable().default(null),
    heard: z.array(z.string()).default([]),
    notes: z.record(z.string(), z.array(z.string()).max(24)).default({}),
    finery: z.array(z.enum(FINERY_IDS)).default([]),
    shapes: z.array(z.enum(SHIP_SHAPE_IDS)).default([]),
    coats: z.partialRecord(z.enum(SHIP_SHAPE_IDS), z.partialRecord(z.enum(PAINTED), colour)).default({}),
    escort: z.array(z.number().int().min(0).max(RANKS.length - 1)).max(MOST_COMPANIONS).default([]),
    score: score.default(noScore),
    rivals: z.record(z.string(), score).default({}),
    banished: z.record(z.string(), z.number().positive().max(3600)).default({}),
    duelling: z.boolean().default(false),
    clock: z.number().min(0).default(0),
    prices: z.record(z.string(), z.object({
      system: z.string(), planet: z.string().nullable(), station: z.string(), name: z.string(), at: count, pays: z.partialRecord(z.enum(GOOD_IDS), count),
    })).default({}),
    races: z.record(z.string(), z.object({ place: z.number().int().min(1).max(100), time: z.number().positive(), lap: z.number().positive() })).default({}),
    stockpile: z.partialRecord(z.enum(EQUIPMENT), z.number().int().min(0).max(3)).default({}),
    packing: z.array(z.enum(EQUIPMENT)).max(4).nullable().default(null),
    skins: z.array(z.enum(SKIN_IDS)).default([]),
    skin: z.enum(SKIN_IDS).default('standard'),
  }),
  hold: z.partialRecord(z.enum(GOOD_IDS), count),
  torpedoes: count,
  mines: count,
  /** The system chosen on the galaxy map. */
  bound: z.string().nullable().default(null),
  /** Ids of places found, by system. */
  found: z.record(z.string(), z.object({ charted: z.array(z.string()), detected: z.array(z.string()), named: z.array(z.string()).default([]) })),
});

/** Everything kept between visits. */
export interface Progress {
  version: 1;
  system: string;
  pilot: Pilot;
  hold: Hold;
  torpedoes: number;
  mines: number;
  bound: string | null;
  found: Record<string, { charted: string[]; detected: string[]; named: string[] }>;
}

/** `before` supplies the charts of systems not visited since. */
export const progressOf = (worlds: Iterable<World>, current: World, before: Progress | null, bound: string | null = null): Progress => ({
  version: 1,
  // Nobody wakes up on a planet: the next visit starts in the space above it.
  system: current.def.ground?.system ?? current.def.id,
  pilot: current.pilot,
  hold: current.hold,
  torpedoes: current.arms.torpedoes,
  mines: current.arms.mines,
  bound,
  found: { ...before?.found, ...Object.fromEntries([...worlds].map(({ def, places }) => [def.id, {
    charted: places.filter((p) => p.charted).map((p) => p.id),
    detected: places.filter((p) => p.detected).map((p) => p.id),
    named: places.filter((p) => p.named).map((p) => p.id),
  }])) },
});

/**
 * Reads saved progress, or returns null if it is missing or damaged. If the rules have changed since
 * and the ship could no longer fly, everything owned is kept and only what does not fit is taken off.
 */
export const parseProgress = (saved: unknown): Progress | null => {
  const read = progressFile.safeParse(saved);
  if (!read.success) return null;
  const { pilot } = read.data;
  const starter = starterLoadout();
  const owned = [...new Set([...SLOTS.map((slot) => starter.parts[slot]), ...pilot.parts])];
  const loadout: Loadout = {
    parts: { ...pilot.loadout.parts },
    gear: [...new Set(pilot.loadout.gear)].filter((id) => pilot.gear.includes(id)),
    finery: [...new Set(pilot.loadout.finery)].filter((id) => pilot.finery.includes(id)),
    shape: pilot.shapes.includes(pilot.loadout.shape) ? pilot.loadout.shape : starter.shape,
    colours: { ...starter.colours, ...pilot.loadout.colours },
  };
  for (const slot of SLOTS) {
    if (PARTS[loadout.parts[slot]].slot !== slot || !owned.includes(loadout.parts[slot])) loadout.parts[slot] = starter.parts[slot];
  }
  while (powerUse(loadout) > powerSupply(loadout) && loadout.gear.length > 0) loadout.gear.pop();
  if (powerUse(loadout) > powerSupply(loadout)) loadout.parts = { ...starter.parts, engine: loadout.parts.engine };
  return { ...read.data, pilot: { ...pilot, parts: owned, loadout } };
};

/** Puts what was found before back on the charts. */
export const restoreFound = (world: World, progress: Progress): void => {
  const found = progress.found[world.def.id];
  if (!found) return;
  for (const p of world.places) {
    p.charted = found.charted.includes(p.id);
    p.detected = found.detected.includes(p.id);
    p.named = found.named.includes(p.id);
  }
};
