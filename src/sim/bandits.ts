import { holdUsed } from './goods';
import { type Vec3, add, cross, distance, lookRotation, normalize, scale, sub, vec } from './math';
import { createGroup, sendHome } from './raiders';
import type { Raider } from './raiders';
import { forwardOf } from './ship';
import { calmOf } from './stories';
import type { World, WorldEvent } from './world';

/** Watches for pilots out in empty space, where bandits may come after them. */
export interface Prowl {
  /** From 0 to 1. */
  roll: () => number;
  /** Seconds until they next might come, while the pilot is in empty space. */
  due: number;
  /** Seconds that must pass before they might come again, wherever the pilot goes. */
  rest: number;
  /** True while the pilot is out in the open. */
  out: boolean;
}

/** How likely they are to turn up on each trip through empty space. */
export const BANDIT_CHANCE = 0.3;
/** How likely they are to knock out the warp drive when they do, with an empty hold and with a full one. */
export const JAM_EMPTY = 0.1;
export const JAM_FULL = 0.95;
/** They try harder for a ship with more aboard. */
export const jamChance = ({ hold, stats }: Pick<World, 'hold' | 'stats'>): number =>
  JAM_EMPTY + (JAM_FULL - JAM_EMPTY) * Math.min(1, stats.holdSize > 0 ? holdUsed(hold) / stats.holdSize : 0);
/** Seconds the warp drive stays out. */
export const JAM_TIME = 20;
const GROUP = 'bandits';
const MOST = 3;
/** Empty space starts this far outside the pull of everything. */
const CLEARANCE = 1500;
/** On a long flight they get another chance this often. */
const AGAIN = 75;
/** Trips closer together than this count as one. */
const REST = 30;
/** New pilots are left alone this long. */
const GRACE = 240;
const APPEAR_AT = 2300;
/** Once they give up they are gone as soon as they are this far away. */
const GONE_AT = 5500;

export const isBandit = (raider: Raider): boolean => raider.groupId === GROUP;

/** Puts bandits in a system, out of sight until they strike. Their ships are ready from the start, so nothing has to be built in mid-flight. */
export const addBandits = (world: World, roll: () => number, gentle = false): void => {
  if (world.def.ground || world.def.peaceful) return;
  const bandits = createGroup({ id: GROUP, name: 'Bandit', count: MOST, position: vec() });
  for (const bandit of bandits) Object.assign(bandit, { alive: false, summoned: true });
  world.raiders.push(...bandits);
  world.prowl = { roll, due: 0, rest: gentle ? GRACE : 0, out: false };
};

export const dismissBandits = (world: World): void => {
  for (const raider of world.raiders) if (isBandit(raider)) raider.alive = false;
};

/** True with nothing around: no gravity, no cover, no walls. */
export const inEmptySpace = (world: World): boolean =>
  !world.ground && !world.cloud && !world.debris && !world.sphere && !world.ride && !world.fall && !world.swallowedBy && world.relaunchIn <= 0
  && world.places.every((p) => p.kind === 'sphere' ? distance(p.position, world.ship.position) > p.radius + CLEARANCE : distance(p.position, world.ship.position) > p.gravityRadius + CLEARANCE);

export const stepBandits = (world: World, dt: number, events: WorldEvent[]): void => {
  if (world.jammed > 0) {
    world.jammed = Math.max(0, world.jammed - dt);
    if (world.jammed === 0) events.push({ type: 'jammed', on: false });
  }
  for (const raider of world.raiders) {
    if (!raider.alive || !isBandit(raider)) continue;
    // One that lost its chance leaves for good, rather than wait for the pilot to come back out.
    if (raider.mode === 'patrol' && !raider.leaving) {
      raider.leaving = true;
      raider.home = add(raider.position, scale(normalize(sub(raider.position, world.ship.position)), 40_000));
    }
    if (raider.leaving && distance(raider.position, world.ship.position) > GONE_AT) raider.alive = false;
  }
  const { prowl } = world;
  if (!prowl) return;
  prowl.rest = Math.max(0, prowl.rest - dt);
  if (!inEmptySpace(world)) {
    prowl.out = false;
    return;
  }
  if (!prowl.out) {
    prowl.out = true;
    prowl.due = 2.5 + prowl.roll() * 5;
  }
  // Even bandits leave somebody alone who is minding their breath.
  if (calmOf(world) > 0) return;
  prowl.due -= dt;
  // One fight at a time.
  if (world.duel?.stage === 'fight' || world.duel?.stage === 'challenged' || world.duel?.stage === 'lost') return;
  if (prowl.due > 0 || prowl.rest > 0 || world.raiders.some((r) => r.alive && (r.mode === 'attack' || isBandit(r)))) return;
  prowl.due = AGAIN;
  prowl.rest = REST;
  if (prowl.roll() < BANDIT_CHANCE) strike(world, prowl.roll, events);
};

/** Drops two or three of them in behind the pilot, going just as fast. */
export const strike = (world: World, roll: () => number, events: WorldEvent[]): void => {
  const { ship } = world;
  const count = roll() < 0.5 ? 2 : MOST;
  const forward = forwardOf(ship);
  const side = normalize(cross(forward, Math.abs(forward.y) < 0.9 ? vec(0, 1, 0) : vec(1, 0, 0)));
  const up = cross(side, forward);
  const turn = roll() * Math.PI * 2;
  const slant: Vec3 = add(scale(side, Math.cos(turn)), scale(up, Math.sin(turn)));
  world.raiders.filter(isBandit).slice(0, count).forEach((raider, i) => {
    sendHome(raider);
    const spread = add(scale(side, (i - 1) * 160), scale(up, (i % 2) * 90));
    raider.position = raider.previousPosition = add(add(ship.position, scale(normalize(add(scale(forward, -1), scale(slant, 0.6))), APPEAR_AT)), spread);
    raider.home = raider.position;
    raider.orientation = raider.previousOrientation = lookRotation(sub(ship.position, raider.position));
    raider.matched = raider.velocity = ship.velocity;
    raider.mode = 'attack';
    raider.leaving = false;
  });
  events.push({ type: 'bandits', count });
  if (roll() >= jamChance(world)) return;
  world.jammed = JAM_TIME;
  events.push({ type: 'jammed', on: true });
};
