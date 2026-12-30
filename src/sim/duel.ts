import { type Escort, RANKS, noScore, strengthOfEscort } from './escort';
import { isSealed } from './gates';
import { type Vec3, add, cross, distance, lookRotation, normalize, scale, sub, vec } from './math';
import { type Raider, createGroup, sendHome, setRoute } from './raiders';
import { RETREAT_POINTS, RIVALS, type Rival, UPSET_POINTS, WIN_POINTS, punchOf } from './rivals';
import { type Controls, forwardOf } from './ship';
import { calmOf } from './stories';
import { arrivalPoint } from './system';
import { planRoute } from './visitors';
import type { Place, World, WorldEvent } from './world';

/** Another pilot in this system, and whatever is going on between the two of you. */
export interface Duel {
  /** From 0 to 1. */
  roll: () => number;
  /** Pilots can meet here, but not fight. */
  safe: boolean;
  /** Who is here, if anyone. */
  rival: Rival | null;
  /** `done` is when they have nothing more to say to each other, `lost` the moment before the pilot is thrown out. */
  stage: 'apart' | 'met' | 'challenged' | 'fight' | 'lost' | 'done';
  /** Seconds left to answer a challenge, or until the loser has to go. */
  left: number;
  /** Where the fight began. */
  arena: Vec3;
}

export type DuelRefusal = 'escort' | 'safe' | 'place';

/** Pilots this close can challenge each other. */
export const MEETING_RANGE = 3500;
/** Going further than this from where it began is a retreat. */
export const ARENA = 9000;
export const ANSWER_TIME = 20;
/** Seconds that the loser may not come back. */
export const BANISHED_FOR = 600;
const FAREWELL = 4.5;
const RIVAL_HERE = 0.7;
/** How often another pilot is the one to ask. */
const RIVAL_ASKS = 0.45;
/** They leave alone anyone much weaker, and run from anyone much stronger. */
const TOO_WEAK = 0.45;
const TOO_STRONG = 2.2;

const crew = (world: World, role: Raider['role']): Raider[] => world.raiders.filter((r) => r.role === role);
const alive = (world: World, role: Raider['role']): number => crew(world, role).filter((r) => r.alive).length;
export const rivalShip = (world: World): Raider | null => crew(world, 'rival')[0] ?? null;
/** How many companions each side has left. */
export const tally = (world: World): { mine: number; theirs: number } => ({ mine: alive(world, 'companion'), theirs: alive(world, 'foe') });

/** Gets a system ready for duels. Every ship that might be needed is there from the start, out of sight. */
export const addDuels = (world: World, roll: () => number, safe: boolean): void => {
  if (world.def.ground) return;
  const ships = (role: 'companion' | 'foe' | 'rival', name: string, count: number): Raider[] => createGroup({ id: `duel-${role}`, name, count, position: vec() }).map((ship) => Object.assign(ship, { role, summoned: true, alive: false }));
  world.raiders.push(...ships('companion', 'Your companion', 4), ...ships('foe', 'Companion', 4), ...ships('rival', 'Pilot', 1));
  world.duel = { roll, safe: safe || world.def.peaceful, rival: null, stage: 'apart', left: 0, arena: vec() };
};

const dismiss = (world: World, ...roles: Raider['role'][]): void => {
  for (const ship of world.raiders) if (ship.role && roles.includes(ship.role)) Object.assign(ship, { alive: false, foe: null, mode: 'patrol' });
};

/** Somebody new may be about whenever the pilot arrives. They are more often than not a fair match. */
export const bringRival = (world: World): void => {
  const { duel, pilot } = world;
  if (!duel) return;
  dismiss(world, 'companion', 'foe', 'rival');
  Object.assign(duel, { rival: null, stage: 'apart', left: 0 });
  if (duel.roll() >= RIVAL_HERE) return;
  const mine = Math.max(2, strengthOfEscort(pilot.escort));
  const weights = RIVALS.map((r) => 1 / (1 + Math.abs(strengthOfEscort(r.escort) - mine)));
  let at = duel.roll() * weights.reduce((sum, w) => sum + w, 0);
  const rival = RIVALS[Math.max(0, weights.findIndex((w) => (at -= w) < 0))]!;
  const route = planRoute(world, duel.roll, null);
  if (!route) return;
  duel.rival = rival;
  const ship = rivalShip(world)!;
  ship.name = rival.name;
  setRoute(ship, route);
  sendHome(ship);
};

/** Out in the open, where a duel can be fought. */
const inTheOpen = (world: World): boolean =>
  !world.haven && !world.bubble && !world.debris && !world.sphere && !world.swallowedBy && !world.fall && world.relaunchIn <= 0;

const news = (world: World, phase: Extract<WorldEvent, { type: 'duel' }>['phase'], events: WorldEvent[]): void => {
  events.push({ type: 'duel', phase, rival: world.duel!.rival!, ...tally(world) });
};

const scoreOf = (world: World, rival: Rival) => (world.pilot.rivals[rival.id] ??= noScore());

export const stepDuel = (world: World, controls: Controls, dt: number, events: WorldEvent[]): void => {
  const { duel, pilot, ship } = world;
  for (const [id, left] of Object.entries(pilot.banished)) {
    if (left > dt) pilot.banished[id] = left - dt;
    else {
      delete pilot.banished[id];
      events.push({ type: 'pardoned', system: id });
    }
  }
  const other = rivalShip(world);
  if (!duel?.rival || !other) return;
  const { rival } = duel;
  const range = distance(other.position, ship.position);

  switch (duel.stage) {
    case 'apart':
      if (range > MEETING_RANGE || calmOf(world) > 0 || world.relaunchIn > 0 || ship.drive === 'warp') return;
      duel.stage = 'met';
      if (!duel.safe && inTheOpen(world) && pilot.escort.length > 0 && strengthOfEscort(pilot.escort) > strengthOfEscort(rival.escort) * TOO_WEAK
        && strengthOfEscort(pilot.escort) < strengthOfEscort(rival.escort) * TOO_STRONG && duel.roll() < RIVAL_ASKS) {
        duel.stage = 'challenged';
        duel.left = ANSWER_TIME;
        return news(world, 'challenged', events);
      }
      return news(world, 'met', events);
    case 'met': {
      if (!controls.challenge) {
        if (range > MEETING_RANGE * 1.6) duel.stage = 'apart';
        return;
      }
      const reason: DuelRefusal | null = duel.safe ? 'safe' : pilot.escort.length === 0 ? 'escort' : inTheOpen(world) ? null : 'place';
      if (reason) return void events.push({ type: 'duel-refused', reason });
      if (range > MEETING_RANGE * 1.6) return;
      if (strengthOfEscort(pilot.escort) < strengthOfEscort(rival.escort) * TOO_STRONG) return begin(world, events);
      const score = scoreOf(world, rival);
      score.retreats += 1;
      score.points += RETREAT_POINTS;
      duel.stage = 'done';
      dismiss(world, 'rival');
      return news(world, 'fled', events);
    }
    case 'challenged':
      duel.left -= dt;
      if (controls.challenge) {
        if (inTheOpen(world)) return begin(world, events);
        events.push({ type: 'duel-refused', reason: 'place' });
      }
      if (controls.decline || duel.left <= 0) retreat(world, events);
      return;
    case 'fight': {
      const { mine, theirs } = tally(world);
      if (world.relaunchIn > 0) return lose(world, events);
      if (theirs === 0) return win(world, events);
      if (mine === 0) return lose(world, events);
      if (controls.decline || ship.drive === 'warp' || world.haven || world.bubble || distance(ship.position, duel.arena) > ARENA) retreat(world, events);
      return;
    }
    case 'lost':
      duel.left -= dt;
      if (duel.left > 0) return;
      duel.stage = 'done';
      events.push({ type: 'banished' });
  }
};

/** Calls in the companions of one side around the ship they belong to. */
const call = (world: World, role: 'companion' | 'foe', escort: Escort, at: { position: Vec3; velocity: Vec3 }, facing: Vec3): void => {
  const side = normalize(cross(facing, Math.abs(facing.y) < 0.9 ? vec(0, 1, 0) : vec(1, 0, 0)));
  const up = cross(side, facing);
  crew(world, role).slice(0, escort.length).forEach((ship, i) => {
    ship.build = RANKS[escort[i]!]!;
    sendHome(ship);
    ship.position = ship.previousPosition = add(at.position, add(add(scale(side, (i % 2 ? 1 : -1) * (90 + 70 * Math.floor(i / 2))), scale(up, 25 + 20 * i)), scale(facing, 60)));
    ship.home = ship.position;
    ship.orientation = ship.previousOrientation = lookRotation(facing);
    ship.velocity = ship.matched = at.velocity;
    ship.mines = 0;
  });
};

const begin = (world: World, events: WorldEvent[]): void => {
  const { duel, ship, pilot } = world;
  const other = rivalShip(world)!;
  duel!.stage = 'fight';
  duel!.arena = ship.position;
  pilot.duelling = true;
  other.build = { ...other.build, damage: punchOf(duel!.rival!) };
  const way = normalize(sub(other.position, ship.position));
  call(world, 'companion', pilot.escort, ship, way);
  call(world, 'foe', duel!.rival!.escort, other, scale(way, -1));
  // Everybody starts with somebody to fight, so nobody turns on the pilot unless the pilot shoots at them.
  const [ours, theirs] = [crew(world, 'companion').filter((r) => r.alive), crew(world, 'foe').filter((r) => r.alive)];
  ours.forEach((r, i) => { r.foe = theirs[i % theirs.length]!; });
  [...theirs, other].forEach((r, i) => { r.foe = ours[i % ours.length]!; });
  news(world, 'begun', events);
};

const settle = (world: World): void => {
  world.pilot.duelling = false;
  dismiss(world, 'companion', 'foe');
  world.bolts = world.bolts.filter((b) => !b.duel);
};

const win = (world: World, events: WorldEvent[]): void => {
  const { duel, pilot } = world;
  const rival = duel!.rival!;
  news(world, 'won', events);
  pilot.score.wins += 1;
  pilot.score.points += strengthOfEscort(rival.escort) > strengthOfEscort(pilot.escort) ? UPSET_POINTS : WIN_POINTS;
  scoreOf(world, rival).losses += 1;
  settle(world);
  duel!.stage = 'done';
  // Now they are the one who has to go.
  dismiss(world, 'rival');
};

const lose = (world: World, events: WorldEvent[]): void => {
  const { duel, pilot } = world;
  news(world, 'lost', events);
  pilot.score.losses += 1;
  const theirs = scoreOf(world, duel!.rival!);
  theirs.wins += 1;
  theirs.points += WIN_POINTS;
  settle(world);
  pilot.escort = [];
  pilot.banished[world.def.id] = BANISHED_FOR;
  duel!.stage = 'lost';
  duel!.left = FAREWELL;
};

/** Counts a retreat, for turning down a challenge or for leaving a fight. Companions already shot down are gone. */
export const giveUp = (world: World): void => {
  const { duel, pilot } = world;
  if (!duel || (duel.stage !== 'challenged' && duel.stage !== 'fight')) return;
  if (duel.stage === 'fight') pilot.escort = pilot.escort.filter((_, i) => crew(world, 'companion')[i]!.alive);
  pilot.score.retreats += 1;
  pilot.score.points += RETREAT_POINTS;
  settle(world);
  duel.stage = 'done';
};

const retreat = (world: World, events: WorldEvent[]): void => {
  news(world, 'retreated', events);
  giveUp(world);
  const door = refuge(world);
  if (door) fallBack(world, door);
};

/** The nearest wormhole the pilot could know about. */
const refuge = (world: World): Place | null => {
  const near = (p: Place): number => distance(p.position, world.ship.position) + (isSealed(p) ? 1e7 : 0);
  return world.places.filter((p) => p.kind === 'wormhole' && (p.charted || p.detected || !p.hidden)).sort((a, b) => near(a) - near(b))[0] ?? null;
};

/** Puts the ship down in the bubble round a wormhole, facing away from it. */
const fallBack = (world: World, door: Place): void => {
  const { ship } = world;
  const { point, heading } = arrivalPoint(world.def, world.def.wormholes.find((w) => w.id === door.id)!);
  ship.position = ship.previousPosition = point;
  ship.orientation = ship.previousOrientation = lookRotation(heading);
  ship.velocity = scale(forwardOf(ship), 100);
  ship.angularVelocity = vec();
  ship.drive = 'normal';
  ship.warpCharge = 0;
  ship.throttle = 0;
  ship.engineCut = false;
  world.autopilot = null;
  world.swing = null;
  world.ride = null;
};
