import { type Defences, leadPoint } from './combat';
import { isCloaked } from './gear';
import type { GoodId } from './goods';
import { FREIGHTER, fromHull } from './hulls';
import {
  type Quat, type Vec3, add, angleBetween, approach, distance, dot, length, lookRotation, normalize, rotate, scale, slerp, sub, vec,
} from './math';
import type { Salvage } from './salvage';
import { type SystemDef, toVec } from './system';
import type { Place, World, WorldEvent } from './world';

/** A turret on a cargo ship. It can be locked on to and shot at like a raider. */
export interface Gun {
  kind: 'gun';
  id: string;
  name: string;
  position: Vec3;
  previousPosition: Vec3;
  velocity: Vec3;
  defences: Defences;
  alive: boolean;
  /** Where it sits on the hull, and which way is up from there: 1 or -1. */
  mount: Vec3;
  up: 1 | -1;
  /** Which way its barrels point. */
  aim: Vec3;
  shotsLeft: number;
  cooldown: number;
  /** Seconds left with its systems knocked out. */
  stunnedFor: number;
}

/** A raider cargo ship. Its place moves along with it, so pilots can find and fly to it like anything else. */
export interface Freighter {
  place: Place;
  route: Vec3[];
  /** The point on the route it is heading for. */
  leg: number;
  cargo: GoodId[];
  guns: Gun[];
  previousPosition: Vec3;
  previousOrientation: Quat;
  speed: number;
  /** Once its guns are gone it stops, and when it has stopped its cargo doors open. */
  state: 'sailing' | 'stopping' | 'open';
  openFor: number;
  /** True while it is firing at the player. */
  firing: boolean;
  /** Seconds the player has been too far away to see it. */
  unseenFor: number;
}

export const GUN = {
  shield: 30,
  hull: 70,
  range: 1600,
  laserSpeed: 1000,
  laserDamage: 5,
  burst: 3,
  burstInterval: 0.2,
  burstPause: 1.8,
  spread: 0.05,
} as const;
export const GUN_BOUNTY = 60;

const SPEED = 60;
const TURN_RATE = 0.06;
/** Close enough to a point on the route to head for the next. */
const NEAR_POINT = 1500;
const STOP_TIME = 1.6;
/** The owners patch it up once nobody has been near for a while. */
const UNSEEN_RANGE = 20_000;
const REPAIR_AFTER = 240;

const MOUNTS: { at: Vec3; up: 1 | -1 }[] = [
  { at: vec(60, 70, -200), up: 1 }, { at: vec(-60, 70, -200), up: 1 }, { at: vec(0, 70, -20), up: 1 }, { at: vec(0, 25, 215), up: 1 },
  { at: vec(0, -70, -190), up: -1 }, { at: vec(0, -70, 10), up: -1 },
];
/** How far the middle of a gun stands off the hull. */
const GUN_HEIGHT = 9;

export const createFreighters = (def: SystemDef, places: Place[]): Freighter[] =>
  def.freighters.map((source) => {
    const freighter: Freighter = {
      place: places.find((p) => p.id === source.id)!,
      route: source.route.map(toVec),
      leg: 1,
      cargo: source.cargo,
      guns: MOUNTS.map(({ at, up }, i) => ({
        kind: 'gun', id: `${source.id}-gun-${i + 1}`, name: `${source.name} turret`, mount: at, up,
        position: vec(), previousPosition: vec(), velocity: vec(), aim: vec(0, 0, 1),
        defences: { shield: 0, hull: 0, sinceHit: 0 }, alive: true, shotsLeft: GUN.burst, cooldown: i * 0.35, stunnedFor: 0,
      })),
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
  freighter.openFor = freighter.unseenFor = 0;
  freighter.firing = false;
  place.hull = FREIGHTER.shut;
  place.position = freighter.previousPosition = route[0]!;
  place.orientation = freighter.previousOrientation = lookRotation(sub(route[1]!, route[0]!));
  place.velocity = scale(rotate(place.orientation, vec(0, 0, 1)), SPEED);
  for (const gun of freighter.guns) {
    gun.alive = true;
    gun.defences = { shield: GUN.shield, hull: GUN.hull, sinceHit: 99 };
    gun.stunnedFor = 0;
    carryGun(freighter, gun);
    gun.previousPosition = gun.position;
    gun.aim = rotate(place.orientation, vec(0, 0, 1));
  }
};

const isWhole = (f: Freighter): boolean => f.state === 'sailing' && f.guns.every((g) => g.alive);

/** Settles the cargo ships after the player has been in another system for `seconds`. */
export const refitAfterAbsence = (world: World, seconds: number): void => {
  for (const freighter of world.freighters) if (!isWhole(freighter)) repairWhenUnseen(world, freighter, seconds);
};

const repairWhenUnseen = (world: World, freighter: Freighter, seconds: number): void => {
  freighter.unseenFor += seconds;
  if (freighter.unseenFor <= REPAIR_AFTER) return;
  world.crates = world.crates.filter((c) => c.stowedIn !== freighter.place);
  refit(freighter);
};

const carryGun = ({ place }: Freighter, gun: Gun): void => {
  gun.previousPosition = gun.position;
  gun.position = fromHull(place, add(gun.mount, vec(0, gun.up * GUN_HEIGHT, 0)));
  gun.velocity = place.velocity;
};

export const stepFreighters = (world: World, dt: number, events: WorldEvent[]): void => {
  for (const freighter of world.freighters) {
    const { place, guns } = freighter;
    sail(world, freighter, dt, events);
    for (const gun of guns) carryGun(freighter, gun);
    const range = distance(place.position, world.ship.position);
    if (range > UNSEEN_RANGE && !isWhole(freighter)) repairWhenUnseen(world, freighter, dt);
    else freighter.unseenFor = 0;
    defend(world, freighter, range, dt, events);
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

/** Every gun that can see the player fires at them. */
const defend = (world: World, freighter: Freighter, range: number, dt: number, events: WorldEvent[]): void => {
  const { ship } = world;
  const reach = GUN.range + freighter.place.radius;
  const blind = world.haven !== null || world.relaunchIn > 0 || world.cloud !== null || world.sphere !== null || isCloaked(world);
  if (range > reach * 2) freighter.firing = false;
  for (const gun of freighter.guns) {
    if (gun.stunnedFor > 0) {
      gun.stunnedFor -= dt;
      continue;
    }
    gun.cooldown -= dt;
    if (!gun.alive || freighter.state !== 'sailing' || blind || range > reach) continue;
    const aim = leadPoint(sub(ship.position, gun.position), sub(ship.velocity, gun.velocity), GUN.laserSpeed);
    const way = normalize(aim);
    // The hull is in the way of anything lower than the gun itself.
    if (length(aim) > GUN.range || dot(way, rotate(freighter.place.orientation, vec(0, gun.up, 0))) < 0.02) continue;
    gun.aim = way;
    // The same rule as for everyone: no weapons during warp.
    if (gun.cooldown > 0 || ship.drive === 'warp') continue;
    if (!freighter.firing) {
      freighter.firing = true;
      events.push({ type: 'freighter', place: freighter.place, phase: 'firing' });
    }
    const spread = (): number => (world.random() - 0.5) * GUN.spread;
    const position = add(gun.position, scale(way, 14));
    world.bolts.push({
      from: 'raider',
      position,
      previousPosition: position,
      carry: gun.velocity,
      own: scale(normalize(add(way, vec(spread(), spread(), spread()))), GUN.laserSpeed),
      life: (GUN.range * 1.1) / GUN.laserSpeed,
      damage: GUN.laserDamage,
    });
    events.push({ type: 'shot', weapon: 'laser', from: 'raider', position });
    gun.shotsLeft -= 1;
    gun.cooldown = GUN.burstInterval;
    if (gun.shotsLeft <= 0) {
      gun.shotsLeft = GUN.burst;
      gun.cooldown = GUN.burstPause * (0.8 + world.random() * 0.5);
    }
  }
};

export const destroyGun = (world: World, gun: Gun, events: WorldEvent[]): void => {
  gun.alive = false;
  world.pilot.credits += GUN_BOUNTY;
  events.push({ type: 'explosion', position: gun.position, velocity: gun.velocity, size: 40 });
  const freighter = world.freighters.find((f) => f.guns.includes(gun));
  if (!freighter) return;
  const left = freighter.guns.filter((g) => g.alive).length;
  events.push({ type: 'gun-destroyed', gun, left });
  if (left > 0) return;
  freighter.state = 'stopping';
  events.push({ type: 'freighter', place: freighter.place, phase: 'disabled' });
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
