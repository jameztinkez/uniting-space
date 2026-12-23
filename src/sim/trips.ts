import { distance } from './math';
import { type Universe, exitOf, isBanished, setCourse, systemNow } from './travel';
import { type Place, knownPlaces } from './world';

/** A flight to a station anywhere in the network, through as many wormholes and clouds as it takes. */
export interface Trip {
  system: string;
  /** The planet the station is on, or null for one in space. */
  planet: string | null;
  station: string;
  name: string;
}

/** Why the autopilot cannot go there, or null if it can. */
export const tripProblem = (universe: Universe, { system }: Trip): string | null => {
  if (!universe.systems.has(system)) return 'That system is no longer in the network';
  if (system !== systemNow(universe).id && isBanished(universe, system)) return 'You are banished from that system';
  return null;
};

export const startTrip = (universe: Universe, trip: Trip): boolean => {
  if (tripProblem(universe, trip)) return false;
  universe.trip = trip;
  setCourse(universe, trip.system);
  return true;
};

/** Where to fly next: somewhere in this system, up and away from this planet, or null if there is no way on. */
export const nextLeg = (universe: Universe): Place | 'up' | null => {
  const { trip, current } = universe;
  if (!trip) return null;
  const known = knownPlaces(current);
  const here = systemNow(universe).id === trip.system;
  const { ground } = current.def;
  if (ground) return here && ground.planet === trip.planet ? known.find((p) => p.id === trip.station) ?? null : 'up';
  if (here) return known.find((p) => p.id === (trip.planet ?? trip.station)) ?? null;
  const range = (p: Place): number => distance(p.position, current.ship.position);
  return known.filter((p) => exitOf(universe, p)?.system.id === trip.system).sort((a, b) => range(a) - range(b))[0] ?? null;
};

/** True if the autopilot has to fly into this place rather than stop beside it. */
export const leadsOn = ({ trip }: Universe, place: Place): boolean => trip !== null && place.id !== trip.station;
