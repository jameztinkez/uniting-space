import {
  type Vec3, add, angleBetween, approach, closestToOrigin, distance, length, normalize, rotate, scale, sub, turnTowards, vec,
} from './math';
import { bubbleAt } from './bubble';
import { breakCloak, raisedShield, weaponsBlocked } from './gear';
import { BOUNTY } from './market';
import type { Beast } from './beasts';
import { type Bird, driveOffBird } from './birds';
import { WORM, type Worm, driveOffWorm } from './worms';
import { exposed } from './fortress';
import { type Gun, destroyGun } from './guns';
import { CORE_CAGE, MAST } from './hulls';
import { type Raider, shatter } from './raiders';
import { GUN_SHOT_OFF, KILLED, PROVOKED, factionOf, isAgainst, isOutlaw, wrong } from './factions';
import { type Controls, type ShipStats, coastDown, forwardOf } from './ship';
import { dropCrates } from './salvage';
import { tally } from './duel';
import { insideSolid } from './solids';
import type { World, WorldEvent } from './world';

/** Anything hostile that can be locked on to and destroyed. */
export type Target = Raider | Gun | Beast;

export const targets = (world: World): Target[] => [
  ...world.raiders, ...world.freighters.flatMap((f) => f.guns), ...world.rings.flatMap((r) => (r.friendly ? [] : r.guns)),
  ...world.derelicts.flatMap((d) => (d.awake ? d.guns : [])), ...world.fortresses.flatMap((f) => exposed(world, f)),
  ...world.birds, ...world.worms,
];

/** The ones that would harm the player. Only these are worth a lock, a mine or a pulse. */
export const enemies = (world: World): Target[] => {
  const peaceful = new Set<Target>([
    ...world.raiders.filter((r) => !isAgainst(world, r)), ...world.freighters.flatMap((f) => (isAgainst(world, f) ? [] : f.guns)),
  ]);
  return targets(world).filter((t) => !peaceful.has(t));
};

/** True if it is after the player right now. */
export const isAttacking = (world: World, target: Target): boolean => target.kind === 'raider'
  ? target.mode === 'attack'
  : target.kind === 'beast' ? target.hunting
  : [...world.freighters, ...world.rings, ...world.derelicts, ...world.fortresses].some((armed) => armed.firing && armed.guns.includes(target));

/** Shield soaks up damage first; hull damage lasts until a station repairs it. */
export interface Defences {
  shield: number;
  hull: number;
  sinceHit: number;
}

/**
 * A shot moves with the ship that fired it (`carry`) plus its own speed (`own`). The carried part
 * slows just as a coasting ship does, so aiming feels the same at a standstill and at 4 km/s.
 */
interface Shot {
  position: Vec3;
  previousPosition: Vec3;
  carry: Vec3;
  own: Vec3;
  life: number;
  damage: number;
}

export interface Bolt extends Shot {
  from: 'player' | 'raider' | 'ring';
  /** Set when ships fight each other: who fired it, and at whom. It harms nobody else. */
  duel?: { by: Raider; at: Raider };
  /** Follows this all the way. */
  homing?: Target | null;
}

export interface Torpedo extends Shot {
  target: Target | null;
}

export interface Arms {
  power: number;
  laserCooldown: number;
  torpedoCooldown: number;
  torpedoes: number;
  mines: number;
  mineCooldown: number;
  /** Which wing fires next. */
  side: 1 | -1;
  /** True once the pilot has been told why the trigger does nothing, until they let go. */
  warned: boolean;
}

const PLAYER_HIT_RADIUS = 9;
const GUN_SIZE: Record<Gun['part'], number> = { turret: 14, eye: 14, mast: MAST.radius + 4, core: CORE_CAGE + 6 };
const hitRadius = (t: Target): number => (t.kind === 'raider' ? 13 : t.kind === 'beast' ? t.radius : GUN_SIZE[t.part]);
const TORPEDO_HIT_RADIUS = 24;
/** Guns swivel this far from straight ahead. */
const GUN_CONE = 0.5;
/** Shots aimed this close to a moving target's lead point are nudged onto it. */
const AIM_ASSIST = 0.045;
const TORPEDO_LOCK_RANGE = 5000;
const TORPEDO_LOCK_CONE = 1.2;

export const createArms = (stats: ShipStats): Arms => ({
  power: stats.weaponPower,
  laserCooldown: 0,
  torpedoCooldown: 0,
  torpedoes: stats.torpedo.capacity,
  mines: Math.min(2, stats.mineCapacity),
  mineCooldown: 0,
  side: 1,
  warned: false,
});

/** Where to aim, relative to the shooter, so a shot meets a target moving at `drift` relative to it. */
export const leadPoint = (offset: Vec3, drift: Vec3, shotSpeed: number): Vec3 => {
  let time = length(offset) / shotSpeed;
  for (let i = 0; i < 3; i++) time = length(add(offset, scale(drift, time))) / shotSpeed;
  return add(offset, scale(drift, time));
};

export const stepPlayerWeapons = (world: World, controls: Controls, dt: number, events: WorldEvent[]): void => {
  const { stats, arms } = world;
  arms.power = Math.min(stats.weaponPower, arms.power + stats.weaponRecharge * dt);
  arms.laserCooldown = Math.max(0, arms.laserCooldown - dt);
  arms.torpedoCooldown = Math.max(0, arms.torpedoCooldown - dt);

  const pulling = controls.fireLaser || controls.fireTorpedo;
  if (!pulling) arms.warned = false;
  const blocked = weaponsBlocked(world);
  if (pulling && blocked) {
    if (!arms.warned) events.push({ type: 'weapons-locked', by: blocked });
    arms.warned = true;
    return;
  }
  if (controls.fireLaser && arms.laserCooldown === 0 && arms.power >= stats.laser.power) {
    fireLaser(world, controls.aim, events);
  }
  if (controls.fireTorpedo && arms.torpedoCooldown === 0) {
    if (arms.torpedoes > 0) fireTorpedo(world, controls.aim, events);
    else if (!arms.warned) {
      events.push({ type: 'no-torpedoes' });
      arms.warned = true;
    }
  }
};

const aimedPoint = (world: World, aim: Vec3 | null): Vec3 => {
  const forward = forwardOf(world.ship);
  if (!aim) return scale(forward, 800);
  return scale(turnTowards(forward, normalize(aim), GUN_CONE), Math.max(100, length(aim)));
};

const fireLaser = (world: World, aim: Vec3 | null, events: WorldEvent[]): void => {
  const { ship, stats, arms } = world;
  let point = aimedPoint(world, aim);
  if (world.lock) {
    const lead = leadPoint(
      sub(world.lock.position, ship.position), sub(world.lock.velocity, ship.velocity), stats.laser.speed,
    );
    if (angleBetween(normalize(point), normalize(lead)) < AIM_ASSIST) point = lead;
  }
  const muzzle = rotate(ship.orientation, vec(5.5 * arms.side, -0.8, 1));
  const position = add(ship.position, muzzle);
  world.bolts.push({
    from: 'player',
    position,
    previousPosition: position,
    carry: ship.velocity,
    own: scale(normalize(sub(point, muzzle)), stats.laser.speed),
    life: stats.laser.range / stats.laser.speed,
    damage: stats.laser.damage,
  });
  arms.side = arms.side === 1 ? -1 : 1;
  arms.power -= stats.laser.power;
  arms.laserCooldown = stats.laser.interval;
  events.push({ type: 'shot', weapon: 'laser', from: 'player', position });
};

const fireTorpedo = (world: World, aim: Vec3 | null, events: WorldEvent[]): void => {
  const { ship, stats, arms, lock } = world;
  const forward = forwardOf(ship);
  const offset = lock ? sub(lock.position, ship.position) : null;
  const homing =
    offset !== null &&
    length(offset) < TORPEDO_LOCK_RANGE &&
    angleBetween(forward, normalize(offset)) < TORPEDO_LOCK_CONE;
  const position = add(ship.position, rotate(ship.orientation, vec(0, -2.5, 4)));
  world.torpedoes.push({
    position,
    previousPosition: position,
    carry: ship.velocity,
    own: scale(normalize(aimedPoint(world, aim)), 80),
    life: stats.torpedo.life,
    damage: stats.torpedo.damage,
    target: homing ? lock : null,
  });
  arms.torpedoes -= 1;
  arms.torpedoCooldown = stats.torpedo.interval;
  events.push({ type: 'shot', weapon: 'torpedo', from: 'player', position });
};

export const stepShots = (world: World, dt: number, events: WorldEvent[]): void => {
  // Nobody can shoot their own companions, or the other pilot in a duel.
  const hostile = targets(world).filter((t) => t.kind !== 'raider' || t.role === null || t.role === 'foe');
  world.bolts = world.bolts.filter((bolt) => {
    if (bolt.homing?.alive) {
      const speed = length(bolt.own);
      const way = leadPoint(sub(bolt.homing.position, bolt.position), sub(bolt.homing.velocity, bolt.carry), speed);
      bolt.own = scale(normalize(way), speed);
    }
    moveShot(world, bolt, dt);
    if (fizzles(world, bolt, events)) return false;
    // Guns sit so close to a hull that a shot can pass through one and into the plating in a single step.
    if (bolt.duel) {
      const { by, at } = bolt.duel;
      if (at.alive && strikes(bolt, at, hitRadius(at))) {
        hurtInDuel(world, at, by, bolt.damage, events);
        return false;
      }
      return bolt.life > 0 && !insideSolid(world, bolt.position);
    }
    const target = bolt.from !== 'raider' ? hostile.find((t) => t.alive && lands(bolt, t, hitRadius(t))) : undefined;
    if (target) {
      damageTarget(world, target, bolt.damage, events);
      return false;
    }
    if (bolt.life <= 0 || insideSolid(world, bolt.position)) return false;
    if (bolt.from === 'raider') {
      // Light from a reflection goes straight through.
      if (bolt.damage === 0 || world.relaunchIn > 0 || world.swallowedBy || !strikes(bolt, world.ship, PLAYER_HIT_RADIUS)) return true;
      damagePlayer(world, bolt.damage, events);
      return false;
    }
    return true;
  });

  const { torpedo: stats } = world.stats;
  world.torpedoes = world.torpedoes.filter((torpedo) => {
    let heading = normalize(torpedo.own);
    if (torpedo.target?.alive) {
      const offset = sub(torpedo.target.position, torpedo.position);
      const drift = sub(torpedo.target.velocity, torpedo.carry);
      heading = turnTowards(heading, normalize(leadPoint(offset, drift, stats.speed)), stats.turnRate * dt);
    }
    torpedo.own = scale(heading, approach(length(torpedo.own), stats.speed, 0.7, dt));
    moveShot(world, torpedo, dt);
    if (fizzles(world, torpedo, events)) return false;
    const target = hostile.find((t) => t.alive && lands(torpedo, t, Math.max(TORPEDO_HIT_RADIUS, hitRadius(t))));
    if (!target && torpedo.life > 0 && !insideSolid(world, torpedo.position)) return true;
    events.push({ type: 'explosion', position: torpedo.position, velocity: target?.velocity ?? torpedo.carry, size: 45 });
    if (target) damageTarget(world, target, torpedo.damage, events);
    return false;
  });
};

const moveShot = (world: World, shot: Shot, dt: number): void => {
  const speed = length(shot.carry);
  if (speed > world.stats.thrusterSpeed) {
    shot.carry = scale(shot.carry, coastDown(speed, world.stats.thrusterSpeed, world.stats.coastDrag, dt) / speed);
  }
  shot.previousPosition = shot.position;
  shot.position = add(shot.position, scale(add(shot.carry, shot.own), dt));
  shot.life -= dt;
};

/** Nothing fired gets into the bubble round a wormhole. */
const fizzles = (world: World, shot: Shot, events: WorldEvent[]): boolean => {
  if (!bubbleAt(world, shot.position)) return false;
  events.push({ type: 'fizzled', position: shot.position });
  return true;
};

/** Checks the whole path of the last step, so fast shots cannot jump through a target. */
export const strikes = (shot: Pick<Shot, 'position' | 'previousPosition'>, target: { position: Vec3; previousPosition: Vec3 }, radius: number): boolean =>
  closestToOrigin(
    sub(shot.previousPosition, target.previousPosition),
    sub(shot.position, target.position),
  ) < radius;

/** A worm can be hit anywhere along its length. */
const lands = (shot: Shot, target: Target, radius: number): boolean => strikes(shot, target, radius)
  || (target.kind === 'beast' && target.species === 'worm' && distance(shot.position, target.position) < WORM.links * WORM.spacing + 200
    && (target as Worm).spine.some((link, i) => strikes(shot, { position: link, previousPosition: (target as Worm).previousSpine[i]! }, WORM.thick)));

/** Takes the damage off the shield, then the hull. Returns what the hit landed on. */
export const absorb = (defences: Defences, damage: number): 'shield' | 'hull' => {
  const layer = defences.shield > 0 ? 'shield' : 'hull';
  const spill = Math.max(0, damage - defences.shield);
  defences.shield = Math.max(0, defences.shield - damage);
  defences.hull = Math.max(0, defences.hull - spill);
  defences.sinceHit = 0;
  return layer;
};

const hurtInDuel = (world: World, target: Raider, by: Raider, damage: number, events: WorldEvent[]): void => {
  if (target.image) return shatter(target, events);
  if (damage === 0) return;
  const layer = absorb(target.defences, damage);
  events.push({ type: 'hit', layer, onPlayer: false, position: target.position, velocity: target.velocity });
  // Being shot at takes its mind off the player. In a duel, companions finish what they started, and leave the other pilot alone.
  if (!target.role || (!target.foe?.alive && by.role !== 'rival')) {
    target.foe = by;
    target.mode = 'patrol';
  }
  if (target.defences.hull <= 0) destroyRaider(world, target, events, false);
};

/** A few stray shots are forgiven. More than that and everybody flying with the target turns on the player. */
const PATIENCE = 25;

const provoke = (world: World, target: Target, damage: number, events: WorldEvent[]): void => {
  const wronged = target.kind === 'raider' ? target : target.kind === 'gun' ? world.freighters.find((f) => f.guns.includes(target)) : undefined;
  const faction = wronged && factionOf(world, wronged.faction);
  if (!wronged || !faction || isAgainst(world, wronged)) return;
  wronged.provocation += damage;
  if (wronged.provocation < PATIENCE) return;
  for (const other of target.kind === 'raider' ? world.raiders.filter((r) => r.groupId === target.groupId) : [wronged]) other.angry = true;
  events.push({ type: 'provoked', faction });
  wrong(world, faction, PROVOKED, events);
};

export const damageTarget = (world: World, target: Target, damage: number, events: WorldEvent[]): void => {
  if (target.kind === 'raider' && target.image) return shatter(target, events);
  const layer = absorb(target.defences, damage);
  provoke(world, target, damage, events);
  if (target.kind === 'raider' && isAgainst(world, target)) {
    target.mode = 'attack';
    target.leaving = false;
    target.foe = null;
  }
  // A beast is so large that the spark has to be on the near side of it.
  const near = target.kind === 'beast' && !world.swallowedBy ? scale(normalize(sub(world.ship.position, target.position)), target.radius) : vec();
  events.push({ type: 'hit', layer, onPlayer: false, position: add(target.position, near), velocity: target.velocity });
  if (target.defences.hull > 0) return;
  if (target.kind === 'raider') destroyRaider(world, target, events);
  else if (target.kind === 'beast') target.species === 'bird' ? driveOffBird(target as Bird, events) : driveOffWorm(world, target as Worm, events);
  else {
    const freighter = world.freighters.find((f) => f.guns.includes(target));
    destroyGun(world, target, events);
    if (freighter) wrong(world, factionOf(world, freighter.faction), GUN_SHOT_OFF, events);
  }
};

/** However it happened, the bounty is the player's, unless another ship did it. Nobody pays for the death of honest folk. */
export const destroyRaider = (world: World, raider: Raider, events: WorldEvent[], byPlayer = true): void => {
  raider.alive = false;
  if (raider.role) {
    if (world.duel?.rival) events.push({ type: 'duel', phase: 'down', rival: world.duel.rival, ...tally(world), ours: raider.role === 'companion' });
    events.push({ type: 'explosion', position: raider.position, velocity: raider.velocity, size: 60 });
    return;
  }
  const faction = factionOf(world, raider.faction);
  const bounty = isOutlaw(faction) ? BOUNTY : 0;
  if (byPlayer) world.pilot.credits += bounty;
  dropCrates(world, raider);
  events.push({ type: 'raider-destroyed', raider, bounty: byPlayer ? bounty : null });
  if (byPlayer) wrong(world, faction, KILLED, events);
  events.push({ type: 'explosion', position: raider.position, velocity: raider.velocity, size: 60 });
};

export const damagePlayer = (world: World, damage: number, events: WorldEvent[]): void => {
  const { ship } = world;
  if (world.bubble) return;
  breakCloak(world, events);
  if (raisedShield(world)) {
    events.push({ type: 'hit', layer: 'shield', onPlayer: true, position: ship.position, velocity: ship.velocity });
    return;
  }
  const layer = absorb(world.defences, damage);
  events.push({ type: 'hit', layer, onPlayer: true, position: ship.position, velocity: ship.velocity });
  if (world.defences.hull <= 0) destroyPlayer(world, events);
};

export const destroyPlayer = (world: World, events: WorldEvent[]): void => {
  const { ship } = world;
  world.relaunchIn = 3.5;
  world.swing = null;
  ship.velocity = vec();
  ship.previousPosition = ship.position;
  ship.previousOrientation = ship.orientation;
  events.push({ type: 'player-destroyed' });
  events.push({ type: 'explosion', position: ship.position, velocity: ship.velocity, size: 70 });
};

export const rechargeShield = (defences: Defences, stats: Pick<ShipStats, 'shield' | 'shieldRecharge' | 'shieldDelay'>, dt: number): void => {
  defences.sinceHit += dt;
  if (defences.sinceHit > stats.shieldDelay) {
    defences.shield = Math.min(stats.shield, defences.shield + stats.shieldRecharge * dt);
  }
};

const LOCK_RANGE = 5000;
const LOCK_KEEP_RANGE = 7000;

/** Locks on to an enemy the pilot picked out, if it is close enough. */
export const lockOn = (world: World, target: Target): void => {
  if (distance(target.position, world.ship.position) < LOCK_RANGE) world.lock = target;
};

/** Keeps hold of the current target, or picks the nearest. The pilot can step through them. */
export const updateLock = (world: World, next: boolean): void => {
  const range = (t: Target): number => distance(t.position, world.ship.position);
  const hostile = enemies(world);
  if (world.lock && (!world.lock.alive || !hostile.includes(world.lock) || range(world.lock) > LOCK_KEEP_RANGE)) world.lock = null;
  if (world.lock && !next) return;
  const inRange = hostile.filter((t) => t.alive && range(t) < LOCK_RANGE).sort((a, b) => range(a) - range(b));
  world.lock = inRange[(inRange.indexOf(world.lock!) + 1) % Math.max(1, inRange.length)] ?? null;
};
