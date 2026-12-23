import { factionsIn, levelWith } from './factions';
import { type Level, levelAt } from './standing';
import type { FactionDef, SystemDef } from './system';
import type { World, WorldEvent } from './world';

/** What two factions think of each other, from -100 to 100, before a pilot has anything to do with it. */
const [AT_WAR, ON_GOOD_TERMS] = [-60, 45];

/** What the pilot changes by carrying word between factions, and by the company they keep. */
export const PEACE = 25;
export const RUMOUR = -30;
const BLAME = 0.25;
const COMMON_ENEMY = 1;

export const pairOf = (a: string, b: string): string => [a, b].sort().join('|');

const feelings = new WeakMap<SystemDef[], Map<string, number>>();

/** How every pair of factions starts out, as any system file that knows them says. */
const startsIn = (network: SystemDef[]): Map<string, number> => {
  let known = feelings.get(network);
  if (known) return known;
  known = new Map();
  for (const { factions } of network) {
    for (const { id, rivals, friends, abroad } of factions) {
      const add = (other: string, feeling: number): void => void (known!.has(pairOf(id, other)) || known!.set(pairOf(id, other), feeling));
      for (const other of rivals) add(other, AT_WAR);
      for (const other of friends) add(other, ON_GOOD_TERMS);
      for (const { faction, feeling } of abroad) add(faction, feeling);
    }
  }
  feelings.set(network, known);
  return known;
};

const isOutlaw = (f: FactionDef): boolean => levelAt(f.starts) === 'hostile';

export const relationBetween = (world: World, a: FactionDef, b: FactionDef): number => {
  const pair = pairOf(a.id, b.id);
  // Honest folk have no time for outlaws, wherever they come from.
  return world.pilot.relations[pair] ?? startsIn(world.network).get(pair) ?? (isOutlaw(a) !== isOutlaw(b) ? AT_WAR : 0);
};

export const relationLevel = (world: World, a: FactionDef, b: FactionDef): Level => levelAt(relationBetween(world, a, b));

export const areRivals = (world: World, a: FactionDef | null, b: FactionDef | null): boolean =>
  Boolean(a && b && a.id !== b.id && relationLevel(world, a, b) === 'hostile');

export const areFriends = (world: World, a: FactionDef | null, b: FactionDef | null): boolean =>
  Boolean(a && b && a.id !== b.id && ['friendly', 'allied'].includes(relationLevel(world, a, b)));

/** Every faction the pilot has come across. */
export const metBy = (world: World): FactionDef[] => {
  const all = new Map(world.network.flatMap((s) => s.factions).map((f) => [f.id, f]));
  return world.pilot.met.flatMap((id) => all.get(id) ?? []);
};

/** Changes what two factions think of each other. This lasts, in every system. */
export const changeRelation = (world: World, a: FactionDef, b: FactionDef, by: number, events: WorldEvent[]): void => {
  if (a.id === b.id) return;
  const before = relationBetween(world, a, b);
  const after = Math.max(-100, Math.min(100, before + by));
  world.pilot.relations[pairOf(a.id, b.id)] = after;
  if (levelAt(after) !== levelAt(before)) events.push({ type: 'relation', between: [a, b], level: levelAt(after), better: after > before });
};

/**
 * What a pilot does, their friends are blamed for: shooting down somebody's ships turns them against whoever the pilot
 * is close to. Friends who hate the same people are drawn together by it.
 */
export const shareBlame = (world: World, faction: FactionDef, by: number, events: WorldEvent[]): void => {
  const close = factionsIn(world).filter((f) => f.id !== faction.id && ['friendly', 'allied'].includes(levelWith(world, f)));
  for (const friend of close) if (!areRivals(world, friend, faction)) changeRelation(world, friend, faction, by * BLAME, events);
  const glad = close.filter((f) => areRivals(world, f, faction));
  glad.forEach((a, i) => { for (const b of glad.slice(i + 1)) changeRelation(world, a, b, COMMON_ENEMY, events); });
};
