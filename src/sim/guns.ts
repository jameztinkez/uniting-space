import { type Defences, leadPoint } from './combat';
import { weaken } from './fortress';
import { isCloaked } from './gear';
import { fromHull, inSight } from './hulls';
import { type Vec3, add, distance, dot, length, normalize, rotate, scale, sub, vec } from './math';
import type { Place, World, WorldEvent } from './world';

/** A gun on something bigger. It can be locked on to and shot at like a raider. */
export interface Gun {
  kind: 'gun';
  id: string;
  name: string;
  /** What pilots call it. */
  part: 'turret' | 'eye' | 'mast' | 'core';
  position: Vec3;
  previousPosition: Vec3;
  velocity: Vec3;
  defences: Defences;
  alive: boolean;
  /** Where it sits on the hull, and which way is up from there. */
  mount: Vec3;
  up: Vec3;
  /** Which way its barrels point. */
  aim: Vec3;
  shotsLeft: number;
  cooldown: number;
  /** Seconds left with its systems knocked out. */
  stunnedFor: number;
}

/** Whatever carries guns. */
export interface Armed {
  place: Place;
  guns: Gun[];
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
/** How much each kind of thing can take. */
export const STRENGTH: Record<Gun['part'], { shield: number; hull: number }> = {
  turret: GUN, eye: GUN, mast: { shield: 150, hull: 250 }, core: { shield: 0, hull: 900 },
};

/** How far the middle of a gun stands off the hull. */
export const GUN_HEIGHT = 9;
/** Guns are mended once nobody has been near for a while. */
const UNSEEN_RANGE = 20_000;
const REPAIR_AFTER = 240;

export const createGuns = (owner: { id: string; name: string }, part: Gun['part'], mounts: { at: Vec3; up: Vec3 }[]): Gun[] =>
  mounts.map(({ at, up }, i) => ({
    kind: 'gun', id: `${owner.id}-${part}-${i + 1}`, name: `${owner.name} ${part}`, part, mount: at, up,
    position: vec(), previousPosition: vec(), velocity: vec(), aim: vec(0, 0, 1),
    defences: { shield: 0, hull: 0, sinceHit: 0 }, alive: true, shotsLeft: GUN.burst, cooldown: i * 0.35, stunnedFor: 0,
  }));

export const carryGuns = ({ place, guns }: Armed): void => {
  for (const gun of guns) {
    gun.previousPosition = gun.position;
    gun.position = fromHull(place, add(gun.mount, scale(gun.up, GUN_HEIGHT)));
    gun.velocity = place.velocity;
  }
};

export const mendGuns = (armed: Armed): void => {
  carryGuns(armed);
  armed.firing = false;
  armed.unseenFor = 0;
  for (const gun of armed.guns) {
    gun.alive = true;
    const { shield, hull } = STRENGTH[gun.part];
    gun.defences = { shield, hull, sinceHit: 99 };
    gun.stunnedFor = 0;
    gun.previousPosition = gun.position;
    gun.aim = rotate(armed.place.orientation, gun.up);
  }
};

/** Counts the time the player has been out of sight. True once that is long enough to mend everything. */
export const wasLeftAlone = (world: World, armed: Armed, seconds: number): boolean => {
  if (distance(armed.place.position, world.ship.position) < UNSEEN_RANGE) armed.unseenFor = 0;
  else armed.unseenFor += seconds;
  return armed.unseenFor > REPAIR_AFTER;
};

/** Nothing is behind the hull it stands on. */
export const canSee = ({ place }: Armed, gun: Gun, way: Vec3): boolean => dot(way, rotate(place.orientation, gun.up)) > 0.02;

/** Every gun that can see the player fires at them. Returns true at the moment they start. */
export const fireAtPlayer = (world: World, armed: Armed, dt: number, events: WorldEvent[]): boolean => {
  const { ship } = world;
  const range = distance(armed.place.position, ship.position);
  const reach = GUN.range + armed.place.radius;
  const blind = world.haven !== null || world.bubble !== null || world.relaunchIn > 0 || world.cloud !== null || armed.place.enclosure !== (world.sphere?.id ?? null) || isCloaked(world);
  let started = false;
  if (range > reach * 2) armed.firing = false;
  for (const gun of armed.guns) {
    if (gun.stunnedFor > 0) {
      gun.stunnedFor -= dt;
      continue;
    }
    gun.cooldown -= dt;
    if (!gun.alive || blind || range > reach || gun.part === 'mast' || gun.part === 'core') continue;
    const aim = leadPoint(sub(ship.position, gun.position), sub(ship.velocity, gun.velocity), GUN.laserSpeed);
    const way = normalize(aim);
    if (length(aim) > GUN.range || !canSee(armed, gun, way)) continue;
    if (armed.place.hull && !inSight({ ...armed.place, hull: armed.place.hull }, gun.position, ship.position)) continue;
    gun.aim = way;
    // The same rule as for everyone: no weapons during warp.
    if (gun.cooldown > 0 || ship.drive === 'warp') continue;
    if (!armed.firing) armed.firing = started = true;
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
  return started;
};

export const destroyGun = (world: World, gun: Gun, events: WorldEvent[]): void => {
  gun.alive = false;
  world.pilot.credits += GUN_BOUNTY;
  events.push({ type: 'explosion', position: gun.position, velocity: gun.velocity, size: 40 });
  const owns = (armed: Armed): boolean => armed.guns.includes(gun);
  const freighter = world.freighters.find(owns);
  const derelict = world.derelicts.find(owns);
  const fortress = world.fortresses.find(owns);
  if (fortress) {
    if (gun.part === 'turret') events.push({ type: 'gun-destroyed', gun, left: fortress.guns.filter((g) => g.alive && g.part === 'turret').length });
    return weaken(fortress, gun, events);
  }
  const owner = freighter ?? derelict ?? world.rings.find(owns);
  if (!owner) return;
  const left = owner.guns.filter((g) => g.alive).length;
  events.push({ type: 'gun-destroyed', gun, left });
  if (left > 0) return;
  owner.firing = false;
  if (freighter) freighter.state = 'stopping';
  if (derelict) return void events.push({ type: 'derelict', place: owner.place, phase: 'quiet', log: null });
  events.push(freighter ? { type: 'freighter', place: owner.place, phase: 'disabled' } : { type: 'ring', place: owner.place, phase: 'dark' });
};
