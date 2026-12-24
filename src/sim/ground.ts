import type { Vec3 } from './math';
import { add, clamp, dot, normalize, scale, sub, vec } from './math';
import { createRng } from './rng';
import type { Theme } from './themes';
import { type Scenery, createScenery } from './scenery';
import { type Sight, type SightDef, buildSights } from './sights';

export const GROUND_KINDS = ['terran', 'desert', 'ice', 'lava', 'cloud'] as const;
export type GroundKind = (typeof GROUND_KINDS)[number];

/** What a planet's surface is made from. The same numbers always give the same hills. */
export interface GroundDef {
  /** The system and planet this is the surface of. */
  system: string;
  planet: string;
  kind: GroundKind;
  seed: number;
  /** Decides what people have built there, and what grows. */
  theme?: Theme | undefined;
  /** The share of it under the sea, and how high its mountains stand, both 0 to 1. */
  wet: number;
  rugged: number;
  /** Trees stand in straight lines. */
  rows: boolean;
  /** Which way the sun is. */
  sun: [number, number, number];
  /** Places levelled so that something can stand there. */
  pads: { x: number; z: number; radius: number }[];
  /** The great big things that are worth a visit, and the way round them all, marked with lamps. */
  sights: SightDef[];
  trail: [number, number][];
}

/** The surface under a ship, in metres. Zero is sea level. */
export interface Ground {
  def: GroundDef;
  /** The lie of the land, below zero under the sea. */
  height(x: number, z: number): number;
  /** What a ship would hit: the land, or the sea over it. */
  surface(x: number, z: number): number;
  /** Which way is straight out of the surface. */
  slope(x: number, z: number): Vec3;
  /** The trees and rocks on one plot of it. */
  scenery: Scenery;
  sights: Sight[];
}

/** Ships under power ride this far off the ground, however hard they are flown at it. */
export const CUSHION = 16;
/** Above this, a ship is back in space. */
export const CEILING = 9000;
/** This far from the middle, the weather closes in and turns ships back. */
export const EDGE = 18_000;
/** How deep into the weather a ship can get. */
const DEPTH = 1600;
/** Metres per second per second. It only matters with the engine cut. */
export const GRAVITY = 42;
/** Falling on to the ground faster than this destroys a ship. */
export const HARD_LANDING = 30;
/** Air holds ships back: the share of its speed in space that a ship can reach. */
export const AIR_SPEED = 0.7;

type Noise2 = (x: number, z: number) => number;

/** Smooth noise over a plane, from -1 to 1. */
const createNoise2 = (seed: number): Noise2 => {
  const rng = createRng(seed);
  // A plain loop, as this is done for every planet whenever the game loads.
  const values = new Float32Array(65_536);
  for (let i = 0; i < values.length; i++) values[i] = rng() * 2 - 1;
  return (x, z) => {
    const [ix, iz] = [Math.floor(x), Math.floor(z)];
    const [fx, fz] = [x - ix, z - iz];
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const [west, east] = [ix & 255, (ix + 1) & 255];
    const [near, far] = [(iz & 255) << 8, ((iz + 1) & 255) << 8];
    const a = values[near + west]!;
    const b = values[near + east]!;
    const c = values[far + west]!;
    const d = values[far + east]!;
    return a + (b - a) * u + (c - a + (a - b - c + d) * u) * v;
  };
};

const smooth = (lo: number, hi: number, v: number): number => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

/** The land as it was before anybody levelled any of it. */
export const createLie = (def: Pick<GroundDef, 'seed' | 'kind' | 'wet' | 'rugged'>): Noise2 => {
  const noise = createNoise2(def.seed);
  // Turning each layer keeps the grid of the noise from showing.
  const layers = (x: number, z: number, count: number, ridged = false): number => {
    let [sum, total, size] = [0, 0, 1];
    for (let i = 0; i < count; i++) {
      const n = noise(x, z);
      sum += (ridged ? 1 - Math.abs(n) * 2 : n) * size;
      total += size;
      size *= 0.5;
      [x, z] = [x * 1.62 - z * 1.18 + 31.7, x * 1.18 + z * 1.62 + 11.3];
    }
    return sum / total;
  };

  const lie: Record<GroundKind, Noise2> = {
    terran: (x, z) => {
      const land = layers(x / 9000, z / 9000, 4) + 0.28 - def.wet * 0.75;
      const inland = smooth(0.02, 0.3, land);
      const peaks = Math.max(0, layers(x / 5200 + 7, z / 5200, 6, true)) ** 2;
      return land * 700 + inland * (layers(x / 1500, z / 1500 + 40, 4) * 130 + peaks * smooth(0.12, 0.5, land) * 4200 * def.rugged);
    },
    desert: (x, z) => {
      const land = layers(x / 6000, z / 6000, 5);
      // Flat-topped mesas in two steps, with dunes rolling between them.
      const mesa = smooth(0.1, 0.16, land) * 330 + smooth(0.27, 0.32, land) * 420;
      const dunes = Math.max(0, layers(x / 900 + z / 2600, z / 1500, 3, true)) * 85;
      return 60 + land * 160 + mesa * (0.4 + def.rugged) + dunes * (1 - smooth(0.08, 0.14, land)) + layers(x / 500, z / 500, 3) * 14;
    },
    ice: (x, z) => {
      const land = layers(x / 8000, z / 8000, 4) + 0.2 - def.wet * 0.6;
      const spurs = Math.max(0, layers(x / 3600, z / 3600 + 9, 6, true));
      // Long cracks run through the ice.
      const crack = smooth(0.955, 0.995, 1 - Math.abs(noise(x / 2600 + 3, z / 4200)));
      return land * 480 + spurs ** 1.6 * smooth(0, 0.3, land) * 2900 * def.rugged - crack * 260 * smooth(0.02, 0.1, land);
    },
    lava: (x, z) => {
      const land = layers(x / 5000, z / 5000, 5) + 0.16 - def.wet * 0.5;
      const crags = Math.abs(layers(x / 1700, z / 1700, 5, true));
      // A volcano now and then, with a hole in the top.
      const cone = noise(x / 5600 + 60, z / 5600);
      const mountain = smooth(0.35, 0.85, cone) * 1700 - smooth(0.82, 0.95, cone) * 900;
      return land * 600 + smooth(0, 0.15, land) * crags * 420 * def.rugged + mountain * def.rugged;
    },
    // Tall islands of rock, standing in a sea of cloud.
    cloud: (x, z) => {
      const land = layers(x / 3400, z / 3400, 4) + 0.06 - def.wet * 0.3;
      const wall = smooth(0.02, 0.09, land);
      return -90 + land * 160 + wall * (260 + 700 * def.rugged * (0.55 + 0.45 * noise(x / 4100 + 20, z / 4100))) + wall * layers(x / 700, z / 700 + 5, 4) * 90;
    },
  };

  return lie[def.kind];
};

export const createGround = (def: GroundDef, natural = createLie(def)): Ground => {
  const pads = def.pads.map((p) => ({ ...p, level: Math.max(35, natural(p.x, p.z)) }));
  const height = (x: number, z: number): number => {
    let h = natural(x, z);
    for (const { x: px, z: pz, radius, level } of pads) {
      const range = Math.hypot(x - px, z - pz);
      if (range < radius * 2.2) h += (level - h) * (1 - smooth(radius, radius * 2.2, range));
    }
    return h;
  };
  const surface = (x: number, z: number): number => Math.max(0, height(x, z));
  let sights: Sight[] | null = null;
  return {
    def, height, surface, scenery: createScenery(def, height),
    // Only built when somebody goes there. Every planet is laid out when the game starts.
    get sights() { return sights ??= buildSights(def, height); },
    slope: (x, z) => normalize(vec(surface(x - 12, z) - surface(x + 12, z), 24, surface(x, z - 12) - surface(x, z + 12))),
  };
};

interface Mover {
  position: Vec3;
  velocity: Vec3;
}

/** Keeps something above the ground, sliding along it. Returns how fast it was going into the surface. */
export const skim = (ground: Ground, mover: Mover, clearance = CUSHION): number => {
  const { x, y, z } = mover.position;
  const floor = ground.surface(x, z) + clearance;
  if (y >= floor) return 0;
  mover.position = vec(x, floor, z);
  const out = ground.slope(x, z);
  const inward = Math.max(0, -dot(mover.velocity, out));
  mover.velocity = add(mover.velocity, scale(out, inward));
  return inward;
};

/** How far into the weather at the edge something is, from 0 to 1. */
export const stormAt = ({ x, z }: Vec3): number => clamp((Math.hypot(x, z) - EDGE) / DEPTH, 0, 1);

/** The weather blows whatever flies into it back the way it came, harder the further in it is. */
export const turnBack = (mover: Mover): void => {
  const storm = stormAt(mover.position);
  if (storm <= 0) return;
  const { x, z } = normalize(vec(mover.position.x, 0, mover.position.z));
  const out = mover.velocity.x * x + mover.velocity.z * z;
  const most = 700 * (1 - storm) ** 2 - 260 * storm;
  if (out > most) mover.velocity = add(mover.velocity, vec(x * (most - out), 0, z * (most - out)));
};

/** Height above whatever is straight below. */
export const altitude = (ground: Ground, p: Vec3): number => p.y - ground.surface(p.x, p.z);

/** A little above the land on the way to somewhere, so that the autopilot clears the hills. */
export const flyover = (ground: Ground, from: Vec3, to: Vec3): Vec3 => {
  const way = sub(to, from);
  const range = Math.hypot(way.x, way.z);
  if (range < 1800) return to;
  let top = 0;
  for (let ahead = 0; ahead <= 2400; ahead += 300) {
    const [x, z] = [from.x + (way.x / range) * ahead, from.z + (way.z / range) * ahead];
    top = Math.max(top, ground.surface(x, z), ...ground.sights.map((s) => (Math.hypot(s.x - x, s.z - z) < s.radius + 150 && Math.hypot(s.x - to.x, s.z - to.z) > 50 ? s.floor + s.tall : 0)));
  }
  // Aims at a point not far ahead, so it climbs in time.
  const near = Math.min(range, 1600);
  return vec(from.x + (way.x / range) * near, Math.max(top + 260, to.y), from.z + (way.z / range) * near);
};
