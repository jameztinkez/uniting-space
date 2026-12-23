import { type Beast, BEAST_HULL, beastEvent, createBeast, makeFor } from './beasts';
import { damagePlayer } from './combat';
import { type Vec3, add, angleBetween, clamp, distance, length, lerp, lookRotation, normalize, scale, slerp, sub, vec } from './math';
import type { Salvage } from './salvage';
import { bounce } from './solids';
import type { SystemDef, WormDef } from './system';
import type { Place, World, WorldEvent } from './world';

/** A worm over two kilometres long that lives among the rocks. It is blind, and hunts by sound: a ship that drifts is not there. */
export interface Worm extends Beast {
  species: 'worm';
  def: WormDef;
  field: Place;
  mode: 'prowling' | 'hunting' | 'winding' | 'lunging' | 'passing' | 'holding' | 'leaving';
  /** Seconds spent in this mode. */
  time: number;
  /** Where it is heading while it has nothing better to do. */
  wander: Vec3;
  /** Where it last heard something, and how many seconds ago. */
  heard: Vec3;
  quietFor: number;
  /** The way its head has come, newest first. */
  trail: Vec3[];
  /** Points along its middle, from the head back, now and a step ago. */
  spine: Vec3[];
  previousSpine: Vec3[];
  /** What the player has done to it from the inside. */
  heartburn: number;
}

export const WORM = { links: 46, spacing: 50, thick: 92, throat: 60, gullet: 5 };
const STRIDE = 12;
/** It keeps to its own field, and gives chase only this far past the edge. */
const LEASH = 1500;
const PROWL = 170;
const HUNT = 640;
const LUNGE = { range: 1050, speed: 1500, turn: 0.3, seconds: 1.5, reach: 105 };
/** It rears back with its mouth open first. */
export const REAR = 1;
/** Seconds of silence before it forgets about whatever it heard. */
export const FORGETS = 8;
const PASS = 4;
const REST = 150;
/** What being swallowed does, and what it takes to be let out. */
export const BELLY = { every: 0.7, damage: 7, enough: 110, longest: 15 };

/** How far away the player can be heard. A ship with its engine cut makes no sound at all. */
export const loudness = (world: World, events: WorldEvent[]): number => {
  const { ship } = world;
  if (world.relaunchIn > 0 || world.haven || world.bubble || ship.drive === 'warp') return 0;
  if (ship.drive === 'charging' || events.some((e) => e.type === 'shot' && e.from === 'player')) return 5500;
  if (ship.thrusterActive) return 4500;
  return ship.engineCut ? 0 : 900 + length(ship.velocity) * 5;
};

const spineOf = (head: Vec3, trail: Vec3[]): Vec3[] => {
  const points = [head];
  let from = head;
  let owed = WORM.spacing;
  for (const next of trail) {
    let gap = distance(from, next);
    while (gap >= owed && points.length < WORM.links) {
      from = lerp(from, next, owed / gap);
      points.push(from);
      gap -= owed;
      owed = WORM.spacing;
    }
    if (points.length === WORM.links) break;
    owed -= gap;
    from = next;
  }
  while (points.length < WORM.links) points.push(from);
  return points;
};

/** Lays the whole worm out in a line behind its head. */
const stretchOut = (worm: Worm): void => {
  worm.trail = Array.from({ length: Math.ceil((WORM.links * WORM.spacing) / STRIDE) + 2 }, (_, i) => sub(worm.position, scale(worm.heading, i * STRIDE)));
  worm.spine = worm.previousSpine = spineOf(worm.position, worm.trail);
};

export const createWorms = (system: SystemDef, places: Place[]): Worm[] => system.worms.map((def) => {
  const field = places.find((p) => p.id === def.field)!;
  const position = add(field.position, vec(0, 0, field.radius * 0.5));
  const worm: Worm = {
    ...createBeast('worm', def, position, 115), species: 'worm', def, field, mode: 'prowling', time: 0, wander: position, heard: position,
    quietFor: Infinity, trail: [], spine: [], previousSpine: [], heartburn: 0,
  };
  stretchOut(worm);
  return worm;
});

const turnTo = (worm: Worm, mode: Worm['mode']): void => {
  worm.mode = mode;
  worm.time = 0;
};

/** It has had enough. Everything it ever swallowed comes up again on the way out. */
export const driveOffWorm = (world: World, worm: Worm, events: WorldEvent[]): void => {
  if (world.swallowedBy === worm) spitOut(world, worm, events);
  worm.alive = worm.hunting = false;
  worm.awayFor = REST;
  turnTo(worm, 'leaving');
  const loot: Salvage[] = [{ kind: 'credits', count: worm.def.credits }, ...worm.def.cargo.map((good): Salvage => ({ kind: 'goods', good, count: 4 }))];
  loot.forEach((contents, i) => {
    const once = `${worm.id}/${i}`;
    if (contents.count === 0 || world.pilot.taken.includes(once)) return;
    const roll = world.random;
    world.crates.push({
      position: worm.position, previousPosition: worm.position, contents, stowedIn: null, once, life: 240,
      velocity: scale(vec(roll() - 0.5, roll() - 0.5, roll() - 0.5), 110),
    });
  });
  beastEvent(events, worm, 'driven-off');
};

const swallow = (world: World, worm: Worm, events: WorldEvent[]): void => {
  world.swallowedBy = worm;
  world.autopilot = null;
  worm.heartburn = 0;
  turnTo(worm, 'holding');
  beastEvent(events, worm, 'swallowed');
};

const spitOut = (world: World, worm: Worm, events: WorldEvent[]): void => {
  const { ship } = world;
  world.swallowedBy = null;
  ship.position = ship.previousPosition = add(worm.position, scale(worm.heading, 190));
  ship.velocity = scale(worm.heading, 520);
  turnTo(worm, 'passing');
  worm.hunting = false;
  worm.quietFor = Infinity;
  beastEvent(events, worm, 'spat-out');
};

/** The ship lies in its throat, pointing at the way out, and goes wherever the worm goes. */
const holdPlayer = (world: World, worm: Worm, dt: number, events: WorldEvent[]): void => {
  const { ship } = world;
  ship.drive = 'normal';
  ship.warpCharge = 0;
  // Anything fired in here hits the worm.
  const own = [...world.bolts.filter((b) => b.from === 'player'), ...world.torpedoes, ...world.mines.filter((m) => m.from === 'player')];
  worm.heartburn += own.reduce((sum, shot) => sum + ('damage' in shot ? shot.damage : 120), 0);
  if (own.length > 0) {
    events.push({ type: 'hit', layer: 'hull', onPlayer: false, position: add(ship.position, scale(worm.heading, 60)), velocity: worm.velocity });
    world.bolts = world.bolts.filter((b) => b.from !== 'player');
    world.torpedoes = [];
    world.mines = world.mines.filter((m) => m.from !== 'player');
  }
  ship.position = worm.spine[WORM.gullet]!;
  ship.velocity = worm.velocity;
  ship.orientation = slerp(ship.orientation, lookRotation(normalize(sub(worm.spine[WORM.gullet - 3]!, ship.position))), 1 - Math.exp(-5 * dt));
  ship.angularVelocity = vec();
  if (worm.heartburn >= BELLY.enough || worm.time > BELLY.longest) {
    worm.defences.hull -= worm.heartburn;
    if (worm.defences.hull <= 0) driveOffWorm(world, worm, events);
    else spitOut(world, worm, events);
  } else if (Math.floor(worm.time / BELLY.every) > Math.floor((worm.time - dt) / BELLY.every)) {
    damagePlayer(world, BELLY.damage, events);
    if (world.relaunchIn > 0) world.swallowedBy = null;
  }
};

/** Rocks in the way are food. */
const eatRocks = (world: World, worm: Worm, events: WorldEvent[]): void => {
  if (distance(worm.position, worm.field.position) > worm.field.radius * 1.2) return;
  const rocks = world.rocks.get(worm.field.id)!;
  const at = sub(worm.position, worm.field.position);
  const eaten = rocks.findIndex((r) => distance(r.position, at) < r.radius + WORM.thick * 0.8);
  if (eaten < 0) return;
  const [rock] = rocks.splice(eaten, 1);
  events.push({ type: 'rock-eaten', field: worm.field, rock: rock! });
  events.push({ type: 'explosion', position: add(worm.field.position, rock!.position), velocity: scale(worm.velocity, 0.3), size: 30 + rock!.radius * 0.5 });
};

export const stepWorms = (world: World, dt: number, events: WorldEvent[]): void => {
  const { ship } = world;
  const noise = loudness(world, events);
  for (const worm of world.worms) {
    worm.previousPosition = worm.position;
    worm.time += dt;
    worm.defences.sinceHit += dt;
    worm.stunnedFor = Math.max(0, worm.stunnedFor - dt);
    think(world, worm, noise, dt, events);
    crawl(worm);
    if (worm.alive) eatRocks(world, worm, events);
    if (worm.mode === 'holding') holdPlayer(world, worm, dt, events);
    else if (worm.alive && world.relaunchIn <= 0) {
      if (worm.mode === 'lunging' && distance(worm.position, ship.position) < LUNGE.reach) swallow(world, worm, events);
      else if (distance(worm.position, ship.position) < WORM.links * WORM.spacing + 200) for (const link of worm.spine) bounce(ship, link, WORM.thick + 8, worm.velocity);
    }
  }
};

/** Pulls the rest of the body along the way the head has gone. */
const crawl = (worm: Worm): void => {
  if (distance(worm.trail[0]!, worm.position) > STRIDE) {
    worm.trail.unshift(worm.position);
    worm.trail.length = Math.min(worm.trail.length, Math.ceil((WORM.links * WORM.spacing) / STRIDE) + 8);
  }
  worm.previousSpine = worm.spine;
  worm.spine = spineOf(worm.position, worm.trail);
};

const think = (world: World, worm: Worm, noise: number, dt: number, events: WorldEvent[]): void => {
  const { ship } = world;
  if (worm.mode === 'leaving') {
    worm.awayFor -= dt;
    makeFor(worm, add(worm.position, vec(2000, -5000, 0)), worm.time < (worm.def.look === 'eel' ? 9 : 30) ? 900 : 0, 0.7, dt);
    if (worm.awayFor > 0) return;
    worm.alive = true;
    worm.defences.hull = BEAST_HULL.worm;
    turnTo(worm, 'prowling');
  }
  if (worm.stunnedFor > 0) return makeFor(worm, worm.position, 40, 0, dt);

  const strayed = distance(ship.position, worm.field.position) - worm.field.radius;
  const loud = strayed < LEASH && distance(ship.position, worm.position) < noise;
  worm.quietFor = loud ? 0 : worm.quietFor + dt;
  if (loud) worm.heard = ship.position;

  switch (worm.mode) {
    case 'prowling': {
      if (loud) {
        worm.hunting = true;
        turnTo(worm, 'hunting');
        beastEvent(events, worm, 'seen');
        return;
      }
      worm.defences.hull = Math.min(BEAST_HULL.worm, worm.defences.hull + 10 * dt);
      if (distance(worm.wander, worm.position) < 500 || worm.time > 40) {
        const roll = (): number => (world.random() - 0.5) * 1.5 * worm.field.radius;
        worm.wander = add(worm.field.position, vec(roll(), roll() * 0.5, roll()));
        worm.time = 0;
      }
      // Hurries home if it is a long way off, and never swims quite straight.
      const away = distance(worm.position, worm.field.position) - worm.field.radius;
      const sway = scale(vec(Math.sin(world.time * 0.55), Math.cos(world.time * 0.4), Math.sin(world.time * 0.3)), 500);
      return makeFor(worm, add(worm.wander, away > 0 ? vec() : sway), clamp(PROWL + away * 0.1, PROWL, 1500), 0.4, dt);
    }
    case 'hunting': {
      if (worm.quietFor > FORGETS || strayed > LEASH) {
        worm.hunting = false;
        turnTo(worm, 'prowling');
        if (world.relaunchIn <= 0) beastEvent(events, worm, 'lost');
        return;
      }
      makeFor(worm, worm.heard, loud ? HUNT : 300, 0.7, dt);
      const way = sub(worm.heard, worm.position);
      if (worm.time > 1.5 && worm.quietFor < 0.5 && length(way) < LUNGE.range && angleBetween(normalize(way), worm.heading) < 0.6) {
        turnTo(worm, 'winding');
        beastEvent(events, worm, 'strike');
      }
      return;
    }
    case 'winding':
      makeFor(worm, worm.heard, 90, 1.6, dt);
      if (worm.time > REAR) turnTo(worm, 'lunging');
      return;
    case 'lunging': {
      // Only what it can hear can it follow. Otherwise it goes for the place the sound came from.
      const lead = loud ? scale(ship.velocity, Math.min(0.8, distance(ship.position, worm.position) / LUNGE.speed)) : vec();
      makeFor(worm, add(worm.heard, lead), LUNGE.speed, distance(worm.heard, worm.position) < 150 ? 0 : LUNGE.turn, dt);
      if (worm.time > LUNGE.seconds) turnTo(worm, 'passing');
      return;
    }
    case 'passing':
      makeFor(worm, add(worm.position, add(scale(worm.heading, 1000), vec(0, 250, 0))), 420, 0.4, dt);
      if (worm.time > PASS) turnTo(worm, worm.hunting ? 'hunting' : 'prowling');
      return;
    case 'holding':
      makeFor(worm, add(worm.field.position, scale(normalize(vec(Math.sin(worm.time), 0.3, Math.cos(worm.time))), 1500)), 380, 0.5, dt);
  }
};
