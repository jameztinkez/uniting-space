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

/** Shards of ice round a frozen hall, open at the front. Each is [x, z, width, bottom, top]. */
export const SHARDS = [
  [0, -120, 84, -190, 260], [-96, -84, 60, -140, 170], [100, -90, 64, -160, 205], [-146, 10, 50, -110, 110], [150, 0, 46, -100, 130], [-120, 104, 36, -80, 62], [124, 98, 38, -90, 74],
] as const;
const crystal: Hull = {
  blocks: [box(0, -52, 0, 210, 16, 230), ...SHARDS.map(([x, z, w, low, high]) => box(x, (low + high) / 2, z, w, high - low, w))],
  balls: [],
  berth: vec(0, -6, 40),
};

/** A crucible hung between four chimneys, with a bay underneath. */
const furnace: Hull = {
  blocks: [
    box(0, -92, 0, 330, 44, 330), box(0, -130, 0, 220, 40, 220),
    ...[-125, 125].flatMap((x) => [-125, 125].map((z) => box(x, 50, z, 58, 250, 58))),
    box(0, 118, -125, 192, 24, 24), box(-125, 118, 0, 24, 24, 192), box(125, 118, 0, 24, 24, 192),
    box(0, -30, -125, 192, 80, 40),
  ],
  balls: [{ at: vec(0, 96, 0), radius: 78 }],
  berth: vec(0, -38, 60),
};

/** A long deck slung under three balloons. */
const balloon: Hull = {
  blocks: [
    box(0, -118, 0, 130, 18, 330), box(0, -146, -10, 84, 38, 240), box(0, -88, -110, 96, 42, 90), box(0, -58, -122, 60, 20, 50),
    box(-96, -118, -60, 62, 10, 90), box(96, -118, -60, 62, 10, 90),
  ],
  balls: [{ at: vec(0, 92, -40), radius: 108 }, { at: vec(-150, 40, -70), radius: 62 }, { at: vec(150, 40, -70), radius: 62 }],
  berth: vec(0, -78, 80),
};

/** A tree far too large for any planet. Ships land on a platform at its foot, under the leaves. */
const tree: Hull = {
  blocks: [
    box(0, -20, -50, 62, 320, 62), box(0, -74, 80, 170, 12, 170), box(0, -100, 10, 40, 40, 90),
    box(-74, -160, -50, 90, 34, 40), box(74, -160, -50, 90, 34, 40), box(0, -160, -120, 40, 34, 90), box(0, -160, 20, 40, 34, 90),
    box(-70, 96, -60, 90, 20, 20), box(70, 96, -60, 90, 20, 20),
  ],
  balls: [
    { at: vec(0, 178, -50), radius: 96 }, { at: vec(-122, 124, -70), radius: 70 }, { at: vec(122, 118, -72), radius: 72 },
    { at: vec(10, 116, -160), radius: 66 }, { at: vec(-60, 140, 40), radius: 58 }, { at: vec(66, 148, 36), radius: 56 },
  ],
  berth: vec(0, -26, 90),
};

/** A tower with five roofs, standing in a courtyard with a great wheel behind it. */
export const ROOFS = Array.from({ length: 5 }, (_, i) => ({ y: -68 + i * 54, body: 118 - i * 16, eaves: 190 - i * 22 }));
const pagoda: Hull = {
  blocks: [
    box(0, -118, 0, 420, 20, 420), box(0, -138, 0, 330, 20, 330), box(0, -156, 0, 230, 16, 230),
    ...ROOFS.flatMap(({ y, body, eaves }) => [box(0, y - 16, -80, body, 44, body), box(0, y + 12, -80, eaves, 10, eaves)]),
    box(0, 186, -80, 10, 60, 10),
    box(0, 36, -196, 270, 270, 12),
    box(-150, -92, 90, 56, 32, 56), box(150, -92, 90, 56, 32, 56), box(-150, -58, 90, 78, 8, 78), box(150, -58, 90, 78, 8, 78),
  ],
  balls: [],
  berth: vec(0, -66, 110),
};

/** A stepped pyramid with a passage right through its foot. */
export const TIERS = Array.from({ length: 7 }, (_, i) => ({ y: -110 + i * 40, wide: 440 - i * 52 }));
/** How far to each side of the middle the passage reaches, and how many tiers it cuts through. */
export const PASSAGE = { half: 50, tiers: 2 };
const pyramid: Hull = {
  blocks: [
    box(0, -140, 0, 480, 20, 480),
    ...TIERS.flatMap(({ y, wide }, i) => {
      if (i >= PASSAGE.tiers) return [box(0, y, 0, wide, 40, wide)];
      const side = wide / 2 - PASSAGE.half;
      return [-1, 1].map((s) => box(s * (PASSAGE.half + side / 2), y, 0, side, 40, wide));
    }),
    box(0, 176, 0, 104, 52, 80), box(0, 224, -8, 84, 48, 18),
  ],
  balls: [],
  berth: vec(0, -90, 0),
};

/** A street of columns between a triumphal arch and a temple. */
export const COLUMNS = [-96, -48, 0, 48, 96, 144, 192].flatMap((z) => [-112, 112].map((x) => ({ x, z })));
const forum: Hull = {
  blocks: [
    box(0, -82, 0, 320, 24, 640), box(0, -104, 0, 260, 20, 560),
    ...COLUMNS.map(({ x, z }) => box(x, -2, z, 18, 136, 18)),
    ...[-112, 112].map((x) => box(x, 76, 48, 34, 20, 330)),
    // The arch.
    ...[-92, 92].map((x) => box(x, 14, 282, 72, 168, 52)), box(0, 126, 282, 256, 56, 56),
    // The temple, up its steps.
    box(0, -56, -226, 270, 28, 170), box(0, 14, -250, 180, 112, 110), box(0, 80, -228, 262, 20, 164), box(0, 102, -228, 170, 24, 160), box(0, 122, -228, 70, 16, 158),
    ...[-116, -70, -24, 24, 70, 116].map((x) => box(x, 14, -154, 14, 112, 14)),
  ],
  balls: [],
  berth: vec(0, -28, 90),
};

/** The main street of a frontier town. Each building is [x, z, height, depth], and they face each other over the landing pad. */
export const TOWN = [
  [-112, -146, 78, 78], [-112, -62, 58, 78], [-112, 22, 70, 78], [112, -146, 62, 78], [112, -62, 84, 78], [112, 22, 56, 78],
] as const;
const township: Hull = {
  blocks: [
    box(0, -60, 0, 310, 20, 500), box(0, -82, 0, 240, 24, 420),
    ...TOWN.flatMap(([x, z, tall, deep]) => [box(x, -50 + tall / 2, z, 70, tall, deep), box(x - Math.sign(x) * 36, -42 + tall / 2, z, 4, tall + 16, deep + 2)]),
    // The town hall, across the far end.
    box(0, -6, -212, 112, 88, 58), box(0, 74, -212, 36, 76, 36), box(0, 126, -212, 14, 28, 14),
    // A water tower and a wind pump, either side of the way in.
    box(-112, -14, 172, 56, 72, 56), box(-112, 56, 172, 76, 68, 76),
    box(112, 30, 172, 26, 160, 26), box(112, 122, 190, 84, 84, 8),
  ],
  balls: [],
  berth: vec(0, -10, 100),
};

/** A tall lighthouse on a rock, with a harbour wall round the landing pad. */
const lighthouse: Hull = {
  blocks: [
    box(0, -102, 40, 290, 18, 310), box(0, -134, -30, 230, 46, 230),
    box(0, -30, -100, 92, 126, 92), box(0, 80, -100, 76, 96, 76), box(0, 152, -100, 64, 50, 64),
    box(0, 182, -100, 104, 8, 104), box(0, 206, -100, 54, 40, 54), box(0, 236, -100, 26, 22, 26),
    box(-104, -68, -56, 66, 50, 84), box(104, -70, -40, 62, 46, 70),
    ...[-134, 134].flatMap((x) => [box(x, -80, 110, 22, 28, 170), box(x, -48, 186, 16, 44, 16)]),
  ],
  balls: [],
  berth: vec(0, -50, 100),
};

/** A stone lion with the head of a queen. Ships land between its paws. */
const sphinx: Hull = {
  blocks: [
    box(0, -130, 0, 300, 24, 540), box(0, -150, 0, 230, 16, 430),
    box(0, -62, -140, 126, 112, 230), box(-76, -78, -200, 44, 80, 110), box(76, -78, -200, 44, 80, 110),
    box(0, -40, -20, 116, 156, 76),
    box(0, 88, 0, 78, 100, 84), box(0, 78, -20, 136, 116, 48), box(0, 146, -6, 70, 18, 70),
    ...[-80, 80].map((x) => box(x, -99, 118, 38, 38, 230)),
    ...[-128, 128].flatMap((x) => [box(x, -110, 224, 38, 16, 38), box(x, -6, 224, 24, 192, 24)]),
  ],
  balls: [],
  berth: vec(0, -76, 140),
};

/** A tower with a roulette wheel on the front of it, two dice, and an arch of lights to fly out through. */
export const ROULETTE = { y: 74, z: -88, across: 200 };
const casino: Hull = {
  blocks: [
    box(0, -110, 0, 340, 24, 420), box(0, -130, 0, 250, 16, 320),
    box(0, -10, -150, 210, 176, 90), box(0, 110, -150, 130, 64, 70), box(0, 162, -150, 80, 40, 50), box(0, 210, -150, 10, 56, 10),
    box(0, ROULETTE.y, ROULETTE.z, 176, 176, 18),
    ...[-122, 122].flatMap((x) => [box(x, -64, 14, 68, 68, 68), box(x, -30, 176, 26, 136, 26)]),
    box(0, 52, 176, 290, 32, 28), box(0, 80, 176, 130, 30, 16),
  ],
  balls: [],
  berth: vec(0, -56, 80),
};

/** A great thatched roof on a platform, with smaller ones round it, two flat trees, and a giraffe to keep watch. */
/** Where the letter bricks are. */
export const BRICKS = [[-125, -51, -112], [-125, 11, -112], [125, -51, -112], [-125, -51, 112], [125, -51, 112], [125, 11, 112], [132, 73, 108]] as const;
export const HUTS = [[-128, 112], [128, 112]] as const;
export const ACACIAS = [[-134, 10, 128, 44], [-120, -128, 112, 74]] as const;
const lodge: Hull = {
  blocks: [
    box(0, -90, 0, 330, 16, 330), box(0, -112, 0, 210, 28, 210),
    box(0, -50, -80, 140, 64, 140), box(0, 2, -80, 176, 40, 176), box(0, 46, -80, 104, 48, 104), box(0, 88, -80, 40, 40, 40),
    ...HUTS.flatMap(([x, z]) => [box(x, -64, z, 48, 36, 48), box(x, -34, z, 56, 28, 56)]),
    ...ACACIAS.flatMap(([x, z, wide, y]) => [box(x, (y - 82) / 2, z, 12, y + 82, 12), box(x, y + 8, z, wide * 0.8, 20, wide * 0.8)]),
    // The giraffe: legs, body, neck and head.
    box(128, -52, 14, 34, 60, 62), box(128, -10, 14, 36, 36, 74), box(128, 58, 48, 18, 110, 20), box(128, 118, 62, 20, 20, 44),
    // Tusks over the way in.
    ...[-1, 1].flatMap((s) => [box(s * 70, -46, 150, 18, 72, 18), box(s * 56, 6, 150, 34, 40, 14), box(s * 24, 34, 150, 44, 20, 12)]),
  ],
  balls: [],
  berth: vec(0, -42, 70),
};

/** A cathedral with its doors open. Ships fly in and land in the middle of it. */
export const BUTTRESSES = [-170, -110, -50, 10, 70, 130] as const;
const cathedral: Hull = {
  blocks: [
    box(0, -92, 0, 260, 24, 540),
    ...[-76, 76].map((x) => box(x, 0, -26, 16, 160, 400)),
    box(0, 88, -26, 168, 16, 400), box(0, 112, -26, 100, 34, 400), box(0, 138, -26, 40, 22, 400), box(0, 0, -230, 168, 160, 16),
    // Two towers, and the wall between them over the doors.
    ...[-90, 90].flatMap((x) => [box(x, 30, 200, 60, 220, 60), box(x, 164, 200, 40, 52, 40), box(x, 212, 200, 18, 50, 18)]),
    box(0, 82, 196, 120, 104, 36), box(0, 146, 196, 60, 28, 24),
    box(0, 184, -60, 34, 78, 34), box(0, 246, -60, 14, 50, 14),
    ...BUTTRESSES.flatMap((z) => [-1, 1].flatMap((s) => [box(s * 118, -36, z, 16, 92, 12), box(s * 102, 22, z, 36, 14, 8)])),
  ],
  balls: [],
  berth: vec(0, -38, 10),
};

/** Where the studs of a boot are, from back to front. */
export const STUDS = [-150, -100, 40, 100, 160] as const;

const toybox: Hull = {
  blocks: [
    box(0, -90, 0, 340, 16, 340),
    // The box, the spring, and whoever lives in it.
    box(0, -30, -95, 124, 104, 124), box(0, 46, -95, 40, 50, 40), box(0, 166, -95, 34, 44, 34),
    ...BRICKS.map(([x, y, z]) => box(x, y, z, 62, 62, 62)),
  ],
  balls: [{ at: vec(0, 108, -95), radius: 44 }],
  berth: vec(0, -42, 50),
};

/** A football boot. Ships land on the toe. */
const boot: Hull = {
  blocks: [
    box(0, -126, 20, 128, 24, 390),
    ...[-46, 46].flatMap((x) => STUDS.map((z) => box(x, -150, z, 24, 30, 24))),
    box(0, -82, 20, 146, 66, 372),
    box(0, 36, -98, 132, 172, 142), box(0, 128, -98, 146, 20, 156), box(0, 40, -20, 62, 176, 18),
  ],
  balls: [],
  berth: vec(0, -8, 118),
};

/** A referee's whistle. Ships land on the flat of it, and nobody blows it while they do. */
const whistle: Hull = {
  blocks: [
    box(0, -145, -70, 124, 190, 134), box(0, -145, -70, 124, 134, 190),
    box(0, -78, 66, 112, 58, 270), box(0, -66, -196, 16, 64, 64),
  ],
  balls: [],
  berth: vec(0, -8, 100),
};

/** A cat, sitting up very straight on a cushion. Ships land between its paws. */
const cat: Hull = {
  blocks: [
    box(0, -102, 16, 270, 40, 290),
    ...[-40, 40].map((x) => box(x, -62, 4, 38, 42, 80)),
    box(0, -20, -66, 116, 130, 96),
    ...[-36, 36].map((x) => box(x, 154, -52, 32, 44, 18)),
  ],
  balls: [{ at: vec(0, 98, -48), radius: 58 }],
  berth: vec(0, -42, 98),
};

/** A lion, fast asleep on a flat rock. Ships land between its paws, under its chin. */
const lion: Hull = {
  blocks: [
    box(0, -102, 6, 290, 40, 340),
    box(0, -24, -84, 140, 116, 150),
    ...[-66, 66].map((x) => box(x, -64, 70, 38, 38, 170)),
  ],
  balls: [{ at: vec(0, 22, 14), radius: 84 }],
  berth: vec(0, -46, 142),
};

/** The curved towers of a temple: where each stands, how wide its foot is and how tall it is. */
export const SPIRES = [
  { x: 0, z: -90, wide: 116, tall: 250 }, { x: -96, z: -90, wide: 66, tall: 138 }, { x: 96, z: -90, wide: 66, tall: 138 },
  { x: 0, z: -186, wide: 66, tall: 138 }, { x: 0, z: 10, wide: 74, tall: 112 },
];
/** A temple on a great open lotus. Ships land on the steps at the front, between two rows of lamps. */
const mandir: Hull = {
  blocks: [
    box(0, -112, -40, 330, 28, 380), box(0, -88, -70, 280, 22, 280), box(0, -142, -40, 220, 34, 260),
    // Each tower gets narrower on its way up.
    ...SPIRES.flatMap(({ x, z, wide, tall }) => [box(x, -77 + tall * 0.25, z, wide, tall * 0.5, wide), box(x, -77 + tall * 0.68, z, wide * 0.72, tall * 0.4, wide * 0.72), box(x, -77 + tall * 1.02, z, 14, tall * 0.32, 14)]),
  ],
  balls: [],
  berth: vec(0, -73, 108),
};

/** A great chariot with four white horses, stopped in the middle of a gallop. Ships land on the deck behind the driver's seat. */
const chariot: Hull = {
  blocks: [
    box(0, -58, -96, 190, 26, 210), ...[-62, 62].map((x) => box(x, -30, 2, 66, 60, 14)), box(0, -92, 60, 14, 14, 330),
    ...[-104, 104].map((x) => box(x, -62, -100, 18, 176, 176)),
    ...[-1, 1].map((s) => box(s * 82, 40, -176, 10, 190, 10)), box(0, 140, -160, 190, 30, 90),
    ...[-134, -64, 64, 134].flatMap((x, i) => { const z = 150 + (i === 1 || i === 2 ? 34 : 0); return [box(x, -40, z, 46, 56, 118), box(x, 14, z + 70, 26, 78, 46), box(x, 46, z + 100, 24, 28, 56), box(x, -96, z, 34, 70, 100)]; }),
  ],
  balls: [],
  berth: vec(0, -20, -80),
};

/** A machine that drinks from a star. It hangs over its funnel, and ships land on the deck at the front. */
const siphon: Hull = {
  blocks: [
    box(0, -215, 0, 380, 50, 380), box(0, -165, 0, 270, 50, 270), box(0, -115, 0, 170, 50, 170), box(0, -80, 0, 100, 40, 100),
    box(0, 150, 0, 84, 70, 84), box(0, 215, 0, 30, 70, 30),
    ...[-1, 1].flatMap((s) => [box(s * 150, 20, 0, 130, 34, 34), box(s * 226, 20, 0, 40, 190, 74), box(s * 60, 20, -150, 34, 30, 120), box(s * 60, 20, -224, 74, 150, 40)]),
    box(0, -6, 176, 150, 14, 160), box(0, 20, 96, 60, 40, 30),
  ],
  balls: [{ at: vec(0, 20, 0), radius: 104 }],
  berth: vec(0, 28, 190),
};

/** What a train is made of, as far as ships are concerned: the engine is much the same size as its trucks. */
export const TRUCK: Hull = { blocks: [box(0, 4, 0, 100, 128, 224)], balls: [], berth: null };

/** One for each theme, for a faction to be proud of. */
export const LANDMARKS = ['crystal', 'furnace', 'balloon', 'tree', 'pagoda', 'pyramid', 'forum', 'township', 'lighthouse', 'sphinx', 'casino', 'lodge', 'cathedral', 'toybox', 'siphon', 'boot', 'whistle', 'cat', 'lion', 'mandir', 'chariot'] as const;
export type Landmark = (typeof LANDMARKS)[number];
export const isLandmark = (design: StationDesign): design is Landmark => (LANDMARKS as readonly string[]).includes(design);

export const STATION_DESIGNS = ['wheel', 'hangar', 'gantry', 'refinery', 'city', 'port', ...LANDMARKS] as const;
export type StationDesign = (typeof STATION_DESIGNS)[number];

/** The wheel spins, so ships are simply kept away from it. */
export const STATION_HULLS: Record<StationDesign, Hull | null> = { wheel: null, hangar, gantry, refinery, city: CITY_HULL, port, crystal, furnace, balloon, tree, pagoda, pyramid, forum, township, lighthouse, sphinx, casino, lodge, cathedral, toybox, siphon, boot, whistle, cat, lion, mandir, chariot };
/** How far each station reaches from its middle. */
export const STATION_REACH: Record<StationDesign, number> = { wheel: 150, hangar: 330, gantry: 320, refinery: 200, city: CITY_REACH, port: 540, crystal: 312, furnace: 285, balloon: 235, tree: 285, pagoda: 326, pyramid: 374, forum: 374, township: 306, lighthouse: 300, sphinx: 345, casino: 300, lodge: 262, cathedral: 334, toybox: 264, siphon: 362, boot: 280, whistle: 290, cat: 250, lion: 275, mandir: 312, chariot: 335 };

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
