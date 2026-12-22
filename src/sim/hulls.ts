import { CITY_HULL, CITY_REACH } from './city';
import { type Quat, type Vec3, add, clamp, distance, length, rotate, scale, sub, vec } from './math';

/** A box, lined up with the hull it belongs to. */
export interface Block {
  at: Vec3;
  /** Half its width, height and length. */
  half: Vec3;
}

export interface Bore {
  radius: number;
  trench: { half: number; depth: number };
  shaft: number;
  chamber: number;
}

/** Something built of boxes and balls, which ships can fly around and between. */
export interface Hull {
  blocks: Block[];
  balls: { at: Vec3; radius: number }[];
  /** A ring around the middle, facing along Z: how wide, to the centre of its metal, and how thick on each side of that. */
  ring?: { radius: number; tube: number };
  /** A great ball with a trench round its middle, a round shaft in along +Z from there, and a chamber at its heart. */
  bore?: Bore;
  /** Where ships fly in, looking outwards along +Z. Null if there is no way in. */
  berth: Vec3 | null;
  /** How close to the berth a ship must come to dock, for places so large that it has to fly in first. */
  harbour?: number;
  /** Set for places with so much open space in them that ships are only braked by what is straight ahead. */
  vast?: boolean;
  /** The spaces inside, for hulls with walls between them. The tractor beam only works within one. */
  rooms?: Block[];
}

/** Room a ship needs on every side. Much closer than to a planet, so it can fly indoors. */
export const SHIP_ROOM = 12;

const box = (x: number, y: number, z: number, w: number, h: number, l: number): Block => ({
  at: vec(x, y, z), half: vec(w / 2, h / 2, l / 2),
});

/** A hold with its front open, big enough to fly into. */
const hangar: Hull = {
  blocks: [
    box(0, -85, 0, 316, 16, 440), box(0, 85, 0, 316, 16, 440), box(-150, 0, 0, 16, 160, 440), box(150, 0, 0, 16, 160, 440),
    box(0, 0, -222, 316, 186, 16),
    box(-166, 0, 240, 10, 150, 50), box(166, 0, 240, 10, 150, 50),
    box(70, 122, -110, 80, 60, 130), box(70, 164, -130, 36, 26, 50), box(-80, 106, 80, 60, 28, 60),
    box(-100, -58, -180, 70, 38, 50), box(-104, -24, -184, 50, 30, 40), box(96, -58, -176, 84, 38, 56),
  ],
  balls: [],
  berth: vec(0, -8, -40),
};

/** Two rows of arches with a lane down the middle, open at both ends. */
const gantry: Hull = {
  blocks: [
    ...[-250, -150, -50, 50, 150, 250].flatMap((z) => [
      box(0, 98, z, 216, 18, 22), box(0, -98, z, 216, 18, 22), box(-98, 0, z, 18, 196, 22), box(98, 0, z, 18, 196, 22),
    ]),
    ...[-98, 98].flatMap((x) => [-98, 98].map((y) => box(x, y, 0, 14, 14, 520))),
    box(0, 136, -20, 70, 58, 220), box(0, 182, 40, 26, 34, 40),
    box(-126, 0, -100, 40, 70, 80), box(126, 20, 100, 40, 90, 80), box(-126, -20, 100, 40, 50, 70),
  ],
  balls: [],
  berth: vec(0, 0, 0),
};

/** Tanks around a tower. Nothing to fly into, but room to fly between. */
const refinery: Hull = {
  blocks: [
    box(0, 0, 0, 44, 300, 44), box(0, 46, 0, 190, 10, 190), box(0, 112, 0, 90, 26, 90), box(0, -130, 0, 80, 40, 80),
    box(0, -30, 84, 12, 12, 90), box(0, -30, -84, 12, 12, 90), box(84, -30, 0, 90, 12, 12), box(-84, -30, 0, 90, 12, 12),
  ],
  balls: [
    { at: vec(0, -30, 130), radius: 46 }, { at: vec(0, -30, -130), radius: 46 },
    { at: vec(130, -30, 0), radius: 46 }, { at: vec(-130, -30, 0), radius: 46 },
  ],
  berth: null,
};

/** The body of a raider cargo ship: a long hold with its doors at the back. */
export const FREIGHTER_BODY: Block[] = [
  box(0, -64, -100, 200, 12, 320), box(0, 64, -100, 200, 12, 320), box(-94, 0, -100, 12, 116, 320), box(94, 0, -100, 12, 116, 320),
  box(0, 0, 66, 200, 140, 12),
  box(0, 0, 130, 160, 110, 116), box(0, -10, 215, 100, 70, 54), box(0, 86, 116, 60, 62, 64), box(0, 122, 124, 92, 14, 38),
  box(-130, 0, -190, 60, 70, 150), box(130, 0, -190, 60, 70, 150),
];
/** One of its two doors, shut. Both slide `DOOR_TRAVEL` apart. */
export const FREIGHTER_DOOR = box(44, 0, -266, 88, 116, 10);
export const DOOR_TRAVEL = 90;
const doorsAt = (x: number): Block[] => [1, -1].map((side) => ({ ...FREIGHTER_DOOR, at: vec(side * x, 0, FREIGHTER_DOOR.at.z) }));
const FREIGHTER_HOLD = [box(0, 0, -101, 176, 116, 322)];
export const FREIGHTER: Record<'shut' | 'open', Hull> = {
  shut: { blocks: [...FREIGHTER_BODY, ...doorsAt(FREIGHTER_DOOR.at.x)], balls: [], berth: null, rooms: FREIGHTER_HOLD },
  open: { blocks: [...FREIGHTER_BODY, ...doorsAt(FREIGHTER_DOOR.at.x + DOOR_TRAVEL)], balls: [], berth: null, rooms: FREIGHTER_HOLD },
};
export const FREIGHTER_REACH = 345;

/** A robot ring. Ships fly through the middle. */
export const RING = { radius: 240, tube: 42 };
export const RING_HULL: Hull = { blocks: [], balls: [], ring: RING, berth: null };
export const RING_REACH = 305;

/**
 * A ship longer than most stations, torn in two. The stern lies open at the front, with three rooms one behind
 * the other and another way out through the roof of the last; the bow drifts beside it.
 */
export const DERELICT_ROOMS = {
  hold: box(0, 0, 280, 320, 220, 440), engineering: box(0, 0, -120, 320, 220, 360),
  reactor: box(0, 0, -560, 320, 220, 520), quarters: box(470, -190, 425, 210, 166, 510),
};
export const DERELICT_CORE = { at: vec(-70, -20, -690), radius: 48 };
export const DERELICT: Hull = {
  blocks: [
    // Floor, roof with a hole in it, and sides with a gash in one.
    box(0, -120, -250, 360, 20, 1500), box(0, 120, -820, 360, 20, 360), box(0, 120, 20, 360, 20, 960),
    box(120, 120, -550, 120, 20, 180), box(-120, 120, -550, 120, 20, 180),
    box(-170, 0, -250, 20, 220, 1500), box(170, 0, -450, 20, 220, 1100), box(170, 0, 380, 20, 220, 240),
    box(170, 85, 180, 20, 50, 160), box(170, -85, 180, 20, 50, 160),
    // The wall between hold and engineering, with its doorway to the left.
    box(-145, 0, 60, 30, 220, 16), box(75, 0, 60, 170, 220, 16), box(-70, 85, 60, 120, 50, 16), box(-70, -85, 60, 120, 50, 16),
    // Between engineering and the reactor, up and to the right.
    box(150, 0, -300, 20, 220, 16), box(-70, 0, -300, 180, 220, 16), box(80, 105, -300, 120, 10, 16), box(80, -65, -300, 120, 90, 16),
    box(0, 0, -826, 320, 220, 12),
    // Engines, tower and pipes.
    box(0, 0, -915, 360, 240, 166), box(-100, 0, -1040, 130, 150, 90), box(100, 0, -1040, 130, 150, 90),
    box(0, 165, -790, 180, 70, 260), box(0, 225, -830, 110, 50, 150), box(38, 290, -840, 10, 80, 10),
    box(-190, 60, -120, 20, 30, 900), box(190, 50, -480, 20, 40, 620), box(-190, -50, -420, 20, 50, 500),
    // What is left of the frame where she broke.
    box(-170, -60, 535, 20, 60, 70), box(-100, 120, 530, 80, 20, 60), box(110, -120, 555, 60, 20, 110), box(170, 70, 522, 20, 50, 44), box(20, -120, 520, 40, 20, 40),
    // Cargo that never arrived, and what the reactor stands on.
    box(112, -85, 330, 60, 50, 90), box(118, -92, 250, 50, 36, 44), box(-124, -80, 420, 50, 60, 60), box(-110, -90, -230, 70, 40, 60),
    box(-70, -90, -690, 70, 40, 70), box(-70, 74, -690, 40, 72, 40),
    // The bow.
    box(470, -281, 430, 242, 16, 540), box(470, -99, 430, 242, 16, 540), box(357, -190, 430, 16, 166, 540), box(583, -190, 430, 16, 166, 540),
    box(470, -190, 690, 242, 198, 20), box(470, -190, 735, 190, 150, 70), box(470, -190, 795, 120, 100, 50),
    box(370, -90, 146, 30, 20, 40), box(570, -281, 140, 40, 16, 50), box(470, -76, 520, 120, 30, 150),
  ],
  balls: [DERELICT_CORE],
  // In front of the open end of the stern.
  berth: vec(0, 0, 300),
  rooms: Object.values(DERELICT_ROOMS),
};
export const DERELICT_REACH = 1120;

/** The stone round an ancient gate, with great blocks at its quarters. The wormhole opens inside it. */
export const GATE_RING = { radius: 335, tube: 46 };
export const GATE: Hull = {
  blocks: [
    box(395, 0, 0, 130, 120, 150), box(-395, 0, 0, 130, 120, 150), box(0, 395, 0, 120, 130, 150), box(0, -395, 0, 120, 130, 150),
    box(0, 490, 0, 60, 80, 70), box(0, -480, 0, 200, 50, 220),
  ],
  balls: [],
  ring: GATE_RING,
  berth: vec(0, 0, 0),
};

const BORE: Bore = { radius: 3800, trench: { half: 170, depth: 300 }, shaft: 135, chamber: 620 };
/** An enemy station the size of a small moon, the field that keeps ships out of it, and what is left when it has gone. */
export const FORTRESS = {
  ...BORE,
  field: box(0, 0, BORE.radius - BORE.trench.depth - 30, 300, 300, 20),
  wreck: {
    blocks: [], berth: null,
    // Spread evenly by the golden angle, so none touch.
    balls: Array.from({ length: 13 }, (_, i) => {
      const [y, turn] = [1 - (2 * i + 1) / 13, i * 2.4];
      const [out, size] = [2100 + ((i * 37) % 11) * 130, 300 + ((i * 53) % 7) * 70];
      return { at: vec(Math.cos(turn) * Math.sqrt(1 - y * y) * out, y * out, Math.sin(turn) * Math.sqrt(1 - y * y) * out), radius: size };
    }),
  } as Hull,
};
/** The mechanism round its core, and the heads of its masts: how big, and how far off the surface. */
export const CORE_CAGE = 180;
export const MAST = { radius: 46, rise: 120 };

/** How far a point is from the metal of a bored ball. Negative inside the metal. */
export const boreGap = ({ radius, trench, shaft, chamber }: Bore, { x, y, z }: Vec3): number => {
  const out = Math.sqrt(x * x + y * y + z * z);
  const hollow = Math.min(
    Math.max(Math.abs(y) - trench.half, radius - trench.depth - Math.sqrt(x * x + z * z)),
    Math.max(Math.sqrt(x * x + y * y) - shaft, -z),
    out - chamber,
  );
  return Math.max(out - radius, -hollow);
};

/** Straight away from the nearest metal. */
const boreNormal = (bore: Bore, p: Vec3): Vec3 => {
  const slope = (axis: 'x' | 'y' | 'z'): number => boreGap(bore, { ...p, [axis]: p[axis] + 0.5 }) - boreGap(bore, { ...p, [axis]: p[axis] - 0.5 });
  const way = vec(slope('x'), slope('y'), slope('z'));
  return length(way) > 1e-6 ? scale(way, 1 / length(way)) : vec(0, 1, 0);
};

/** How far along a line of this length the metal of a bored ball is, or null if it is not in the way. */
export const boreAhead = (bore: Bore, from: Vec3, way: Vec3, reach: number, room = 0): number | null => {
  let gone = 0;
  for (let i = 0; i < 60 && gone < reach; i++) {
    const gap = boreGap(bore, add(from, scale(way, gone))) - room;
    if (gap < 1) return gone;
    gone += gap;
  }
  return null;
};

/** A small harbour town that stands on the ground, with a landing bay between its halls. Height zero is ground level. */
const port: Hull = {
  blocks: [
    box(0, -30, 0, 640, 100, 640), box(0, 26, 170, 190, 12, 190),
    box(-215, 62, 130, 130, 84, 300), box(215, 62, 130, 130, 84, 300),
    box(0, 210, -190, 120, 380, 110), box(-170, 130, -170, 96, 220, 96), box(165, 105, -190, 130, 170, 90),
    box(-265, 80, -90, 60, 120, 60), box(262, 95, -70, 60, 150, 60), box(0, 60, -60, 260, 80, 70),
    box(0, 440, -190, 16, 80, 16),
  ],
  balls: [{ at: vec(-90, 20, -260), radius: 62 }, { at: vec(262, 20, -250), radius: 50 }],
  berth: vec(0, 56, 170),
};

export const STATION_DESIGNS = ['wheel', 'hangar', 'gantry', 'refinery', 'city', 'port'] as const;
export type StationDesign = (typeof STATION_DESIGNS)[number];

/** The wheel spins, so ships are simply kept away from it. */
export const STATION_HULLS: Record<StationDesign, Hull | null> = { wheel: null, hangar, gantry, refinery, city: CITY_HULL, port };
/** How far each station reaches from its middle. */
export const STATION_REACH: Record<StationDesign, number> = { wheel: 150, hangar: 330, gantry: 320, refinery: 200, city: CITY_REACH, port: 480 };

/** Something with a hull, somewhere in space. */
export interface Solid {
  position: Vec3;
  orientation: Quat;
  hull: Hull;
}

export const unturn = ({ x, y, z, w }: Quat): Quat => ({ x: -x, y: -y, z: -z, w });

/** A point in space as the hull sees it. */
export const toHull = ({ position, orientation }: Omit<Solid, 'hull'>, point: Vec3): Vec3 =>
  rotate(unturn(orientation), sub(point, position));
export const fromHull = ({ position, orientation }: Omit<Solid, 'hull'>, point: Vec3): Vec3 =>
  add(position, rotate(orientation, point));

/**
 * Where a ball of this size overlaps the hull, how to get it out: which way, and how far.
 * Null if it is clear.
 */
export const overlap = (solid: Solid, point: Vec3, room = SHIP_ROOM): { normal: Vec3; depth: number } | null => {
  const p = toHull(solid, point);
  let deepest: { normal: Vec3; depth: number } | null = null;
  const consider = (normal: Vec3, depth: number): void => {
    if (depth > (deepest?.depth ?? 0)) deepest = { normal, depth };
  };
  for (const { at, half } of solid.hull.blocks) {
    if (Math.abs(p.x - at.x) > half.x + room || Math.abs(p.y - at.y) > half.y + room || Math.abs(p.z - at.z) > half.z + room) continue;
    const o = sub(p, at);
    const nearest = vec(clamp(o.x, -half.x, half.x), clamp(o.y, -half.y, half.y), clamp(o.z, -half.z, half.z));
    const away = sub(o, nearest);
    const gap = length(away);
    if (gap >= room) continue;
    if (gap > 0) {
      consider(scale(away, 1 / gap), room - gap);
      continue;
    }
    // Its middle is inside the box: leave by the nearest side.
    const [dx, dy, dz] = [half.x - Math.abs(o.x), half.y - Math.abs(o.y), half.z - Math.abs(o.z)];
    const least = Math.min(dx, dy, dz);
    const normal = least === dx ? vec(Math.sign(o.x) || 1, 0, 0) : least === dy ? vec(0, Math.sign(o.y) || 1, 0) : vec(0, 0, Math.sign(o.z) || 1);
    consider(normal, least + room);
  }
  for (const { at, radius } of solid.hull.balls) {
    const gap = distance(p, at);
    if (gap < radius + room) consider(gap > 0 ? scale(sub(p, at), 1 / gap) : vec(0, 1, 0), radius + room - gap);
  }
  if (solid.hull.bore) {
    const gap = boreGap(solid.hull.bore, p);
    if (gap < room) consider(boreNormal(solid.hull.bore, p), room - gap);
  }
  if (solid.hull.ring) {
    const { radius, tube } = solid.hull.ring;
    const off = Math.hypot(p.x, p.y) || 1e-6;
    const [across, along] = [off - radius, p.z];
    const gap = Math.hypot(across, along) || 1e-6;
    if (gap < tube + room) consider(vec((p.x / off) * (across / gap), (p.y / off) * (across / gap), along / gap), tube + room - gap);
  }
  // TypeScript does not see that `consider` sets this.
  const found = deepest as { normal: Vec3; depth: number } | null;
  return found && { normal: rotate(solid.orientation, found.normal), depth: found.depth };
};

export const isInHull = (solid: Solid, point: Vec3): boolean => overlap(solid, point, 0.01) !== null;

/** Which room of a hull a point is in, or -1 if it is in none of them. */
export const roomOf = (solid: Omit<Solid, 'hull'> & { hull: Hull | null }, point: Vec3): number => {
  const p = toHull(solid, point);
  return solid.hull?.rooms?.findIndex(({ at, half }) => Math.abs(p.x - at.x) < half.x && Math.abs(p.y - at.y) < half.y && Math.abs(p.z - at.z) < half.z) ?? -1;
};

/** How far along a line from `a` to `b` it enters a box, from 0 to 1, or null if it misses. */
const enters = (a: Vec3, b: Vec3, { at, half }: Block, room = 0): number | null => {
  let [enter, leave] = [0, 1];
  for (const axis of ['x', 'y', 'z'] as const) {
    const [start, way, side] = [a[axis] - at[axis], b[axis] - a[axis], half[axis] + room];
    if (Math.abs(way) < 1e-9) {
      if (Math.abs(start) >= side) return null;
      continue;
    }
    const [near, far] = [(-side - start) / way, (side - start) / way];
    enter = Math.max(enter, Math.min(near, far));
    leave = Math.min(leave, Math.max(near, far));
  }
  return enter < leave ? enter : null;
};

/** How far off the first box of a hull is, going from `a` to `b`, or null if none is in the way. Both are as the hull sees them. */
export const blockAhead = (hull: Hull, a: Vec3, b: Vec3, room: number): number | null => {
  let first: number | null = null;
  for (const block of hull.blocks) {
    const at = enters(a, b, block, room);
    if (at !== null && (first === null || at < first)) first = at;
  }
  return first === null ? null : first * distance(a, b);
};

/** True if no wall of the hull stands between two points. */
export const inSight = (solid: Solid, from: Vec3, to: Vec3): boolean => {
  const [a, b] = [toHull(solid, from), toHull(solid, to)];
  const { bore } = solid.hull;
  if (bore) {
    const apart = distance(a, b);
    const way = scale(sub(b, a), 1 / Math.max(1, apart));
    // A gun stands on the metal, so start a little way off it.
    if (boreAhead(bore, add(a, scale(way, 12)), way, apart - 12) !== null) return false;
  }
  return !solid.hull.blocks.some((block) => enters(a, b, block) !== null);
};
