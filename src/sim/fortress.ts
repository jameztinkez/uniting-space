import { damagePlayer, destroyPlayer } from './combat';
import { isCloaked } from './gear';
import { type Armed, GUN_HEIGHT, type Gun, createGuns, fireAtPlayer, mendGuns, wasLeftAlone } from './guns';
import { CORE_CAGE, FORTRESS, type Hull, MAST, fromHull } from './hulls';
import { type Vec3, add, closestToOrigin, distance, dot, normalize, rotate, scale, sub, vec } from './math';
import type { FortressDef, SystemDef } from './system';
import type { Place, World, WorldEvent } from './world';

/**
 * An enemy station the size of a small moon. Its masts hold a field across the one way in: a shaft at the bottom of
 * the trench round its middle, which leads to the core. Break the core and there is not long to get out.
 */
export interface Fortress extends Armed {
  def: FortressDef;
  stage: 'shut' | 'open' | 'breaking' | 'gone';
  /** Seconds until it goes up, once its core is broken. */
  left: number;
  great: GreatGun;
}

/** The gun in its great eye. It aims well at anything that keeps still. */
export interface GreatGun {
  phase: 'cooling' | 'charging' | 'firing';
  left: number;
  /** Which way it points. */
  way: Vec3;
}

export const GREAT_GUN = {
  /** It cannot hit anything closer than this, nor further away. */
  from: 2200, reach: 8000,
  charge: 4, firing: 0.7, cooling: 9,
  /** It stops following its target this long before it fires. */
  settles: 0.9,
  width: 60, damage: 80,
} as const;
export const FUSE = 26;
/** Anyone this close when it goes up goes with it. */
export const BLAST_REACH = FORTRESS.radius + 2600;
/** For somebody else to be told about, so autopilots stop outside it. */
export const FORTRESS_REACH = FORTRESS.radius + GREAT_GUN.reach;

const DEGREE = Math.PI / 180;
/** A spot on a ball round the middle, so many degrees round from the shaft and up from the trench. */
const spot = (round: number, up: number): Vec3 =>
  vec(Math.sin(round * DEGREE) * Math.cos(up * DEGREE), Math.sin(up * DEGREE), Math.cos(round * DEGREE) * Math.cos(up * DEGREE));

const MASTS = [[-34, 21], [34, 21], [-27, -24], [27, -24]].map(([round, up]) => spot(round!, up!));
export const GREAT_EYE = spot(0, 42);
const OUTSIDE = [
  [-16, 11], [16, 11], [-13, -13], [13, -13], [-40, 9], [40, 9], [-44, -17], [44, -17], [-20, 30], [20, 30], [0, -34], [-75, 16], [75, 16], [130, 24], [-130, -20], [180, 12],
].map(([round, up]) => spot(round!, up!));
/** These stand on the floor of the trench and look along it. */
const TRENCH = [-62, -40, -22, -9, 9, 22, 40, 62].map((round) => spot(round, 0));

export const createFortresses = (def: SystemDef, places: Place[], taken: string[]): Fortress[] =>
  def.fortresses.map((source) => {
    const place = places.find((p) => p.id === source.id)!;
    const gone = taken.includes(goneMark(def.id, source.id));
    const floor = FORTRESS.radius - FORTRESS.trench.depth;
    const fortress: Fortress = {
      def: source, place, stage: gone ? 'gone' : 'shut', left: 0, firing: false, unseenFor: 0,
      great: { phase: 'cooling', left: 3, way: rotate(place.orientation, GREAT_EYE) },
      guns: [
        ...createGuns(source, 'turret', [
          ...OUTSIDE.map((up) => ({ at: scale(up, FORTRESS.radius), up })), ...TRENCH.map((up) => ({ at: scale(up, floor), up })),
        ]),
        ...createGuns(source, 'mast', MASTS.map((up) => ({ at: scale(up, FORTRESS.radius + MAST.rise - GUN_HEIGHT), up }))),
        ...createGuns(source, 'core', [{ at: vec(0, -GUN_HEIGHT, 0), up: vec(0, 1, 0) }]),
      ],
    };
    mendGuns(fortress);
    if (gone) for (const gun of fortress.guns) gun.alive = false;
    place.hull = hullOf(fortress);
    return fortress;
  });

export const goneMark = (system: string, id: string): string => `${system}/${id}/gone`;
export const mastsOf = (f: Fortress): Gun[] => f.guns.filter((g) => g.part === 'mast' && g.alive);

/** Its shape as it is now: masts vanish as they are shot away, and the way in opens once none are left. */
const hullOf = ({ stage, guns }: Fortress): Hull => {
  if (stage === 'gone') return FORTRESS.wreck;
  const masts = guns.filter((g) => g.part === 'mast' && g.alive).map((g) => ({ at: add(g.mount, scale(g.up, GUN_HEIGHT)), radius: MAST.radius }));
  const balls = stage === 'breaking' ? masts : [...masts, { at: vec(), radius: CORE_CAGE }];
  return { blocks: stage === 'shut' ? [FORTRESS.field] : [], balls, bore: FORTRESS, berth: null };
};

/** What can be shot at just now. The core is out of reach behind the field, until it falls. */
export const exposed = (world: World, { place, guns, stage }: Fortress): Gun[] =>
  stage === 'gone' || distance(place.position, world.ship.position) > FORTRESS_REACH * 1.5 ? [] : guns.filter((g) => g.part !== 'core' || stage === 'open');

/** Where the shaft begins, at the bottom of the trench. */
export const shaftMouth = ({ place }: Fortress): Vec3 => fromHull(place, vec(0, 0, FORTRESS.radius + 60));

/** What losing one of its guns means for the rest of it. */
export const weaken = (fortress: Fortress, gun: Gun, events: WorldEvent[]): void => {
  const { place } = fortress;
  if (gun.part === 'mast') {
    const left = mastsOf(fortress).length;
    if (left === 0) fortress.stage = 'open';
    events.push({ type: 'fortress', place, phase: left === 0 ? 'open' : 'mast', left });
  }
  if (gun.part === 'core') {
    fortress.stage = 'breaking';
    fortress.left = FUSE;
    events.push({ type: 'fortress', place, phase: 'breaking', left: FUSE });
  }
  place.hull = hullOf(fortress);
};

export const stepFortresses = (world: World, dt: number, events: WorldEvent[]): void => {
  for (const fortress of world.fortresses) {
    const { place, stage } = fortress;
    if (stage === 'gone') continue;
    if (stage === 'breaking') {
      breakUp(world, fortress, dt, events);
      continue;
    }
    if (fireAtPlayer(world, fortress, dt, events)) events.push({ type: 'fortress', place, phase: 'firing', left: mastsOf(fortress).length });
    aimGreatGun(world, fortress, dt, events);
    if (fortress.guns.every((g) => g.alive) || !wasLeftAlone(world, fortress, dt)) continue;
    fortress.stage = 'shut';
    mendGuns(fortress);
    place.hull = hullOf(fortress);
  }
};

const breakUp = (world: World, fortress: Fortress, dt: number, events: WorldEvent[]): void => {
  const { place, def } = fortress;
  fortress.firing = false;
  fortress.left -= dt;
  const { random } = world;
  // Fires break out faster and faster, inside as well as out.
  if (random() < dt * (3 + (1 - fortress.left / FUSE) * 9)) {
    const way = normalize(vec(random() - 0.5, random() - 0.5, random() - 0.5));
    const at = random() < 0.4 ? fromHull(place, vec((random() - 0.5) * 180, (random() - 0.5) * 180, 700 + random() * 2700)) : add(place.position, scale(way, FORTRESS.radius));
    events.push({ type: 'explosion', position: at, velocity: vec(), size: 60 + random() * 260 });
  }
  if (fortress.left > 0) return;
  fortress.stage = 'gone';
  fortress.left = 0;
  for (const gun of fortress.guns) gun.alive = false;
  place.hull = hullOf(fortress);
  world.pilot.taken.push(goneMark(world.def.id, def.id));
  world.pilot.credits += def.bounty;
  const near = distance(place.position, world.ship.position) < BLAST_REACH;
  events.push({ type: 'fortress', place, phase: 'gone', left: 0 });
  events.push({ type: 'explosion', position: place.position, velocity: vec(), size: 2600 });
  for (const raider of world.raiders) if (raider.alive && distance(raider.position, place.position) < BLAST_REACH) raider.defences.hull = Math.min(raider.defences.hull, 1);
  if (near && world.relaunchIn <= 0) destroyPlayer(world, events);
  // What the crew were sitting on. It waits there for whoever did this.
  for (let i = 0; i < 12; i++) {
    const position = add(place.position, scale(normalize(vec(random() - 0.5, random() - 0.5, random() - 0.5)), 300 + random() * 500));
    world.crates.push({
      position, previousPosition: position, velocity: vec(), life: Infinity, stowedIn: null,
      contents: i === 0 ? { kind: 'torpedoes', count: 6 } : { kind: 'goods', good: def.cargo[i % def.cargo.length]!, count: 3 + Math.floor(random() * 4) },
    });
  }
};

/** Where the great gun shoots from. */
export const greatEye = ({ place }: Fortress): Vec3 => fromHull(place, scale(GREAT_EYE, FORTRESS.radius + 20));

const aimGreatGun = (world: World, fortress: Fortress, dt: number, events: WorldEvent[]): void => {
  const { great, place } = fortress;
  const { ship } = world;
  const eye = greatEye(fortress);
  const offset = sub(ship.position, eye);
  const range = distance(ship.position, eye);
  const way = scale(offset, 1 / Math.max(1, range));
  const sees = world.relaunchIn <= 0 && !world.haven && !world.bubble && !world.cloud && world.sphere?.id === (place.enclosure ?? undefined) && !isCloaked(world)
    && range > GREAT_GUN.from && range < GREAT_GUN.reach && dot(way, rotate(place.orientation, GREAT_EYE)) > 0.15;
  great.left -= dt;
  if (great.phase === 'charging' && great.left > GREAT_GUN.settles && sees) great.way = way;
  if (great.phase === 'cooling' && (great.left > 0 || !sees)) {
    great.left = Math.max(0, great.left);
    return;
  }
  if (great.phase !== 'cooling' && great.left > 0) return;
  if (great.phase === 'cooling') {
    great.phase = 'charging';
    great.left = GREAT_GUN.charge;
    great.way = way;
    events.push({ type: 'fortress', place, phase: 'charging', left: GREAT_GUN.charge });
  } else if (great.phase === 'charging') {
    great.phase = 'firing';
    great.left = GREAT_GUN.firing;
    events.push({ type: 'fortress', place, phase: 'fired', left: 0 });
    const end = sub(add(eye, scale(great.way, GREAT_GUN.reach * 1.6)), ship.position);
    if (world.relaunchIn <= 0 && closestToOrigin(scale(offset, -1), end) < GREAT_GUN.width) damagePlayer(world, GREAT_GUN.damage, events);
  } else {
    great.phase = 'cooling';
    great.left = GREAT_GUN.cooling;
  }
};
