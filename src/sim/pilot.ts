import { z } from 'zod';
import { GOOD_IDS, type Hold, holdUsed } from './goods';
import {
  GEAR_IDS, type GearId, type Loadout, PAINTED, PARTS, PART_IDS, type PartId, SLOTS, powerSupply, powerUse, starterLoadout, statsFor,
} from './parts';
import type { World } from './world';

/** What belongs to the player rather than to a place, so it comes along everywhere. */
export interface Pilot {
  credits: number;
  parts: PartId[];
  gear: GearId[];
  loadout: Loadout;
}

export const createPilot = (): Pilot => {
  const loadout = starterLoadout();
  return { credits: 500, parts: SLOTS.map((slot) => loadout.parts[slot]), gear: [], loadout };
};

const count = z.number().int().min(0).max(1e9);
const colour = z.string().regex(/^#[0-9a-f]{6}$/i);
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
      colours: z.partialRecord(z.enum(PAINTED), colour),
    }),
  }),
  hold: z.partialRecord(z.enum(GOOD_IDS), count),
  torpedoes: count,
  mines: count,
  /** Ids of places found, by system. */
  found: z.record(z.string(), z.object({ charted: z.array(z.string()), detected: z.array(z.string()) })),
});

/** Everything kept between visits. */
export interface Progress {
  version: 1;
  system: string;
  pilot: Pilot;
  hold: Hold;
  torpedoes: number;
  mines: number;
  found: Record<string, { charted: string[]; detected: string[] }>;
}

/** `before` supplies the charts of systems not visited since. */
export const progressOf = (worlds: Iterable<World>, current: World, before: Progress | null): Progress => ({
  version: 1,
  system: current.def.id,
  pilot: current.pilot,
  hold: current.hold,
  torpedoes: current.arms.torpedoes,
  mines: current.arms.mines,
  found: { ...before?.found, ...Object.fromEntries([...worlds].map(({ def, places }) => [def.id, {
    charted: places.filter((p) => p.charted).map((p) => p.id),
    detected: places.filter((p) => p.detected).map((p) => p.id),
  }])) },
});

/** Reads saved progress, or returns null if it is missing, damaged or describes a ship that could not fly. */
export const parseProgress = (saved: unknown): Progress | null => {
  const read = progressFile.safeParse(saved);
  if (!read.success) return null;
  const { pilot, hold } = read.data;
  const loadout: Loadout = { ...pilot.loadout, colours: { ...starterLoadout().colours, ...pilot.loadout.colours } };
  const sound =
    SLOTS.every((slot) => PARTS[loadout.parts[slot]].slot === slot && pilot.parts.includes(loadout.parts[slot])) &&
    loadout.gear.every((id) => pilot.gear.includes(id)) &&
    new Set(loadout.gear).size === loadout.gear.length &&
    powerUse(loadout) <= powerSupply(loadout) &&
    holdUsed(hold) <= statsFor(loadout).holdSize;
  return sound ? { ...read.data, pilot: { ...pilot, loadout } } : null;
};

/** Puts what was found before back on the charts. */
export const restoreFound = (world: World, progress: Progress): void => {
  const found = progress.found[world.def.id];
  if (!found) return;
  for (const p of world.places) {
    p.charted = found.charted.includes(p.id);
    p.detected = found.detected.includes(p.id);
  }
};
