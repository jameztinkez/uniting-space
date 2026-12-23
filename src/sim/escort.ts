import type { World } from './world';

/** What a companion can be, from newly hired to the best there is. */
export const RANKS = [
  { name: 'Rookie', strength: 2, shield: 70, hull: 100, damage: 7 },
  { name: 'Veteran', strength: 3, shield: 110, hull: 150, damage: 10 },
  { name: 'Ace', strength: 5, shield: 170, hull: 220, damage: 15 },
] as const;
/** The ranks of the companions in an escort, as places in `RANKS`. */
export type Escort = number[];

export const MOST_COMPANIONS = 4;
export const HIRE_PRICE = 400;
/** What it costs to train a companion out of each rank. */
const TRAIN_PRICE = [600, 1400];

export interface Score {
  wins: number;
  losses: number;
  retreats: number;
  points: number;
}
export const noScore = (): Score => ({ wins: 0, losses: 0, retreats: 0, points: 0 });

export const strengthOfEscort = (escort: Escort): number => escort.reduce((sum, rank) => sum + RANKS[rank]!.strength, 0);

export const hireProblem = ({ pilot }: World): string | null =>
  pilot.escort.length >= MOST_COMPANIONS ? 'Your escort is full' : pilot.credits < HIRE_PRICE ? 'Not enough credits' : null;

export const hire = (world: World): boolean => {
  if (hireProblem(world)) return false;
  world.pilot.credits -= HIRE_PRICE;
  world.pilot.escort.push(0);
  return true;
};

/** Null once there is nothing left to teach them. */
export const trainPrice = (rank: number): number | null => TRAIN_PRICE[rank] ?? null;

export const trainProblem = ({ pilot }: World, index: number): string | null => {
  const price = trainPrice(pilot.escort[index]!);
  return price === null ? 'Nothing left to learn' : pilot.credits < price ? 'Not enough credits' : null;
};

export const train = (world: World, index: number): boolean => {
  if (world.pilot.escort[index] === undefined || trainProblem(world, index)) return false;
  world.pilot.credits -= trainPrice(world.pilot.escort[index]!)!;
  world.pilot.escort[index]! += 1;
  return true;
};
