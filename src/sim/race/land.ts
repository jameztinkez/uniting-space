import { type Vec3, add, clamp, dot, normalize, scale, sub, vec } from '../math';
import { createRng } from '../rng';
import type { SeatRow, Spot, Track } from './track';

/** Somewhere to stand things, and which way they face. */
export interface Stand {
  position: Vec3;
  right: Vec3;
  up: Vec3;
  forward: Vec3;
}

/** How high the walls of a track are. */
export const WALL = 2.6;
/** Metres of open ground beside the track before the cliffs begin. */
const VERGE = 34;
/** The land is made of squares this wide. */
export const CELL = 26;
/** How much wider than the track a tube is on each side, and how high. */
export const TUBE = { wide: 4.5, high: 21 } as const;
/** How far the land goes past the track. By then the haze has hidden it. */
const REACH = 1500;
/** Stands of seats: metres round the lap (or a share of it) where each begins, how many blocks long, and on which side. */
const SEATS = [{ start: -110, count: 9, side: 1 }, { start: -26, count: 12, side: -1 }, { share: 0.735, count: 3, side: 1 }] as const;
export const SEAT_BLOCK = 42;
/** Boards beside the track: how far round the lap, on which side, and which picture. */
export const BOARDS_BESIDE = [[0.185, -1, 3], [0.34, 1, 2], [0.5, 1, 0], [0.79, -1, 1], [0.815, 1, 2], [0.95, -1, 3]] as const;
/** And over it. */
export const BOARDS_OVER = [[0.147, 2], [0.29, 1], [0.425, 3], [0.77, 0], [0.885, 1]] as const;

const smooth = (lo: number, hi: number, v: number): number => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Smooth bumps over a plane, 0 to 1. */
const bumps = (seed: number): ((x: number, z: number) => number) => {
  const rng = createRng(seed);
  const grid = Float32Array.from({ length: 4096 }, () => rng());
  const at = (x: number, z: number): number => grid[((z & 63) << 6) + (x & 63)]!;
  return (x, z) => {
    const [ix, iz] = [Math.floor(x), Math.floor(z)];
    const [u, v] = [smooth(0, 1, x - ix), smooth(0, 1, z - iz)];
    const near = at(ix, iz) + (at(ix + 1, iz) - at(ix, iz)) * u;
    return near + (at(ix, iz + 1) + (at(ix + 1, iz + 1) - at(ix, iz + 1)) * u - near) * v;
  };
};

/** A place on the track, but upright. */
export const level = (spot: Spot): Stand => {
  const forward = normalize(vec(spot.forward.x, 0, spot.forward.z));
  return { position: spot.position, forward, up: vec(0, 1, 0), right: vec(forward.z, 0, -forward.x) };
};

/** The same place, facing further to the right by some radians. */
export const turned = (stand: Stand, by: number): Stand => ({
  ...stand,
  right: add(scale(stand.right, Math.cos(by)), scale(stand.forward, -Math.sin(by))),
  forward: add(scale(stand.forward, Math.cos(by)), scale(stand.right, Math.sin(by))),
});

export interface LandShape {
  y: number;
  glow: number;
  right: number;
  bore: [number, number, number];
}

export interface Land {
  /** The land's corner nearest to the south-west, and how many squares it has each way. */
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  /** The land at one corner of its squares. */
  corner(a: number, b: number): LandShape;
  /** How high the hills are meant to be, before they are made out of flat pieces. */
  height(x: number, z: number): number;
  /** How high the ground is, exactly as it is drawn. */
  ground(x: number, z: number): number;
}

/** Red cliffs, cut by the canyon that the track runs through. */
export const createLand = (track: Track, seed: number): Land => {
  const noise = bumps(seed);
  const sparse = track.spots.filter((_, i) => i % 4 === 0).map((s, i) => ({ s, at: (i * 4 * track.gap) / track.length }));
  const nearest = (x: number, z: number): { away: number; right: number; spot: Spot; at: number } => {
    let best = sparse[0]!;
    let least = Infinity;
    for (const one of sparse) {
      const d = (one.s.position.x - x) ** 2 + (one.s.position.z - z) ** 2;
      if (d < least) [least, best] = [d, one];
    }
    const right = (x - best.s.position.x) * best.s.right.x + (z - best.s.position.z) * best.s.right.z;
    return { away: Math.sqrt(least) - best.s.half, right, spot: best.s, at: best.at };
  };
  // Inside a hill, the tube goes on a little past the rock at both ends.
  const buried = (at: number): number => Math.max(0, ...track.tubes.map(({ from: a, to: b }) => {
    const m = at * track.length;
    return smooth(a + 50, a + 75, m) * smooth(b - 50, b - 75, m);
  }));
  /** How much room there is at the start for people to sit. */
  const rows = track.def.seats?.map(({ start, count }) => [start / track.length, (start + count * SEAT_BLOCK) / track.length] as const);
  const open = (at: number): number => rows ? Math.max(...rows.flatMap(([a, b]) => [at, at - 1].map((s) => smooth(a - 0.03, a, s) * smooth(b + 0.03, b, s))))
    : track.def.wild ? 0 : Math.max(smooth(0.17, 0.12, at), smooth(0.93, 0.98, at));
  const shape = (x: number, z: number): LandShape => {
    const { away, right, spot, at } = nearest(x, z);
    const n = noise(x / 330 + 9, z / 330);
    const fine = noise(x / 95, z / 95 + 20);
    const seats = open(at);
    const start = VERGE + fine * 26 + seats * 95;
    const steep = 45 + n * 60 + seats * 220;
    const top = 30 + smooth(0.25, 0.75, n) * 165 + fine * 26 - seats * 40;
    // Cliffs come in two steps, with a ledge between.
    const rise = smooth(start, start + steep * 0.45, away) * 0.55 + smooth(start + steep * 0.7, start + steep * 1.25, away) * 0.45;
    const far = smooth(500, 1200, away);
    const mesa = smooth(0.56, 0.6, noise(x / 420 + 40, z / 420 + 3)) * (150 + n * 120);
    const floor = Math.min(spot.position.y - 13, spot.position.y - 9 - Math.abs(spot.right.y) * spot.half) - fine * 7;
    let y = floor + (Math.max(20, top) - floor) * rise;
    y = y * (1 - far) + far * (noise(x / 160, z / 160) * 18 - 10 + mesa);
    for (const [ax, az, bx, bz, flat] of track.def.clear ?? []) {
      const out = Math.hypot(Math.max(ax - x, 0, x - bx), Math.max(az - z, 0, z - bz));
      y += (Math.min(y, flat === undefined ? floor : flat - fine * 7) - y) * smooth(150, 0, out);
    }
    const under = buried(at);
    if (under > 0) y += (spot.position.y + 74 + fine * 40 + n * 30 - y) * under * smooth(210, 60, away);
    const inTube = track.tubes.some((t) => at * track.length > t.from - 30 && at * track.length < t.to + 30);
    const bore: [number, number, number] = [right / (spot.half + TUBE.wide + 2), (y - spot.position.y - right * spot.right.y) / (TUBE.high + 3), inTube ? 1 : 0];
    return { y, glow: smooth(95, 8, away) * (1 - under), right: right > 0 ? 1 : 0, bore };
  };
  const xs = track.spots.map((s) => s.position.x);
  const zs = track.spots.map((s) => s.position.z);
  const [x0, z0] = [Math.min(...xs) - REACH, Math.min(...zs) - REACH];
  const [nx, nz] = [Math.ceil((Math.max(...xs) + REACH - x0) / CELL), Math.ceil((Math.max(...zs) + REACH - z0) / CELL)];
  const corner = (a: number, b: number): LandShape => shape(x0 + a * CELL, z0 + b * CELL);
  const heights = new Map<number, number>();
  const heightAt = (a: number, b: number): number => {
    const key = b * (nx + 1) + a;
    let y = heights.get(key);
    if (y === undefined) heights.set(key, (y = corner(a, b).y));
    return y;
  };
  return {
    x0, z0, nx, nz, corner,
    height: (x, z) => shape(x, z).y,
    ground: (x, z) => {
      const [a, b] = [Math.floor((x - x0) / CELL), Math.floor((z - z0) / CELL)];
      const [u, v] = [(x - x0) / CELL - a, (z - z0) / CELL - b];
      const [p, q, r, s] = [heightAt(a, b), heightAt(a + 1, b), heightAt(a, b + 1), heightAt(a + 1, b + 1)];
      // Every other square is split the other way. See where the pieces are drawn.
      if ((a + b) % 2) return u + v < 1 ? p + (q - p) * u + (r - p) * v : s + (r - s) * (1 - u) + (q - s) * (1 - v);
      return u > v ? p + (q - p) * u + (s - q) * v : p + (r - p) * v + (s - r) * u;
    },
  };
};

export const seatsOf = (track: Track): SeatRow[] => track.def.seats ?? (track.def.wild ? [] : SEATS.map((s) => ({ start: 'share' in s ? s.share * track.length : s.start, count: s.count, side: s.side })));

export const inTube = (track: Track, travelled: number, slack = 0): boolean => {
  const s = ((travelled % track.length) + track.length) % track.length;
  return track.tubes.some((t) => s > t.from - slack && s < t.to + slack);
};

/** Just past a crest, where everybody is in the air, and an arch would be in the way. */
const flownOver = (track: Track, s: number): boolean => Array.from({ length: 44 }, (_, i) => track.at(s - 635 + i * 15).dip).some((dip) => dip < -1 / 600);

export interface Frame {
  at: number;
  tall: number;
  /** Which of the two colours its light is. */
  odd: boolean;
}

/** Frames that the track runs through, tilted with it. */
export const framesOf = (track: Track): Frame[] => {
  const frames: Frame[] = [];
  for (let at = 940, i = 0; at < track.length - 260; at += 236, i++) {
    if (!inTube(track, at, 30) && !flownOver(track, at)) frames.push({ at, tall: 15 + (i % 3) * 3, odd: i % 2 === 1 });
  }
  return frames;
};

/** A box to fly into: metres to the right, up and forwards of where it stands. */
interface Solid {
  stand: Stand;
  x: [number, number];
  y: [number, number];
  z: [number, number];
}

const across = (side: number, near: number, far: number): [number, number] => (side > 0 ? [near, far] : [-far, -near]);

const solidsOf = (track: Track): Solid[] => {
  const solids: Solid[] = [];
  const over = (at: number, low: number, high: number, wide: number, deep: number): void => {
    const stand = track.at(at);
    solids.push({ stand, x: [-stand.half - wide, stand.half + wide], y: [low, high], z: [-deep, deep] });
    for (const side of [-1, 1]) solids.push({ stand, x: across(side, stand.half + 2.4, stand.half + wide), y: [-8, high], z: [-deep, deep] });
  };
  for (const { start, count, side } of seatsOf(track)) for (let b = 0; b < count; b++) {
    const spot = track.at(start + b * SEAT_BLOCK);
    solids.push({ stand: level(spot), x: across(side, spot.half + 11.6, spot.half + 34), y: [-16, 23], z: [-SEAT_BLOCK / 2, SEAT_BLOCK / 2] });
  }
  for (const [share, side] of track.def.wild ? [] : BOARDS_BESIDE) {
    const spot = track.at(share * track.length);
    solids.push({ stand: turned(level(spot), side * -0.5), x: across(side, spot.half + 7, spot.half + 41), y: [2.5, 12], z: [-1.5, 1.5] });
  }
  for (const { at, tall } of framesOf(track)) over(at, tall - 1.6, tall + 2, 4.6, 1.5);
  for (const [share] of track.def.wild ? [] : BOARDS_OVER) {
    const { half } = track.at(share * track.length);
    over(share * track.length, 13.4, 15 + (half * 1.5) / 4, 4.8, 1);
  }
  over(3, 16.4, 28, 7.5, 3);
  return solids;
};

/** Half the size of a racer, all round, for flying into things. */
const ROOM = 2.4;

/** Everything that a racer in the air can fly into. */
export class Obstacles {
  private readonly solids: Solid[];

  constructor(private readonly track: Track, readonly land: Land) {
    this.solids = solidsOf(track);
  }

  /** What is at this place, if anything. The other numbers are the same as a racer's. */
  hit(travelled: number, x: number, height: number): 'rock' | 'building' | null {
    const spot = this.track.at(travelled);
    const at = add(add(spot.position, scale(spot.right, x)), scale(spot.up, height));
    // The rock is only ever beside the track, or over a tube.
    if (Math.abs(x) > spot.half && at.y < this.land.ground(at.x, at.z) + ROOM * 0.6) return 'rock';
    const inside = (v: number, [low, high]: [number, number], room = ROOM): boolean => v > low - room && v < high + room;
    return this.solids.some(({ stand, x: xs, y: ys, z: zs }) => {
      const to = sub(at, stand.position);
      // Longer than it is wide, and too fast to be sure of being seen inside something thin.
      return inside(dot(to, stand.forward), zs, 4) && inside(dot(to, stand.right), xs) && inside(dot(to, stand.up), ys, 1.2);
    }) ? 'building' : null;
  }
}
