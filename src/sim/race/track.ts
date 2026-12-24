import { type Vec3, add, clamp, cross, dot, lerp, normalize, scale, sub, vec } from '../math';

/**
 * A place the track passes near: metres to the east, up and north, how wide the track is there if not as usual, and which
 * way is up for it if not decided by how it bends. See `figures.ts`.
 */
export type Corner = [x: number, y: number, z: number, width?: number | undefined, up?: [x: number, y: number, z: number]];

export interface SeatRow {
  start: number;
  count: number;
  side: -1 | 1;
}

export interface TrackDef {
  corners: Corner[];
  /** Usual width, edge to edge. */
  width: number;
  /** Nobody built anything beside it: no seats, no boards and no town. */
  wild?: boolean;
  /** Stands full of people: metres from the start line, how many blocks long, and on which side. */
  seats?: SeatRow[];
  /** Where no hill may stand: the smallest and the largest x and z of each, and how high the ground is there if not just under the track. */
  clear?: [x0: number, z0: number, x1: number, z1: number, level?: number][];
  /** It pulls racers to it whichever way up they are, and leans much further into its bends. Nobody can fly off it. */
  holds?: boolean;
  /** Strips that throw a racer forwards: how far round the lap, 0 to 1, and how far to the right of the middle, -1 to 1. */
  pads: [at: number, side: number][];
  /** Where it runs through a tube, as shares of a lap. */
  tubes: [from: number, to: number][];
}

/** One place on the track, and how it is bending there. */
export interface Spot {
  position: Vec3;
  forward: Vec3;
  up: Vec3;
  right: Vec3;
  /** Half the width. */
  half: number;
  /** How sharply it bends, as one over the radius: to the right above zero, to the left below. */
  bend: number;
  /** The same for hills: above zero in a dip, below zero over a crest. */
  dip: number;
  /** How far to the right of the middle the quickest way round goes. */
  line: number;
}

export interface Pad {
  /** Metres from the start line, and to the right of the middle. */
  at: number;
  x: number;
}

export const PAD = { length: 26, half: 5 } as const;

export interface Track {
  def: TrackDef;
  /** Metres round one lap. */
  length: number;
  /** Evenly spaced, starting at the line. */
  spots: Spot[];
  gap: number;
  pads: Pad[];
  tubes: { from: number; to: number }[];
  /** Anywhere along it, however many laps that is. */
  at(travelled: number): Spot;
}

const GAP = 6;
/** Most that the track leans into a bend, in radians. */
const STEEPEST = 0.62;
/** And that a track which holds on leans. */
const STEEPEST_HELD = 0.92;
/** Bends this sharp lean by that much. */
const SHARP = 1 / 190;

/** A smooth way through the corners. Unlike most curves, its bends change gradually, so racers are never jolted. */
const curve = (corners: Corner[], usual: number, t: number): { position: Vec3; half: number; up: Vec3; free: number } => {
  const n = corners.length;
  const i = Math.floor(t);
  const u = t - i;
  const weights = [(1 - u) ** 3 / 6, (3 * u ** 3 - 6 * u * u + 4) / 6, (-3 * u ** 3 + 3 * u * u + 3 * u + 1) / 6, u ** 3 / 6];
  let [position, half, up, free] = [vec(), 0, vec(), 0];
  weights.forEach((w, k) => {
    const [x, y, z, width, over] = corners[(i + k + n - 1) % n]!;
    position = add(position, vec(x * w, y * w, z * w));
    half += ((width ?? usual) / 2) * w;
    if (over) up = add(up, scale(vec(...over), w));
    else free += w;
  });
  return { position, half, up, free };
};

const wrap = (i: number, n: number): number => ((i % n) + n) % n;

/** Evens out a list that goes round in a circle. */
const even = (values: number[], reach: number): number[] => values.map((_, i) => {
  let [sum, total] = [0, 0];
  for (let k = -reach; k <= reach; k++) {
    const weight = 1 + reach - Math.abs(k);
    sum += values[wrap(i + k, values.length)]! * weight;
    total += weight;
  }
  return sum / total;
});

/** Pulls a string tight round the lap, inside the edges. That is close to the quickest way. */
const quickest = (spots: Spot[]): number[] => {
  const n = spots.length;
  const offsets = new Array<number>(n).fill(0);
  const at = (i: number): Vec3 => {
    const k = wrap(i, n);
    return add(spots[k]!.position, scale(spots[k]!.right, offsets[k]!));
  };
  for (const reach of [24, 12, 6, 3]) {
    for (let round = 0; round < 60; round++) {
      for (let i = 0; i < n; i++) {
        const { right, half } = spots[i]!;
        const pull = dot(sub(scale(add(at(i - reach), at(i + reach)), 0.5), at(i)), right);
        offsets[i] = clamp(offsets[i]! + pull * 0.7, -half * 0.52, half * 0.52);
      }
    }
  }
  return even(offsets, 6);
};

export const buildTrack = (def: TrackDef): Track => {
  const { corners, width } = def;
  // Walk along it in tiny steps, to be able to space things evenly.
  const steps = corners.length * 160;
  const fine = Array.from({ length: steps + 1 }, (_, i) => curve(corners, width, ((i % steps) / steps) * corners.length));
  const along = [0];
  for (let i = 1; i <= steps; i++) {
    const way = sub(fine[i]!.position, fine[i - 1]!.position);
    along.push(along[i - 1]! + Math.sqrt(dot(way, way)));
  }
  const total = along[steps]!;
  const count = Math.round(total / GAP);
  const gap = total / count;
  let k = 0;
  const even_ = Array.from({ length: count }, (_, i) => {
    while (along[k + 1]! < i * gap) k++;
    const share = (i * gap - along[k]!) / (along[k + 1]! - along[k]!);
    return { position: lerp(fine[k]!.position, fine[k + 1]!.position, share), half: fine[k]!.half + (fine[k + 1]!.half - fine[k]!.half) * share, over: lerp(fine[k]!.up, fine[k + 1]!.up, share), free: fine[k]!.free + (fine[k + 1]!.free - fine[k]!.free) * share };
  });
  const point = (i: number): Vec3 => even_[wrap(i, count)]!.position;
  const forward = even_.map((_, i) => normalize(sub(point(i + 1), point(i - 1))));
  const flat = forward.map((f) => normalize(cross(vec(0, 1, 0), f)));
  const turning = forward.map((_, i) => scale(sub(forward[wrap(i + 1, count)]!, forward[wrap(i - 1, count)]!), 1 / (2 * gap)));
  const steepest = def.holds ? STEEPEST_HELD : STEEPEST;
  const lean = even(even(turning.map((t, i) => (even_[i]!.free < 0.01 ? 0 : clamp(dot(t, flat[i]!) / SHARP, -1, 1) * steepest)), 9), 5);
  const spots = even_.map(({ position, half, over, free }, i): Spot => {
    const level = cross(forward[i]!, flat[i]!);
    const leant = add(scale(level, Math.cos(lean[i]!)), scale(flat[i]!, Math.sin(lean[i]!)));
    const wanted = free === 1 ? leant : add(over, scale(leant, free));
    const up = normalize(sub(wanted, scale(forward[i]!, dot(wanted, forward[i]!))));
    return { position, half, forward: forward[i]!, up, right: normalize(cross(up, forward[i]!)), bend: 0, dip: 0, line: 0 };
  });
  const bends = even(turning.map((t, i) => dot(t, spots[i]!.right)), 2);
  const dips = even(turning.map((t, i) => dot(t, spots[i]!.up)), 3);
  const lines = quickest(spots);
  spots.forEach((s, i) => Object.assign(s, { bend: bends[i], dip: dips[i], line: lines[i] }));

  const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
  return {
    def, spots, gap, length: total,
    pads: def.pads.map(([share, side]) => {
      const at = wrap(share * total, total);
      return { at, x: side * (spots[Math.floor(at / gap)]!.half - PAD.half - 2) };
    }),
    tubes: def.tubes.map(([from, to]) => ({ from: from * total, to: to * total })),
    at: (travelled) => {
      const place = wrap(travelled, total) / gap;
      const i = Math.floor(place);
      const t = place - i;
      const [a, b] = [spots[i % count]!, spots[(i + 1) % count]!];
      return {
        position: lerp(a.position, b.position, t),
        forward: normalize(lerp(a.forward, b.forward, t)), up: normalize(lerp(a.up, b.up, t)), right: normalize(lerp(a.right, b.right, t)),
        half: mix(a.half, b.half, t), bend: mix(a.bend, b.bend, t), dip: mix(a.dip, b.dip, t), line: mix(a.line, b.line, t),
      };
    },
  };
};
