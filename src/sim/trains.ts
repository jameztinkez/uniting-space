import type { GoodId } from './goods';
import { type Hull, TRUCK, isInHull } from './hulls';
import { type Quat, type Vec3, add, cross, distance, dot, length, normalize, scale, standRotation, sub, vec } from './math';
import type { SystemDef, TrainDef } from './system';
import type { Place, World, WorldEvent } from './world';

/** A train on a track that goes round in a circle. Its place is the engine, and the trucks follow. */
export interface Train {
  def: TrainDef;
  place: Place;
  centre: Vec3;
  /** The way the track faces, and two directions in it to measure angles by. */
  up: Vec3;
  east: Vec3;
  north: Vec3;
  /** How far round the engine is, in radians, now and a step ago. */
  angle: number;
  previousAngle: number;
  /** Seconds that the player has kept it company, and how long until the driver has another parcel ready. */
  company: number;
  parcelIn: number;
}

export const TRAIN_SPEED = 150;
/** Metres from the middle of one truck to the next. */
export const COUPLING = 260;
/** How close a ship has to stay for the driver to notice, how closely it has to match speeds, and for how long. */
export const COMPANY = { range: 900, drift: 130, seconds: 5, again: 240 };
/** Half as wide as the track, with its sleepers. */
export const TRACK = 74;
/** Anything faster than this has gone past before the rails could matter. */
const TOO_FAST = 1500;

export const createTrains = (def: SystemDef, places: Place[]): Train[] => def.trains.map((source) => {
  // Tipped over about the x axis.
  const tilt = (source.tilt * Math.PI) / 180;
  const [up, east] = [vec(0, Math.cos(tilt), Math.sin(tilt)), vec(1, 0, 0)];
  const train: Train = {
    def: source, place: places.find((p) => p.id === source.id)!, centre: vec(...source.position), up, east, north: cross(east, up),
    angle: 0, previousAngle: 0, company: 0, parcelIn: 0,
  };
  settle(train);
  return train;
});

/** Where the track is this far round, and which way it goes there. */
export const alongTrack = ({ centre, east, north, up, def }: Train, angle: number): { position: Vec3; orientation: Quat; way: Vec3 } => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const way = add(scale(east, -s), scale(north, c));
  return { position: add(centre, scale(add(scale(east, c), scale(north, s)), def.radius)), orientation: standRotation(way, up), way };
};

/** The engine and every truck, from the front. */
export const carsOf = (train: Train, angle = train.angle): { position: Vec3; orientation: Quat; way: Vec3 }[] =>
  Array.from({ length: train.def.trucks + 1 }, (_, i) => alongTrack(train, angle - (i * COUPLING) / train.def.radius));

const settle = (train: Train): void => {
  const { position, orientation, way } = alongTrack(train, train.angle);
  Object.assign(train.place, { position, orientation, velocity: scale(way, TRAIN_SPEED) });
};

export const stepTrains = (world: World, dt: number, events: WorldEvent[]): void => {
  for (const train of world.trains) {
    train.previousAngle = train.angle;
    train.angle += (TRAIN_SPEED * dt) / train.def.radius;
    settle(train);
    train.parcelIn = Math.max(0, train.parcelIn - dt);
    const { ship } = world;
    const beside = carsOf(train).reduce((a, b) => (distance(a.position, ship.position) < distance(b.position, ship.position) ? a : b));
    const near = world.relaunchIn <= 0 && distance(beside.position, ship.position) < COMPANY.range && length(sub(ship.velocity, scale(beside.way, TRAIN_SPEED))) < COMPANY.drift;
    if (!near || train.parcelIn > 0) {
      train.company = 0;
      continue;
    }
    if (train.company === 0) events.push({ type: 'train', place: train.place, phase: 'noticed' });
    train.company += dt;
    if (train.company < COMPANY.seconds) continue;
    train.company = 0;
    train.parcelIn = COMPANY.again;
    const cargo = train.def.cargo;
    const good: GoodId = cargo[Math.floor(world.random() * cargo.length)]!;
    // Thrown well clear of the track, and towards whoever is waiting for it.
    const position = add(ship.position, scale(normalize(sub(beside.position, ship.position)), 60));
    world.crates.push({ position, previousPosition: position, velocity: ship.velocity, contents: { kind: 'goods', good, count: 3 + Math.floor(world.random() * 4) }, life: 120, stowedIn: null });
    events.push({ type: 'train', place: train.place, phase: 'parcel' });
  }
};

/** The closest point of the track to somewhere. */
export const nearestTrack = ({ centre, up, def }: Train, point: Vec3): Vec3 => {
  const offset = sub(point, centre);
  const flat = sub(offset, scale(up, dot(offset, up)));
  return add(centre, scale(length(flat) > 1 ? normalize(flat) : vec(1, 0, 0), def.radius));
};

/** The solid parts of a train near a point: the closest bit of track, as a ball, and any trucks. */
export const trainAt = (train: Train, point: Vec3, velocity: Vec3): { rail: Vec3 | null; trucks: { position: Vec3; orientation: Quat; hull: Hull; way: Vec3 }[] } => {
  if (Math.abs(distance(point, train.centre) - train.def.radius) > 500 || length(velocity) > TOO_FAST) return { rail: null, trucks: [] };
  return { rail: nearestTrack(train, point), trucks: carsOf(train).filter((c) => distance(c.position, point) < 400).map((c) => ({ ...c, hull: TRUCK })) };
};

export const isInTrain = (train: Train, point: Vec3): boolean => trainAt(train, point, vec()).trucks.some((t) => isInHull(t, point));
