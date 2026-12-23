import type { Carve, Tunnel } from './carved';
import { type Vec3, add, cross, dot, length, normalize, scale, sub, vec } from './math';
import { createRng } from './rng';

/** Planets that are not balls. `radius` is always how far the furthest part is from the middle. */

/** How much the corners of a cube are rounded off, for one that reaches 1 from its middle. */
const WORN = 0.04;
/** Half the length of the side of a cube. Rounding takes the corners in a little, so the rest can grow to match. */
export const cubeHalf = (radius: number): number => radius * (WORN + (1 - WORN) / Math.sqrt(3));

/** A cube with its edges a little worn. */
export const cube = (radius: number): Carve => {
  const worn = radius * WORN;
  const flat = cubeHalf(radius) - worn;
  return {
    reach: radius, burns: false, tunnels: [],
    free: ({ x, y, z }) => {
      const [a, b, c] = [Math.abs(x) - flat, Math.abs(y) - flat, Math.abs(z) - flat];
      return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - worn;
    },
    skin: (o) => normalize(o),
  };
};

/** The larger of two, but with the corner where they meet rounded off over this many metres. */
const roundMax = (a: number, b: number, over: number): number => {
  const near = over - Math.abs(a - b);
  return Math.max(a, b) + (near > 0 ? (near * near) / (over * 4) : 0);
};

/** How worn the edges of the pieces are. Any sharper, and they would be drawn like a saw. */
const EDGE = 520;
const PIECES = 7;
/** How far the pieces have drifted from the middle, for a world that was 1 across from middle to surface. */
const DRIFT = 0.2;

/**
 * A world in pieces, drifting apart round what is left of its core. `heart` is the size of the core, which burns.
 * Its tunnels are the places where three pieces meet and the gaps are widest.
 */
export const broken = (radius: number, heart: number, seed: number): Carve => {
  const roll = createRng(seed);
  const whole = radius / (1 + DRIFT);
  const cavity = Math.max(whole * 0.24, heart * 1.95);
  // Spread evenly over a ball, then nudged about so that no two pieces match.
  const pieces = Array.from({ length: PIECES }, (_, i) => {
    const y = 1 - ((i + 0.5) / PIECES) * 2;
    const [ring, turn] = [Math.sqrt(1 - y * y), i * 2.4];
    const middle = normalize(vec(Math.cos(turn) * ring + (roll() - 0.5) * 0.42, y + (roll() - 0.5) * 0.42, Math.sin(turn) * ring + (roll() - 0.5) * 0.42));
    return { middle, moved: scale(middle, whole * DRIFT * (0.82 + roll() * 0.18)), sides: [] as Vec3[] };
  });
  for (const a of pieces) for (const b of pieces) if (a !== b) a.sides.push(normalize(sub(b.middle, a.middle)));
  const rough = (o: Vec3): number => (Math.sin(o.x / 610) + Math.sin(o.y / 530 + 1) + Math.sin(o.z / 700 + 2)) * 34;
  /** How far a point is outside a piece, below zero if it is in it, and how far past the old surface of the world it is. */
  const outside = ({ moved, sides }: (typeof pieces)[number], o: Vec3, bumps: number): { off: number; over: number } => {
    const [x, y, z] = [o.x - moved.x, o.y - moved.y, o.z - moved.z];
    const over = Math.sqrt(x * x + y * y + z * z) - whole;
    let off = over;
    for (let i = 0; i < sides.length; i++) {
      const n = sides[i]!;
      const past = x * n.x + y * n.y + z * n.z + bumps;
      off = roundMax(off, past, EDGE);
    }
    return { off, over };
  };
  const free = (o: Vec3): number => {
    const range = length(o);
    const bumps = rough(o);
    let least = Infinity;
    for (const piece of pieces) least = Math.min(least, outside(piece, o, bumps).off);
    least = Math.max(least, cavity - range);
    return heart > 0 ? Math.min(least, range - heart) : least;
  };

  // Where three pieces meet.
  const meetings: { way: Vec3; of: number[] }[] = [];
  for (let i = 0; i < PIECES; i++) for (let j = i + 1; j < PIECES; j++) for (let k = j + 1; k < PIECES; k++) {
    const [a, b, c] = [pieces[i]!.middle, pieces[j]!.middle, pieces[k]!.middle];
    const across = normalize(cross(sub(b, a), sub(c, a)));
    for (const way of [across, scale(across, -1)]) {
      const near = dot(way, a);
      if (pieces.every((p) => dot(way, p.middle) <= near + 1e-6)) meetings.push({ way, of: [i, j, k] });
    }
  }
  /** The narrowest it gets along a line, to each side. */
  const width = (from: Vec3, to: Vec3): number => Math.min(...Array.from({ length: 24 }, (_, i) => free(add(from, scale(sub(to, from), i / 23)))));
  const tunnels: Tunnel[] = [];
  const round = (heart + cavity) / 2;
  const open = meetings.filter(({ way }) => {
    const path = [scale(way, round), scale(way, radius + 40)];
    const bore = width(path[0]!, path[1]!) * 0.9;
    if (bore > 250) tunnels.push({ path, bore });
    return bore > 250;
  });
  // And round the core from each of those to the next.
  open.forEach((a, i) => open.slice(i + 1).forEach((b) => {
    if (a.of.filter((x) => b.of.includes(x)).length < 2) return;
    const path = [0, 0.25, 0.5, 0.75, 1].map((t) => scale(normalize(add(scale(a.way, 1 - t), scale(b.way, t))), round));
    const bore = Math.min(...path.slice(1).map((p, n) => width(path[n]!, p))) * 0.9;
    if (bore > 120) tunnels.push({ path, bore });
  }));
  return {
    reach: radius, burns: false, tunnels, free,
    hot: heart > 0 ? (o) => length(o) < heart + 60 : undefined,
    skin: (o) => {
      let best = { off: Infinity, over: 0, at: o };
      for (const piece of pieces) {
        const { off, over } = outside(piece, o, rough(o));
        if (off < best.off) best = { off, over, at: sub(o, piece.moved) };
      }
      return best.over > -150 ? normalize(best.at) : null;
    },
  };
};
