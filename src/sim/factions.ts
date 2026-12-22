import type { FactionDef } from './system';
import type { World, WorldEvent } from './world';

/** What a faction thinks of the pilot, from worst to best. */
export const LEVELS = ['hostile', 'wary', 'neutral', 'friendly', 'allied'] as const;
export type Level = (typeof LEVELS)[number];

/** Standing runs from -100 to 100. Each level starts here. */
const FROM: Record<Level, number> = { hostile: -100, wary: -40, neutral: -10, friendly: 25, allied: 60 };

export const PROVOKED = -8;
export const KILLED = -12;
export const GUN_SHOT_OFF = -4;
/** What the rivals of a faction think of whoever does it harm, as a share of what it loses. */
const RIVAL_SHARE = -0.3;
/** Standing earned for each unit traded, which goes no further than this. */
const TRADE = 0.05;
const TRADE_LIMIT = 45;
/** Credits to win back a point of standing. Criminals charge more for their forgiveness. */
const [POINT_PRICE, OUTLAW_PRICE] = [40, 160];

export const levelAt = (standing: number): Level => [...LEVELS].reverse().find((level) => standing >= FROM[level]) ?? 'hostile';

/** Its name as it reads in the middle of a sentence. */
export const called = ({ name }: FactionDef): string => (/^The /.test(name) ? name.replace('The', 'the') : `the ${name}`);

export const factionOf = (world: World, id: string | null | undefined): FactionDef | null => world.def.factions.find((f) => f.id === id) ?? null;

export const standingWith = (world: World, faction: FactionDef): number => world.pilot.standing[faction.id] ?? faction.starts;

export const levelWith = (world: World, faction: FactionDef): Level => levelAt(standingWith(world, faction));

/** True for people who are after everybody until they are given a reason not to be. */
export const isOutlaw = (faction: FactionDef | null): boolean => !faction || levelAt(faction.starts) === 'hostile';

export const areRivals = (a: FactionDef | null, b: FactionDef | null): boolean =>
  Boolean(a && b && a !== b && (a.rivals.includes(b.id) || b.rivals.includes(a.id)));

export const changeStanding = (world: World, faction: FactionDef, by: number, events: WorldEvent[]): void => {
  const before = standingWith(world, faction);
  const after = Math.max(-100, Math.min(100, before + by));
  world.pilot.standing[faction.id] = after;
  if (levelAt(after) !== levelAt(before)) events.push({ type: 'standing', faction, level: levelAt(after), better: after > before });
};

/** The pilot has hurt a faction. Its rivals enjoy that. */
export const wrong = (world: World, faction: FactionDef | null, by: number, events: WorldEvent[]): void => {
  if (!faction) return;
  changeStanding(world, faction, by, events);
  for (const other of world.def.factions) if (areRivals(faction, other)) changeStanding(world, other, by * RIVAL_SHARE, events);
};

/** Trade makes friends, up to a point. */
export const thankForTrade = (world: World, faction: FactionDef | null, units: number): void => {
  if (!faction) return;
  const now = standingWith(world, faction);
  if (now < TRADE_LIMIT) world.pilot.standing[faction.id] = Math.min(TRADE_LIMIT, now + units * TRADE);
};

/** Who runs a station, if anyone does. */
export const ownerOf = (world: World, station: string): FactionDef | null =>
  factionOf(world, world.def.stations.find((s) => s.id === station)?.faction);

/** What it costs to be left alone by a faction again. Zero if it is not hostile. */
export const fineFor = (world: World, faction: FactionDef): number => {
  const owed = FROM.wary - standingWith(world, faction);
  return owed <= 0 ? 0 : Math.ceil(owed) * (isOutlaw(faction) ? OUTLAW_PRICE : POINT_PRICE);
};

/** Pays the fine, if the pilot can. */
export const payFine = (world: World, faction: FactionDef, events: WorldEvent[] = []): boolean => {
  const fine = fineFor(world, faction);
  if (fine === 0 || world.pilot.credits < fine) return false;
  world.pilot.credits -= fine;
  // A little to spare, so that one stray shot does not undo it.
  changeStanding(world, faction, FROM.wary + 5 - standingWith(world, faction), events);
  for (const raider of world.raiders) if (raider.faction === faction.id) raider.angry = false;
  for (const freighter of world.freighters) if (freighter.faction === faction.id) freighter.angry = false;
  return true;
};

/** The station's cut on goods, and what is taken off the price of ship parts. */
export const TERMS: Record<Level, { cut: number; off: number }> = {
  hostile: { cut: 0.09, off: 0 }, wary: { cut: 0.07, off: 0 }, neutral: { cut: 0.05, off: 0 }, friendly: { cut: 0.03, off: 0.05 }, allied: { cut: 0.01, off: 0.12 },
};

export const termsAt = (world: World, station: string | undefined): { cut: number; off: number } => {
  const owner = station === undefined ? null : ownerOf(world, station);
  return TERMS[owner ? levelWith(world, owner) : 'neutral'];
};

/** True if whoever flies for this faction shoots at the pilot on sight. */
export const isAgainst = (world: World, { faction, angry }: { faction: string | null; angry: boolean }): boolean => {
  const def = factionOf(world, faction);
  return angry || !def || levelWith(world, def) === 'hostile';
};
