import { GOOD_IDS, type GoodId } from './goods';
import { sellPrice } from './market';
import type { World } from './world';

/** What a station paid for everything when the pilot was last there. */
export interface PriceNote {
  system: string;
  /** The planet it is on, or null for one in space. */
  planet: string | null;
  station: string;
  name: string;
  /** Seconds this pilot had flown at the time. */
  at: number;
  pays: Partial<Record<GoodId, number>>;
}

const keyOf = (n: Pick<PriceNote, 'system' | 'planet' | 'station'>): string => [n.system, n.planet, n.station].filter(Boolean).join('/');

/** Writes down the prices at the station the ship is docked at. */
export const notePrices = (world: World): void => {
  const { docked, def, pilot } = world;
  if (!docked) return;
  const note: PriceNote = {
    system: def.ground?.system ?? def.id, planet: def.ground?.planet ?? null, station: docked.id, name: docked.name, at: Math.round(pilot.clock),
    pays: Object.fromEntries(GOOD_IDS.map((good) => [good, sellPrice(world, docked.id, good)])),
  };
  pilot.prices[keyOf(note)] = note;
};

export interface Buyer extends PriceNote {
  price: number;
  /** Seconds of flying since the pilot saw this price. */
  age: number;
}

/** Stations the pilot has been to and what they paid for something, best first. */
export const buyersOf = ({ pilot }: World, good: GoodId): Buyer[] =>
  Object.values(pilot.prices)
    .flatMap((note) => (note.pays[good] === undefined ? [] : [{ ...note, price: note.pays[good], age: Math.max(0, pilot.clock - note.at) }]))
    .sort((a, b) => b.price - a.price || a.age - b.age);
