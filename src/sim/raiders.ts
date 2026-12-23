import { type Defences, leadPoint, rechargeShield } from './combat';
import {
  type Quat, type Vec3, add, angleBetween, approachVec, clamp, cross, distance, fromRotationVector, identity, length, lookRotation, mul,
  normalize, normalizeQuat, rotate, scale, slerp, sub, vec,
} from './math';
import { bubbleAt } from './bubble';
import { isCloaked } from './gear';
import { factionOf, isAgainst, levelWith } from './factions';
import { areRivals, relationLevel } from './relations';
import { drift as coast } from './salvage';
import { forwardOf } from './ship';
import { walledOff } from './shell';
import { isWalled } from './carved';
import { collide } from './solids';
import { type FactionDef, type GroupDef, RAIDER_SIGHT, type SystemDef, toVec } from './system';
import { carriedBy } from './comets';
import type { World, WorldEvent } from './world';

export interface Raider {
  kind: 'raider';
  id: string;
  groupId: string;
  name: string;
  home: Vec3;
  position: Vec3;
  previousPosition: Vec3;
  orientation: Quat;
  previousOrientation: Quat;
  velocity: Vec3;
  /** Speed matched to a fast-moving player. The raider's own manoeuvres (`drift`) are added on top. */
  matched: Vec3;
  drift: Vec3;
  defences: Defences;
  mode: 'patrol' | 'attack';
  alive: boolean;
  /** Only here when called for: bandits, and everybody in a duel. It never comes back by itself. */
  summoned: boolean;
  /** In a duel: the pilot's own companions, the other pilot, and the companions of that one. */
  role: 'companion' | 'rival' | 'foe' | null;
  /** What it can take, and how hard it hits. */
  build: { shield: number; hull: number; damage: number };
  /** Only a reflection of one. It harms nobody, and breaks when touched. */
  image: boolean;
  /** Set on a bandit that has given up, and will not come back. */
  leaving: boolean;
  /** Seconds since it was destroyed. */
  deadFor: number;
  /** Who it flies for. */
  faction: string | null;
  /** True once the player has given a peaceful group a reason to attack. */
  angry: boolean;
  /** Damage forgiven so far. */
  provocation: number;
  /** Another ship it is fighting. */
  foe: Raider | null;
  /** For patrols: the points it goes round, and how far that is. */
  route: { points: Vec3[]; lengths: number[]; total: number } | null;
  /** Different for each raider, so a group does not move as one. */
  phase: number;
  breakFor: number;
  breakHeading: Vec3;
  shotsLeft: number;
  cooldown: number;
  /** Seconds left before it finds the player again. While above zero it chases `lastSeen` and holds fire. */
  lostFor: number;
  /** Seconds left with its systems knocked out. */
  stunnedFor: number;
  /** Seconds spent looking for a player who is hidden. */
  searchingFor: number;
  /** Mines it still carries, dropped on anyone who gets behind it. */
  mines: number;
  mineCooldown: number;
  /** Seconds left in which it cannot be shaken off again. */
  waryFor: number;
  /** Where it thinks the player is: the course the player was on when it lost them. */
  lastSeen: Quarry;
}

interface Quarry {
  position: Vec3;
  velocity: Vec3;
}

export const RAIDER = {
  shield: 40,
  shieldRecharge: 8,
  shieldDelay: 5,
  hull: 55,
  turnRate: 1.4,
  attackSpeed: 300,
  approachSpeed: 640,
  breakSpeed: 420,
  laserSpeed: 1200,
  laserRange: 1200,
  laserDamage: 5,
  burst: 6,
  burstInterval: 0.17,
  burstPause: 1.5,
} as const;

const ORDINARY = { shield: RAIDER.shield, hull: RAIDER.hull, damage: RAIDER.laserDamage };
const GIVE_UP_RANGE = 12_000;
/** Above this speed a dogfight makes no sense, so raiders sit on your tail instead. */
const CHASE_SPEED = 620;
const TRAIL_DISTANCE = 450;
const CLOSE_ENOUGH = 600;
/** Thrusting this far off your course (radians) for this long (seconds) shakes off anyone tracking you. */
const EVADE_ANGLE = 0.5;
const EVADE_TIME = 0.35;
/** Seconds for a new course to become the one a pursuer expects. */
const COURSE_MEMORY = 1;
/** Below this speed there is no course to break from. */
const EVADE_SPEED = 40;
const LOST_FOR = 2.5;
const WARY_FOR = 3;
/** How long raiders look for someone hidden before going home. */
const SEARCH_FOR = 12;
const RETURN_AFTER = 120;
const RETURN_RANGE = 15_000;

export const createRaiders = (def: SystemDef): Raider[] =>
  def.raiders.flatMap(({ position, route, ...group }: GroupDef) => createGroup({ ...group, position: toVec(position), route: route?.map(toVec) }));

/** The ships of one group, flying together. */
export const createGroup = (group: { id: string; name: string; faction?: string | undefined; count: number; images?: number | undefined; position: Vec3; route?: Vec3[] | undefined }): Raider[] => {
  const route = group.route ? measure(group.route) : null;
  return Array.from({ length: group.count + (group.images ?? 0) }, (_, i) => {
    const image = i >= group.count;
    const raider: Raider = {
      kind: 'raider',
      id: `${group.id}-${i + 1}`,
      groupId: group.id,
      name: group.name,
      home: route?.points[0] ?? group.position,
      route,
      faction: group.faction ?? null,
      angry: false,
      provocation: 0,
      foe: null,
      position: vec(),
      previousPosition: vec(),
      orientation: identity(),
      previousOrientation: identity(),
      velocity: vec(),
      matched: vec(),
      drift: vec(),
      defences: { shield: 0, hull: 0, sinceHit: 0 },
      mode: 'patrol',
      alive: true,
      summoned: false,
      role: null,
      build: image ? { shield: 0, hull: 1, damage: 0 } : ORDINARY,
      image,
      leaving: false,
      deadFor: 0,
      phase: i * 2.1,
      breakFor: 0,
      breakHeading: vec(0, 0, 1),
      shotsLeft: RAIDER.burst,
      cooldown: 1,
      lostFor: 0,
      stunnedFor: 0,
      searchingFor: 0,
      mines: 0,
      mineCooldown: 0,
      waryFor: 0,
      lastSeen: { position: vec(), velocity: vec() },
    };
    sendHome(raider);
    return raider;
  });
};

/** The end of a reflection. Nobody is paid for it, and there is nothing left to pick up. */
export const shatter = (raider: Raider, events: WorldEvent[]): void => {
  raider.alive = false;
  events.push({ type: 'shatter', position: raider.position, velocity: raider.velocity });
};

const measure = (points: Vec3[]): NonNullable<Raider['route']> => {
  const lengths = points.map((p, i) => distance(p, points[(i + 1) % points.length]!));
  return { points, lengths, total: lengths.reduce((sum, n) => sum + n, 0) };
};

/** Sends a ship round these points from now on. */
export const setRoute = (raider: Raider, points: Vec3[]): void => {
  raider.route = measure(points);
  raider.home = points[0]!;
};

/** Metres a second that a patrol makes along its route. */
const PATROL_SPEED = 160;

/** Where the group circles: always the same spot, or a point that moves round its route. */
const homeAt = (raider: Raider, time: number): Vec3 => {
  if (!raider.route) return raider.home;
  const { points, lengths, total } = raider.route;
  let left = (time * PATROL_SPEED) % total;
  let i = 0;
  while (left > lengths[i]!) left -= lengths[i++]!;
  const [from, to] = [points[i]!, points[(i + 1) % points.length]!];
  return add(from, scale(sub(to, from), left / lengths[i]!));
};

/** Puts a raider back on patrol as new. Only do this out of the player's sight. */
export const sendHome = (raider: Raider): void => {
  raider.position = raider.previousPosition = patrolPoint(raider, 0);
  raider.velocity = raider.matched = raider.drift = vec();
  raider.defences = { shield: raider.build.shield, hull: raider.build.hull, sinceHit: 99 };
  raider.mode = 'patrol';
  raider.foe = null;
  raider.angry = false;
  raider.provocation = 0;
  raider.alive = true;
  raider.deadFor = 0;
  raider.breakFor = 0;
  // About half of them carry mines.
  raider.mines = raider.phase % 4 > 2 ? 3 : 0;
  raider.mineCooldown = 3;
  raider.lostFor = raider.waryFor = raider.searchingFor = raider.stunnedFor = 0;
};

/** Settles the raiders after the player has been in another system for `seconds`. */
export const returnAfterAbsence = (world: World, seconds: number): void => {
  for (const raider of world.raiders) {
    if (raider.summoned) {
      raider.alive = false;
      continue;
    }
    if (!raider.alive) raider.deadFor += seconds;
    if (raider.alive || raider.deadFor > RETURN_AFTER) sendHome(raider);
  }
};

const patrolPoint = (raider: Raider, time: number): Vec3 => {
  const angle = raider.phase + time * 0.1;
  return add(raider.home, vec(Math.cos(angle) * 600, Math.sin(angle * 2) * 90, Math.sin(angle) * 600));
};

export const stepRaiders = (world: World, dt: number, events: WorldEvent[]): void => {
  const { ship } = world;
  // Stations and the bubbles round wormholes are safe ground: raiders will not follow you there.
  const untouchable = world.haven !== null || world.bubble !== null || world.relaunchIn > 0;
  const evading = trackEvasion(world, dt);
  const hidden = world.cloud !== null || isCloaked(world);
  let shaken = false;
  for (const raider of world.raiders) {
    raider.home = homeAt(raider, world.time);
    const range = distance(raider.position, ship.position);
    if (!raider.alive) {
      if (raider.summoned) continue;
      raider.deadFor += dt;
      if (raider.deadFor > RETURN_AFTER && distance(raider.home, ship.position) > RETURN_RANGE) sendHome(raider);
      continue;
    }
    const concealed = hidden || walledOff(world, raider.position, ship.position) || (range < GIVE_UP_RANGE && isWalled(world, raider.position, ship.position));
    const against = isAgainst(world, raider);
    if (raider.mode === 'attack' && !against) raider.mode = 'patrol';
    if (raider.mode === 'patrol' && against && !raider.leaving && !raider.foe && !untouchable && !concealed && range < RAIDER_SIGHT) {
      const first = !world.raiders.some((r) => r.groupId === raider.groupId && r.alive && r.mode === 'attack');
      raider.mode = 'attack';
      if (first) events.push({ type: 'under-attack', raider });
    }
    if (raider.mode === 'attack' && (untouchable || range > GIVE_UP_RANGE)) raider.mode = 'patrol';
    raider.foe = raider.mode === 'attack' || raider.stunnedFor > 0 ? null : chooseFoe(world, raider, range);
    if (raider.mode === 'patrol' && !raider.summoned && range > GIVE_UP_RANGE && distance(raider.position, raider.home) > 3000) {
      sendHome(raider);
    }
    raider.searchingFor = concealed && raider.mode === 'attack' ? raider.searchingFor + dt : 0;
    if (raider.searchingFor > SEARCH_FOR) raider.mode = 'patrol';
    shaken = updateTracking(world, raider, evading, concealed, dt) || shaken;
    if (raider.stunnedFor > 0) {
      tumble(world, raider, dt);
      continue;
    }
    fly(world, raider, dt);
    if (raider.mode === 'attack' || raider.foe) shoot(world, raider, dt, events);
    rechargeShield(raider.defences, { ...RAIDER, shield: raider.build.shield }, dt);
  }
  if (shaken) events.push({ type: 'lock-broken' });
};

/** Ships only fight each other where the player might see it. */
const DUEL_RANGE = 9000;

/** The nearest rival, or whoever is attacking an ally or a pilot they like. Sticks with the one it has. */
const chooseFoe = (world: World, raider: Raider, range: number): Raider | null => {
  if (raider.role) return chooseOpponent(world, raider);
  if (range > DUEL_RANGE) return null;
  const near = (r: Raider): number => distance(r.position, raider.position);
  if (raider.foe?.alive && near(raider.foe) < RAIDER_SIGHT * 1.5) return raider.foe;
  const mine = factionOf(world, raider.faction);
  if (!mine) return null;
  const likes = ['friendly', 'allied'].includes(levelWith(world, mine)) && !raider.angry;
  const worth = (r: Raider): boolean => r !== raider && r.alive && r.groupId !== raider.groupId && near(r) < RAIDER_SIGHT
    && !r.role && (areRivals(world, mine, factionOf(world, r.faction)) || isHurtingAlly(world, mine, r) || (likes && r.mode === 'attack' && r.faction !== raider.faction));
  return world.raiders.filter(worth).sort((a, b) => near(a) - near(b))[0] ?? null;
};

/** In a duel, companions go for the nearest companion of the other side. Nobody can harm the other pilot. */
const chooseOpponent = (world: World, raider: Raider): Raider | null => {
  if (raider.foe?.alive) return raider.foe;
  if (world.duel?.stage !== 'fight') return null;
  const side = raider.role === 'companion' ? 'foe' : 'companion';
  const near = (r: Raider): number => distance(r.position, raider.position);
  return world.raiders.filter((r) => r.alive && r.role === side).sort((a, b) => near(a) - near(b))[0] ?? null;
};

/** True for somebody shooting at the allies of a faction, unless they are friends of it too. */
const isHurtingAlly = (world: World, mine: FactionDef, r: Raider): boolean => {
  const [victim, attacker] = [factionOf(world, r.foe?.faction), factionOf(world, r.faction)];
  return Boolean(victim && attacker && victim !== mine && attacker !== mine && relationLevel(world, mine, victim) === 'allied'
    && !['friendly', 'allied'].includes(relationLevel(world, mine, attacker)));
};

/** True once the player has thrust hard enough away from their course to throw off a pursuer. */
const trackEvasion = (world: World, dt: number): boolean => {
  const { ship } = world;
  // Being carried along by a comet is not dodging.
  const velocity = sub(ship.velocity, carriedBy(world));
  const speed = length(velocity);
  const forward = forwardOf(ship);
  // Under power the ship turns on the spot, so what counts is how far it has swung from where it was going a moment ago.
  if (speed <= EVADE_SPEED) world.course = forward;
  // Swinging round to face an enemy is no way to shake one off.
  else if (world.swing) world.course = scale(velocity, 1 / speed);
  else world.course = approachVec(world.course, scale(velocity, 1 / speed), COURSE_MEMORY, dt);
  const offCourse = ship.thrusterActive && speed > EVADE_SPEED && angleBetween(forward, normalize(world.course)) > EVADE_ANGLE;
  world.evadingFor = offCourse ? world.evadingFor + dt : 0;
  return world.evadingFor >= EVADE_TIME;
};

/** Loses and regains the raider's lock on the player. Returns true at the moment it is lost. */
const updateTracking = (world: World, raider: Raider, evading: boolean, concealed: boolean, dt: number): boolean => {
  if (concealed) {
    // Nothing can hold a lock on a ship in plasma or under a cloak, so it searches where the player was last seen.
    const lost = raider.lostFor <= 0 && raider.mode === 'attack';
    if (lost) raider.lastSeen = { position: world.ship.position, velocity: world.ship.velocity };
    raider.lostFor = LOST_FOR;
    raider.lastSeen.velocity = approachVec(raider.lastSeen.velocity, vec(), 1, dt);
    raider.lastSeen.position = add(raider.lastSeen.position, scale(raider.lastSeen.velocity, dt));
    return lost;
  }
  if (raider.lostFor > 0) {
    raider.lostFor -= dt;
    raider.lastSeen.position = add(raider.lastSeen.position, scale(raider.lastSeen.velocity, dt));
    if (raider.lostFor <= 0) raider.waryFor = WARY_FOR;
    return false;
  }
  raider.waryFor = Math.max(0, raider.waryFor - dt);
  if (!evading || raider.waryFor > 0 || raider.mode !== 'attack') return false;
  raider.lostFor = LOST_FOR;
  raider.lastSeen = { position: world.ship.position, velocity: world.ship.velocity };
  return true;
};

/** Drifts without power, still moving as it was. */
const tumble = (world: World, raider: Raider, dt: number): void => {
  raider.stunnedFor -= dt;
  raider.previousPosition = raider.position;
  raider.previousOrientation = raider.orientation;
  raider.orientation = normalizeQuat(mul(raider.orientation, fromRotationVector(vec(0.5 * dt, 0.2 * dt, 1.1 * dt))));
  raider.matched = coast(world, raider.matched, dt);
  raider.velocity = add(raider.matched, raider.drift);
  raider.position = add(raider.position, scale(raider.velocity, dt));
  if (collide(world, raider)) raider.drift = sub(raider.velocity, raider.matched);
};

/** What the raider is chasing: the player, or a guess at where they went. */
const quarryOf = (world: World, raider: Raider): Quarry => raider.foe ?? (raider.lostFor > 0 ? raider.lastSeen : world.ship);

const fly = (world: World, raider: Raider, dt: number): void => {
  const quarry = quarryOf(world, raider);
  raider.previousPosition = raider.position;
  raider.previousOrientation = raider.orientation;

  const attacking = raider.mode === 'attack' || raider.foe !== null;
  const chasing = attacking && length(quarry.velocity) > CHASE_SPEED;
  const offset = sub(quarry.position, raider.position);
  const range = length(offset);
  const forward = rotate(raider.orientation, vec(0, 0, 1));

  // Slower to speed up than to slow down: warp gives you a head start, but not an escape.
  const match = chasing ? quarry.velocity : vec();
  raider.matched = approachVec(raider.matched, match, length(match) > length(raider.matched) ? 0.5 : 0.12, dt);

  let heading: Vec3;
  let drift: Vec3;
  if (!attacking) {
    const to = sub(patrolPoint(raider, world.time), raider.position);
    heading = normalize(to);
    drift = scale(heading, clamp(length(to) * 0.5, 0, RAIDER.approachSpeed));
  } else if (chasing) {
    heading = normalize(offset);
    const weave = scale(
      normalize(cross(heading, vec(Math.sin(raider.phase), Math.cos(raider.phase), 0.3))),
      Math.sin(world.time * 0.9 + raider.phase * 3) * 45,
    );
    drift = add(scale(heading, clamp((range - TRAIL_DISTANCE) * 0.9, -150, 1500)), weave);
  } else {
    raider.breakFor -= dt;
    if (raider.breakFor <= 0 && range < 260) {
      const side = vec(world.random() - 0.5, world.random() - 0.5, world.random() - 0.5);
      raider.breakFor = 1.3 + world.random() * 1.0;
      raider.breakHeading = normalize(add(forward, scale(normalize(side), 1.6)));
    }
    const breaking = raider.breakFor > 0;
    heading = breaking ? raider.breakHeading : normalize(aimAtPlayer(world, raider));
    const speed = breaking ? RAIDER.breakSpeed : range > 1600 ? RAIDER.approachSpeed
      // Keeps up with someone running for it.
      : range > CLOSE_ENOUGH ? clamp(length(quarry.velocity) * 1.2, RAIDER.attackSpeed, RAIDER.approachSpeed) : RAIDER.attackSpeed;
    drift = scale(forward, speed);
  }

  const angle = angleBetween(forward, heading);
  if (angle > 1e-4) {
    raider.orientation = slerp(raider.orientation, lookRotation(heading), Math.min(1, (RAIDER.turnRate * dt) / angle));
  }
  raider.drift = approachVec(raider.drift, drift, 0.6, dt);
  raider.velocity = add(raider.matched, raider.drift);
  raider.position = add(raider.position, scale(raider.velocity, dt));
  if (collide(world, raider)) raider.drift = sub(raider.velocity, raider.matched);
};

const aimAtPlayer = (world: World, raider: Raider): Vec3 => {
  const { position, velocity } = quarryOf(world, raider);
  return leadPoint(sub(position, raider.position), sub(velocity, raider.velocity), RAIDER.laserSpeed);
};

const shoot = (world: World, raider: Raider, dt: number, events: WorldEvent[]): void => {
  raider.cooldown -= dt;
  // The same rule as the player: no weapons during warp.
  if (raider.cooldown > 0 || (!raider.foe && (raider.lostFor > 0 || world.ship.drive === 'warp'))) return;
  const aim = aimAtPlayer(world, raider);
  const forward = rotate(raider.orientation, vec(0, 0, 1));
  if (bubbleAt(world, raider.position) || length(aim) > RAIDER.laserRange || angleBetween(forward, normalize(aim)) > 0.09) return;

  const spread = (): number => (world.random() - 0.5) * 0.06;
  const position = add(raider.position, scale(forward, 8));
  world.bolts.push({
    from: raider.role === 'companion' ? 'player' : 'raider',
    ...(raider.foe && { duel: { by: raider, at: raider.foe } }),
    position,
    previousPosition: position,
    carry: raider.velocity,
    own: scale(normalize(add(normalize(aim), vec(spread(), spread(), spread()))), RAIDER.laserSpeed),
    life: (RAIDER.laserRange * 1.2) / RAIDER.laserSpeed,
    damage: raider.build.damage,
  });
  events.push({ type: 'shot', weapon: 'laser', from: 'raider', position });
  raider.shotsLeft -= 1;
  raider.cooldown = RAIDER.burstInterval;
  if (raider.shotsLeft <= 0) {
    raider.shotsLeft = RAIDER.burst;
    raider.cooldown = RAIDER.burstPause * (0.8 + world.random() * 0.5);
  }
};
