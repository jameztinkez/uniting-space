import type { ShipStats } from './ship';

/** Everything that can sit in a hold. Each takes one unit of room. `value` is the usual price in credits. */
export const GOODS = {
  iron: { name: 'Iron', group: 'Metal', value: 14 },
  titanium: { name: 'Titanium', group: 'Metal', value: 38 },
  silicates: { name: 'Silicates', group: 'Mineral', value: 11 },
  crystals: { name: 'Crystals', group: 'Mineral', value: 55 },
  water: { name: 'Water', group: 'Mineral', value: 12 },
  hydrogen: { name: 'Hydrogen', group: 'Gas', value: 13 },
  helium: { name: 'Helium-3', group: 'Gas', value: 34 },
  food: { name: 'Food', group: 'Supplies', value: 20 },
  medicine: { name: 'Medicine', group: 'Supplies', value: 52 },
  machinery: { name: 'Machinery', group: 'Supplies', value: 70 },
  electronics: { name: 'Electronics', group: 'Supplies', value: 95 },
  scrap: { name: 'Scrap', group: 'Salvage', value: 9 },
  alloys: { name: 'Alloys', group: 'Salvage', value: 42 },
  relics: { name: 'Relics', group: 'Salvage', value: 160 },
} as const;

export type GoodId = keyof typeof GOODS;
export const GOOD_IDS = Object.keys(GOODS) as [GoodId, ...GoodId[]];

export type Hold = Partial<Record<GoodId, number>>;

export const holdUsed = (hold: Hold): number => Object.values(hold).reduce((sum, n) => sum + n, 0);

export const holdSpace = (hold: Hold, stats: Pick<ShipStats, 'holdSize'>): number =>
  Math.max(0, stats.holdSize - holdUsed(hold));

/** Adds goods, or removes them if `count` is negative. */
export const adjustHold = (hold: Hold, good: GoodId, count: number): void => {
  const left = (hold[good] ?? 0) + count;
  if (left > 0) hold[good] = left;
  else delete hold[good];
};

/** Picks from a list where the first is common and the rest share what is left. `roll` runs from 0 to 1. */
export const pickYield = (yields: readonly GoodId[], roll: number): GoodId => {
  const common = 0.6;
  if (roll < common || yields.length === 1) return yields[0]!;
  const rest = yields.slice(1);
  return rest[Math.min(rest.length - 1, Math.floor(((roll - common) / (1 - common)) * rest.length))]!;
};
