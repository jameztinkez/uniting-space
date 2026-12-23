import type { GoodId } from './goods';
import { type Armed, carryGuns, createGuns, fireAtPlayer, mendGuns, wasLeftAlone } from './guns';
import { FREIGHTER, fromHull } from './hulls';
import { isAgainst } from './factions';
import { type Quat, type Vec3, add, angleBetween, approach, distance, lookRotation, normalize, rotate, scale, slerp, sub, vec } from './math';
import type { Salvage } from './salvage';
import { type SystemDef, toVec } from './system';
import type { Place, World, WorldEvent } from './world';

/** An armed cargo ship. Its place moves along with it, so pilots can find and fly to it like anything else. */
export interface Freighter extends Armed {
  route: Vec3[];
  /** The point on the route it is heading for. */
  leg: number;
  cargo: GoodId[];
  /** Who it sails for, and whether the player has given it a reason to fire. */
  faction: string | null;
  angry: boolean;
  provocation: number;
  previousPosition: Vec3;
  previousOrientation: Quat;
  speed: number;
  /** Once its guns are gone it stops, and when it has stopped its cargo doors open. */
  state: 'sailing' | 'stopping' | 'open';
  openFor: number;
}

const SPEED = 60;
const TURN_RATE = 0.06;
/** Close enough to a point on the route to head for the next. */
const NEAR_POINT = 1500;
const STOP_TIME = 1.6;
const [UP, DOWN] = [vec(0, 1, 0), vec(0, -1, 0)];
const MOUNTS = [
  { at: vec(60, 70, -200), up: UP }, { at: vec(-60, 70, -200), up: UP }, { at: vec(0, 70, -20), up: UP }, { at: vec(0, 25, 215), up: UP },
  { at: vec(0, -70, -190), up: DOWN }, { at: vec(0, -70, 10), up: DOWN },
];

export const createFreighters = (def: SystemDef, places: Place[]): Freighter[] =>
  def.freighters.map((source) => {
    const freighter: Freighter = {
      place: places.find((p) => p.id === source.id)!,
      route: source.route.map(toVec),
      leg: 1,
      cargo: source.cargo,
      faction: source.faction ?? null,
      angry: false,
      provocation: 0,
      guns: createGuns(source, 'turret', MOUNTS),
      previousPosition: vec(),
      previousOrientation: { x: 0, y: 0, z: 0, w: 1 },
      speed: SPEED,
      state: 'sailing',
      openFor: 0,
      firing: false,
      unseenFor: 0,
    };
    refit(freighter);
    return freighter;
  });

/** Starts it on its route again as new. Only do this out of the player's sight. */
const refit = (freighter: Freighter): void => {
  const { place, route } = freighter;
  freighter.leg = 1;
  freighter.speed = SPEED;
  freighter.state = 'sailing';
  freighter.openFor = 0;
  freighter.angry = false;
  freighter.provocation = 0;
  place.hull = FREIGHTER.shut;
  place.position = freighter.previousPosition = route[0]!;
  place.orientation = freighter.previousOrientation = lookRotation(sub(route[1]!, route[0]!));
  place.velocity = scale(rotate(place.orientation, vec(0, 0, 1)), SPEED);
  mendGuns(freighter);
};

const isWhole = (f: Freighter): boolean => f.state === 'sailing' && f.guns.every((g) => g.alive);

/** Settles the cargo ships after the player has been in another system for `seconds`. */
export const refitAfterAbsence = (world: World, seconds: number): void => {
  for (const freighter of world.freighters) if (!isWhole(freighter)) repairWhenUnseen(world, freighter, seconds);
};

const repairWhenUnseen = (world: World, freighter: Freighter, seconds: number): void => {
  if (!wasLeftAlone(world, freighter, seconds)) return;
  world.crates = world.crates.filter((c) => c.stowedIn !== freighter.place);
  refit(freighter);
};

export const stepFreighters = (world: World, dt: number, events: WorldEvent[]): void => {
  for (const freighter of world.freighters) {
    sail(world, freighter, dt, events);
    carryGuns(freighter);
    if (!isWhole(freighter)) repairWhenUnseen(world, freighter, dt);
    if (isAgainst(world, freighter) && fireAtPlayer(world, freighter, dt, events)) events.push({ type: 'freighter', place: freighter.place, phase: 'firing' });
  }
};

const sail = (world: World, freighter: Freighter, dt: number, events: WorldEvent[]): void => {
  const { place, route } = freighter;
  freighter.previousPosition = place.position;
  freighter.previousOrientation = place.orientation;
  if (freighter.state === 'open') {
    freighter.openFor += dt;
    return;
  }
  if (freighter.state === 'sailing') {
    if (distance(place.position, route[freighter.leg]!) < NEAR_POINT) freighter.leg = (freighter.leg + 1) % route.length;
    const wanted = normalize(sub(route[freighter.leg]!, place.position));
    const angle = angleBetween(rotate(place.orientation, vec(0, 0, 1)), wanted);
    if (angle > 1e-4) place.orientation = slerp(place.orientation, lookRotation(wanted), Math.min(1, (TURN_RATE * dt) / angle));
  } else {
    freighter.speed = approach(freighter.speed, 0, STOP_TIME, dt);
    if (freighter.speed < 1) {
      freighter.speed = 0;
      freighter.state = 'open';
      place.hull = FREIGHTER.open;
      unpack(world, freighter);
      events.push({ type: 'freighter', place, phase: 'open' });
    }
  }
  place.velocity = scale(rotate(place.orientation, vec(0, 0, 1)), freighter.speed);
  place.position = add(place.position, scale(place.velocity, dt));
};

/** Sets the cargo out along the floor of the hold. */
const unpack = (world: World, { place, cargo }: Freighter): void => {
  const roll = world.random;
  const loot: Salvage[] = Array.from({ length: 6 }, (_, i) => ({ kind: 'goods', good: cargo[i % cargo.length]!, count: 3 + Math.floor(roll() * 4) }));
  loot.push({ kind: 'torpedoes', count: 3 }, { kind: 'mines', count: 3 });
  loot.forEach((contents, i) => {
    const position = fromHull(place, vec(i % 2 ? 45 : -45, -44, 20 - Math.floor(i / 2) * 60));
    // It stays put for as long as the ship lies open.
    world.crates.push({ position, previousPosition: position, velocity: vec(), contents, life: Infinity, stowedIn: place });
  });
};
