import type { Defences } from './combat';
import { isCloaked } from './gear';
import { type Vec3, add, approach, length, normalize, scale, sub, turnTowards, vec } from './math';
import type { World, WorldEvent } from './world';

/** Something alive, and far bigger than a ship. It can be locked on to and driven off, but not killed. */
export interface Beast {
  kind: 'beast';
  species: 'bird' | 'worm';
  id: string;
  name: string;
  position: Vec3;
  previousPosition: Vec3;
  velocity: Vec3;
  heading: Vec3;
  speed: number;
  /** How close a shot must pass to hit it. */
  radius: number;
  defences: Defences;
  /** False while it is away licking its wounds. */
  alive: boolean;
  stunnedFor: number;
  /** True while it is after the player. */
  hunting: boolean;
  /** Seconds until it comes back. */
  awayFor: number;
}

export const BEAST_HULL: Record<Beast['species'], number> = { bird: 650, worm: 420 };

export const createBeast = (species: Beast['species'], source: { id: string; name: string }, position: Vec3, radius: number): Beast => ({
  kind: 'beast', species, id: source.id, name: source.name, position, previousPosition: position, velocity: vec(), heading: vec(0, 0, 1), speed: 0,
  radius, defences: { shield: 0, hull: BEAST_HULL[species], sinceHit: 0 }, alive: true, stunnedFor: 0, hunting: false, awayFor: 0,
});

/** Turns towards a point as fast as it can, and swims, flies or crawls on. */
export const makeFor = (beast: Beast, point: Vec3, speed: number, turnRate: number, dt: number): void => {
  const way = sub(point, beast.position);
  if (length(way) > 1) beast.heading = turnTowards(beast.heading, normalize(way), turnRate * dt);
  beast.speed = approach(beast.speed, speed, 0.7, dt);
  beast.velocity = scale(beast.heading, beast.speed);
  beast.position = add(beast.position, scale(beast.velocity, dt));
};

/** Whether anything out here could notice the player at all. */
export const isNoticeable = (world: World): boolean =>
  world.relaunchIn <= 0 && !world.haven && !world.bubble && !world.cloud && !world.sphere && world.ship.drive !== 'warp' && !isCloaked(world);

export const beastEvent = (events: WorldEvent[], beast: Beast, phase: Extract<WorldEvent, { type: 'beast' }>['phase']): void => {
  events.push({ type: 'beast', beast, phase });
};
