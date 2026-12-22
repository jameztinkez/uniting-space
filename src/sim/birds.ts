import { type Beast, BEAST_HULL, beastEvent, createBeast, isNoticeable, makeFor } from './beasts';
import { damagePlayer, strikes } from './combat';
import { type Block, type Hull, fromHull, toHull } from './hulls';
import { type Vec3, add, clamp, cross, distance, dot, length, normalize, scale, sub, vec } from './math';
import { raisedShield } from './gear';
import type { Crate, Salvage } from './salvage';
import type { BirdDef, SystemDef } from './system';
import type { Place, World, WorldEvent } from './world';

/** A bird with wings a kilometre and a half across. It wants everyone to stay away from its nest. */
export interface Bird extends Beast {
  species: 'bird';
  def: BirdDef;
  nest: Place;
  mode: 'circling' | 'stalking' | 'winding' | 'striking' | 'climbing' | 'leaving';
  /** Seconds spent in this mode. */
  time: number;
  /** Seconds since it last saw the player. */
  blindFor: number;
}

const box = (x: number, y: number, z: number, w: number, h: number, l: number): Block => ({ at: vec(x, y, z), half: vec(w / 2, h / 2, l / 2) });
/** The nest as its hull sees it: a bowl facing +Z, with three eggs in it. */
export const NEST = { radius: 430, tube: 74, eggs: [vec(-120, -40, 0), vec(110, -90, 0), vec(20, 130, 0)], egg: 84 };
export const NEST_HULL: Hull = {
  blocks: [box(0, 0, -84, 640, 640, 30), box(0, 0, -84, 840, 300, 30), box(0, 0, -84, 300, 840, 30)],
  balls: NEST.eggs.map((at) => ({ at, radius: NEST.egg })),
  ring: { radius: NEST.radius, tube: NEST.tube },
  berth: null,
  rooms: [box(0, 0, 60, 700, 700, 270)],
};
export const NEST_REACH = 520;

/** How close to its nest a ship may come before it minds, and how far it will give chase. */
export const TERRITORY = 6500;
const CHASE = 11_000;
export const CIRCLE = { radius: 1700, height: 650, speed: 260 };
/** It waits up there before each dive. */
const PERCH = { away: 1500, up: 600 };
const STALK = 2.4;
/** It folds its wings and screams first, which is the time to get out of the way. */
export const WIND_UP = 1.3;
const DIVE = { extra: 950, turn: 0.5, longest: 4.5, reach: 62, damage: 55, throw: 420 };
const CLIMB = 3.2;
const REST = 100;

export const createBirds = (system: SystemDef, places: Place[]): Bird[] => system.birds.map((def) => {
  const nest = places.find((p) => p.id === def.id)!;
  const position = add(nest.position, vec(CIRCLE.radius, CIRCLE.height, 0));
  return { ...createBeast('bird', { id: `${def.id}-bird`, name: def.bird }, position, 85), species: 'bird', def, nest, mode: 'circling', time: 0, blindFor: 0 };
});

/** Treasure lies between the eggs. Everything shiny ends up here. */
export const hoard = (def: BirdDef, nest: Place, taken: string[]): Crate[] => {
  const spots = [vec(0, 0, -30), vec(-150, 130, -30), vec(170, 70, -30), vec(-10, -190, -30), vec(-230, 40, -30)];
  const loot: Salvage[] = [
    { kind: 'credits', count: def.credits },
    ...spots.slice(1).map((_, i): Salvage => ({ kind: 'goods', good: def.cargo[i % def.cargo.length]!, count: 4 })),
  ];
  return loot.flatMap((contents, i) => {
    const once = `${def.id}/${i}`;
    if (taken.includes(once) || contents.count === 0) return [];
    const position = fromHull(nest, spots[i]!);
    return [{ position, previousPosition: position, velocity: vec(), contents, life: Infinity, stowedIn: nest, once }];
  });
};

/** It has had enough for now, and leaves its nest to look after itself. */
export const driveOffBird = (bird: Bird, events: WorldEvent[]): void => {
  bird.alive = bird.hunting = false;
  bird.awayFor = REST;
  turnTo(bird, 'leaving');
  beastEvent(events, bird, 'driven-off');
};

const turnTo = (bird: Bird, mode: Bird['mode']): void => {
  bird.mode = mode;
  bird.time = 0;
};

const roundAndRound = (bird: Bird, dt: number): void => {
  const out = sub(bird.position, bird.nest.position);
  const flat = normalize(vec(out.x || 1, 0, out.z));
  const along = cross(flat, vec(0, 1, 0));
  const point = add(bird.nest.position, add(scale(flat, CIRCLE.radius), add(vec(0, CIRCLE.height, 0), scale(along, 900))));
  // Hurries home from far away, then settles down to a glide.
  makeFor(bird, point, clamp(length(out) * 0.12, CIRCLE.speed, 1400), 0.6, dt);
};

/** Bowls the ship over and sends it flying. */
const strike = (world: World, bird: Bird, events: WorldEvent[]): void => {
  const { ship } = world;
  ship.velocity = add(ship.velocity, scale(bird.heading, DIVE.throw));
  if (!raisedShield(world)) ship.angularVelocity = vec((world.random() - 0.5) * 9, (world.random() - 0.5) * 9, (world.random() - 0.5) * 14);
  beastEvent(events, bird, 'caught');
  damagePlayer(world, DIVE.damage, events);
  turnTo(bird, 'climbing');
};

export const stepBirds = (world: World, dt: number, events: WorldEvent[]): void => {
  for (const bird of world.birds) {
    const { ship } = world;
    bird.previousPosition = bird.position;
    bird.time += dt;
    bird.stunnedFor = Math.max(0, bird.stunnedFor - dt);
    if (bird.mode === 'leaving') {
      bird.awayFor -= dt;
      makeFor(bird, add(bird.position, vec(0, 5000, 3000)), bird.time < 25 ? 1300 : 0, 0.8, dt);
      if (bird.awayFor > 0) continue;
      bird.alive = true;
      bird.defences.hull = BEAST_HULL.bird;
      turnTo(bird, 'circling');
    }
    if (bird.stunnedFor > 0) {
      // Too dazed to steer, it glides straight on.
      if (bird.mode !== 'circling') turnTo(bird, 'climbing');
      makeFor(bird, add(bird.position, scale(bird.heading, 1000)), 300, 0, dt);
      continue;
    }

    const visible = isNoticeable(world);
    bird.blindFor = visible ? 0 : bird.blindFor + dt;
    const strayed = distance(ship.position, bird.nest.position);
    if (bird.mode === 'circling') {
      roundAndRound(bird, dt);
      // Shooting at it from outside annoys it just as much.
      const provoked = bird.defences.hull < BEAST_HULL.bird && bird.defences.sinceHit < 1;
      if (visible && (strayed < TERRITORY || (provoked && strayed < CHASE))) {
        bird.hunting = true;
        turnTo(bird, 'stalking');
        beastEvent(events, bird, 'seen');
      } else bird.defences.hull = Math.min(BEAST_HULL.bird, bird.defences.hull + 20 * dt);
      bird.defences.sinceHit += dt;
      continue;
    }
    bird.defences.sinceHit += dt;
    if (strayed > CHASE || bird.blindFor > 1.5) {
      bird.hunting = false;
      turnTo(bird, 'circling');
      if (world.relaunchIn <= 0) beastEvent(events, bird, 'lost');
      continue;
    }

    const offset = sub(ship.position, bird.position);
    const range = length(offset);
    const pace = length(ship.velocity);
    if (bird.mode === 'stalking') {
      const back = normalize(add(scale(offset, -1 / Math.max(1, range)), vec(0, 0.1, 0)));
      const perch = add(ship.position, add(scale(back, PERCH.away), vec(0, PERCH.up, 0)));
      makeFor(bird, perch, clamp(pace + distance(perch, bird.position) * 0.5, 350, 2300), 1.5, dt);
      if (bird.time > STALK && range < 2800) {
        turnTo(bird, 'winding');
        beastEvent(events, bird, 'strike');
      }
    } else if (bird.mode === 'winding') {
      // Hangs over its prey, turning to face it.
      makeFor(bird, ship.position, pace * 0.8 + 60, 2.6, dt);
      if (bird.time > WIND_UP) turnTo(bird, 'striking');
    } else if (bird.mode === 'striking') {
      const speed = Math.min(2400, pace * 0.75 + DIVE.extra);
      const lead = Math.min(1.2, range / speed);
      makeFor(bird, add(ship.position, scale(ship.velocity, lead)), speed, DIVE.turn, dt);
      if (world.relaunchIn <= 0 && strikes(bird, ship, DIVE.reach)) strike(world, bird, events);
      else if (bird.time > DIVE.longest || (bird.time > 0.5 && dot(sub(ship.position, bird.position), bird.heading) < -60)) turnTo(bird, 'climbing');
    } else {
      makeFor(bird, add(bird.position, add(scale(bird.heading, 1000), vec(0, 700, 0))), pace * 0.6 + 500, 0.9, dt);
      if (bird.time > CLIMB) turnTo(bird, 'stalking');
    }
    keepOffNest(bird);
  }
};

/** It never flies into its own nest. */
const keepOffNest = (bird: Bird): void => {
  const at = toHull(bird.nest, bird.position);
  const range = length(at);
  if (range > 0 && range < NEST_REACH + 60) bird.position = add(bird.nest.position, scale(sub(bird.position, bird.nest.position), (NEST_REACH + 60) / range));
};

/** Out of its sight, on the near side. */
export const watchingPoint = (world: World, nest: Place): Vec3 =>
  add(nest.position, scale(normalize(sub(world.ship.position, nest.position)), TERRITORY + 900));
