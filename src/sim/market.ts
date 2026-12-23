import { GOODS, GOOD_IDS, type GoodId, adjustHold, holdSpace, holdUsed } from './goods';
import { GEAR, type GearId, PARTS, type PartId, powerSupply, powerUse, statsFor, SHAPE_COLOURS } from './parts';
import type { FineryId, Loadout, Painted, ShipShape } from './parts';
import { ownerOf, termsAt, thankForTrade } from './factions';
import { createRng } from './rng';
import type { World } from './world';

const CHEAP = 0.72;
const DEAR = 1.45;
/** Each unit traded moves the price this much. Gentle enough that filling a large hold still pays. */
const PRESSURE = 0.0025;
/** A city is too large for one ship to move its prices as much. */
const CITY_PRESSURE = 0.0008;
/** Seconds for a price to drift most of the way back. */
const RECOVERY = 600;
export const MINE_PRICE = 60;
export const BOUNTY = 120;

const DEFAULT_SELLS: GoodId[] = ['food', 'machinery'];

/** How far trading has pushed each price at a station: above zero is a glut. */
export type Glut = Map<string, { units: number; since: number }>;

const hash = (text: string): number => [...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

const stationDef = (world: World, station: string) => {
  const def = world.def.stations.find((s) => s.id === station)!;
  return { sells: def.sells ?? DEFAULT_SELLS, wants: def.wants ?? [], pressure: def.design === 'city' ? CITY_PRESSURE : PRESSURE };
};

const glutOf = (world: World, station: string, good: GoodId): number => {
  const entry = world.glut.get(`${station}:${good}`);
  return entry ? entry.units * Math.exp((entry.since - world.time) / RECOVERY) : 0;
};

const push = (world: World, station: string, good: GoodId, units: number): void => {
  world.glut.set(`${station}:${good}`, { units: glutOf(world, station, good) + units, since: world.time });
};

const middlePrice = (world: World, station: string, good: GoodId): number => {
  const { sells, wants, pressure } = stationDef(world, station);
  const local = 0.93 + 0.14 * createRng(hash(station + good))();
  const demand = sells.includes(good) ? CHEAP : wants.includes(good) ? DEAR : 1;
  return GOODS[good].value * local * demand * Math.exp(-glutOf(world, station, good) * pressure);
};

export const sellsHere = (world: World, station: string): GoodId[] => stationDef(world, station).sells;
export const wantsHere = (world: World, station: string): GoodId[] => stationDef(world, station).wants;

/** What the pilot pays for one unit. */
export const buyPrice = (world: World, station: string, good: GoodId): number =>
  Math.max(1, Math.ceil(middlePrice(world, station, good) * (1 + termsAt(world, station).cut)));
/** What the pilot gets for one unit. */
export const sellPrice = (world: World, station: string, good: GoodId): number =>
  Math.max(1, Math.floor(middlePrice(world, station, good) * (1 - termsAt(world, station).cut)));

/** Buys up to `count` units one at a time, as the price moves. Returns how many were bought. */
export const buyGoods = (world: World, station: string, good: GoodId, count: number): number => {
  const { pilot, hold, stats } = world;
  if (!sellsHere(world, station).includes(good)) return 0;
  let bought = 0;
  for (; bought < count; bought++) {
    const price = buyPrice(world, station, good);
    if (price > pilot.credits || holdSpace(hold, stats) < 1) break;
    pilot.credits -= price;
    adjustHold(hold, good, 1);
    push(world, station, good, -1);
  }
  thankForTrade(world, ownerOf(world, station), bought);
  return bought;
};

export const sellGoods = (world: World, station: string, good: GoodId, count: number): number => {
  const { pilot, hold } = world;
  const selling = Math.min(count, hold[good] ?? 0);
  for (let i = 0; i < selling; i++) {
    pilot.credits += sellPrice(world, station, good);
    adjustHold(hold, good, -1);
    push(world, station, good, 1);
  }
  thankForTrade(world, ownerOf(world, station), selling);
  return selling;
};

/** Goods worth listing: everything for sale here, and everything aboard. */
export const listedGoods = (world: World, station: string): GoodId[] =>
  GOOD_IDS.filter((id) => sellsHere(world, station).includes(id) || wantsHere(world, station).includes(id) || world.hold[id]);

/** Why a loadout cannot be flown right now, or null if it can. */
const objection = (world: World, loadout: Loadout): string | null => {
  const [use, supply] = [powerUse(loadout), powerSupply(loadout)];
  if (use > supply) return `Needs ${use} power, and the engine gives ${supply}`;
  if (holdUsed(world.hold) > statsFor(loadout).holdSize) return 'Your cargo would not fit';
  return null;
};

const withPart = ({ loadout }: World['pilot'], id: PartId): Loadout => ({
  ...loadout, parts: { ...loadout.parts, [PARTS[id].slot]: id },
});
const withGear = ({ loadout }: World['pilot'], id: GearId, on: boolean): Loadout => ({
  ...loadout, gear: on ? [...loadout.gear, id] : loadout.gear.filter((g) => g !== id),
});

/** Makes the ship match its loadout, keeping its damage and ammunition within the new limits. */
export const refit = (world: World, loadout: Loadout): void => {
  const before = world.stats;
  world.pilot.loadout = loadout;
  const stats = (world.stats = statsFor(loadout));
  const { defences, arms, ship, gear } = world;
  defences.shield = Math.min(stats.shield, (defences.shield / before.shield) * stats.shield);
  defences.hull = Math.min(stats.hull, defences.hull);
  arms.power = Math.min(stats.weaponPower, arms.power);
  ship.thrusterEnergy = Math.min(stats.thrusterCapacity, ship.thrusterEnergy);
  if (!loadout.gear.includes('turret')) gear.turretOn = false;
};

/** What something for the ship costs here. Friends pay less. */
export const partPrice = (world: World, id: PartId): number => reduced(world, PARTS[id].price);
export const gearPrice = (world: World, id: GearId): number => reduced(world, GEAR[id].price);
const reduced = (world: World, price: number): number => Math.round(price * (1 - termsAt(world, world.docked?.id).off));

/** Why the pilot cannot have this, or null. Owned things cost nothing to fit again. */
export const partProblem = (world: World, id: PartId): string | null => {
  const { pilot } = world;
  if (!pilot.parts.includes(id) && PARTS[id].prize) return 'Not for sale';
  if (!pilot.parts.includes(id) && pilot.credits < partPrice(world, id)) return 'Not enough credits';
  return objection(world, withPart(pilot, id));
};
export const gearProblem = (world: World, id: GearId): string | null => {
  const { pilot } = world;
  if (pilot.loadout.gear.includes(id)) return null;
  if (!pilot.gear.includes(id) && pilot.credits < gearPrice(world, id)) return 'Not enough credits';
  return objection(world, withGear(pilot, id, true));
};

/** Buys the part if it is new, then fits it. */
export const fitPart = (world: World, id: PartId): boolean => {
  if (partProblem(world, id)) return false;
  const { pilot } = world;
  if (!pilot.parts.includes(id)) {
    pilot.credits -= partPrice(world, id);
    pilot.parts.push(id);
  }
  refit(world, withPart(pilot, id));
  return true;
};

/** Buys the equipment if it is new, then fits it. If it is fitted already, takes it off. */
export const toggleGear = (world: World, id: GearId): boolean => {
  if (gearProblem(world, id)) return false;
  const { pilot } = world;
  if (!pilot.gear.includes(id)) {
    pilot.credits -= gearPrice(world, id);
    pilot.gear.push(id);
  }
  refit(world, withGear(pilot, id, !pilot.loadout.gear.includes(id)));
  return true;
};

/** Gives the ship a shape the pilot has won, or its own one back. Each shape keeps its own paint. */
export const reshape = (world: World, shape: ShipShape): boolean => {
  const { pilot } = world;
  if (shape === pilot.loadout.shape || (shape !== 'standard' && !pilot.shapes.includes(shape))) return false;
  const { shape: old, colours } = pilot.loadout;
  pilot.coats[old] = colours;
  pilot.loadout = { ...pilot.loadout, shape, colours: { ...SHAPE_COLOURS[shape], ...pilot.coats[shape] } };
  return true;
};

/** Puts something on, or takes it off. */
export const toggleFinery = (world: World, id: FineryId): boolean => {
  const { pilot } = world;
  if (!pilot.finery.includes(id)) return false;
  const { finery } = pilot.loadout;
  pilot.loadout = { ...pilot.loadout, finery: finery.includes(id) ? finery.filter((f) => f !== id) : [...finery, id] };
  return true;
};

/** Repaints one part of the ship. Free, because it should be. */
export const repaint = (world: World, item: Painted, colour: string): void => {
  const { loadout } = world.pilot;
  world.pilot.loadout = { ...loadout, colours: { ...loadout.colours, [item]: colour } };
};

export const buyMine = (world: World): boolean => {
  const { pilot, arms, stats } = world;
  if (pilot.credits < MINE_PRICE || arms.mines >= stats.mineCapacity) return false;
  pilot.credits -= MINE_PRICE;
  arms.mines += 1;
  return true;
};
