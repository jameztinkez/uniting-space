import { changeStanding, levelWith, ownerOf } from './factions';
import { PEACE, RUMOUR, changeRelation, relationBetween, relationLevel } from './relations';
import type { FactionDef, SystemDef } from './system';
import type { World, WorldEvent } from './world';

/** Something the pilot carries from one faction to another: an offer of peace, or a lie. */
export interface Errand {
  kind: 'peace' | 'rumour';
  from: string;
  to: string;
}

/** Somewhere a faction can be found at home to visitors. */
export interface Door {
  faction: FactionDef;
  system: SystemDef;
  station: string;
}

export const RUMOUR_PRICE = 500;
const PEACE_PAY = 600;
const THANKS = 6;
/** One lie in this many is seen through. */
const FOUND_OUT = 4;
const DISGRACE = -14;

/** Where each faction that has a station anywhere can be found, at home if it can be. */
export const doorsOf = (network: SystemDef[]): Map<string, Door> => {
  const doors = new Map<string, Door>();
  for (const system of network) {
    const stations = [...system.stations, ...system.planets.flatMap((p) => p.land?.stations ?? [])];
    for (const faction of system.factions) {
      const station = stations.find((s) => s.faction === faction.id);
      if (station && (faction.home || !doors.has(faction.id))) doors.set(faction.id, { faction, system, station: station.name });
    }
  }
  return doors;
};

export interface Offer {
  door: Door;
  /** Why the people at this station will not send the pilot, or null if they will. */
  noPeace: string | null;
  noRumour: string | null;
}

/** Everyone the pilot has heard of that the owner of a station could send word to. */
export const offersAt = (world: World, station: string): Offer[] => {
  const owner = ownerOf(world, station);
  if (!owner) return [];
  const { met, credits, errand } = world.pilot;
  const trusted = ['friendly', 'allied'].includes(levelWith(world, owner));
  return [...doorsOf(world.network).values()].filter((d) => d.faction.id !== owner.id && met.includes(d.faction.id)).map((door) => {
    const relation = relationBetween(world, owner, door.faction);
    const busy = errand ? 'You already have word to deliver' : null;
    return {
      door,
      noPeace: busy ?? (relationLevel(world, owner, door.faction) === 'allied' ? 'They are allies already' : trusted ? null : 'They only trust a friend with this'),
      noRumour: busy ?? (relation <= -100 ? 'They could not think less of each other' : credits < RUMOUR_PRICE ? 'Not enough credits' : null),
    };
  });
};

export const takeErrand = (world: World, station: string, kind: Errand['kind'], to: string): boolean => {
  const owner = ownerOf(world, station);
  const offer = offersAt(world, station).find((o) => o.door.faction.id === to);
  if (!owner || !offer || (kind === 'peace' ? offer.noPeace : offer.noRumour) !== null) return false;
  if (kind === 'rumour') world.pilot.credits -= RUMOUR_PRICE;
  world.pilot.errand = { kind, from: owner.id, to };
  return true;
};

export const dropErrand = (world: World): void => {
  world.pilot.errand = null;
};

/** The errand under way, with everybody in it. Null if there is none, or if one of them is no longer in the game. */
export const errandNow = (world: World): { kind: Errand['kind']; from: FactionDef; to: Door } | null => {
  const { errand } = world.pilot;
  if (!errand) return null;
  const from = world.network.flatMap((s) => s.factions).find((f) => f.id === errand.from);
  const to = doorsOf(world.network).get(errand.to);
  return from && to ? { kind: errand.kind, from, to } : null;
};

export const canDeliverTo = (world: World, station: string): boolean => {
  const { errand } = world.pilot;
  return errand !== null && errandNow(world) !== null && ownerOf(world, station)?.id === errand.to;
};

/** Hands over what the pilot was carrying. Returns how it was taken. */
export const deliverErrand = (world: World, station: string, events: WorldEvent[]): 'peace' | 'believed' | 'found-out' | null => {
  const now = errandNow(world);
  if (!now || !canDeliverTo(world, station)) return null;
  world.pilot.errand = null;
  const { from, to: { faction: to } } = now;
  if (now.kind === 'peace') {
    changeRelation(world, from, to, PEACE, events);
    for (const f of [from, to]) changeStanding(world, f, THANKS, events);
    world.pilot.credits += PEACE_PAY;
    return 'peace';
  }
  if (world.random() * FOUND_OUT < 1) {
    changeStanding(world, to, DISGRACE, events);
    return 'found-out';
  }
  changeRelation(world, from, to, RUMOUR, events);
  return 'believed';
};
export const PEACE_PAID = PEACE_PAY;
