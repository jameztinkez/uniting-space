import type { Block, Hull } from './hulls';
import { vec } from './math';
import { createRng } from './rng';

/**
 * A city in space: four long decks facing each other across an avenue, with towers growing in from all of them,
 * an open harbour half way along, and a great ring round the outside. Ships fly the length of it.
 */
export const CITY = {
  /** Half its length, and from the middle of the avenue to each deck. */
  length: 2200, deck: 470, thick: 50,
  /** Nothing built comes closer to the middle than this. */
  lane: 170,
  /** Half the length of the harbour. */
  harbour: 330,
  ring: { radius: 1500, tube: 80 },
  /** How close to its berth ships must come to dock. */
  reach: 700,
};
export const CITY_REACH = 2480;

/** Each deck is a side of the avenue: below, above, left, right. */
export const SIDES = [0, 1, 2, 3] as const;
export type Side = (typeof SIDES)[number];

/** A block standing on a deck: how far across it, how high off it, and how far along, then its size the same way. Less than nothing is outside. */
export const onDeck = (side: Side, across: number, up: number, along: number, w: number, h: number, l: number): Block => {
  const out = (side % 2 ? 1 : -1) * (CITY.deck - up);
  return side < 2
    ? { at: vec(across, out, along), half: vec(w / 2, h / 2, l / 2) }
    : { at: vec(out, across, along), half: vec(h / 2, w / 2, l / 2) };
};

export interface Tower {
  side: Side;
  across: number;
  along: number;
  width: number;
  height: number;
  depth: number;
}

const plan = (): { towers: Tower[]; outside: Tower[] } => {
  const random = createRng(4177);
  const [towers, outside]: [Tower[], Tower[]] = [[], []];
  for (const side of SIDES) {
    for (let along = -2050; along <= 2050; along += 172) {
      const open = Math.abs(along) < CITY.harbour + 60;
      for (const slot of [-1, 0, 1]) {
        if (random() < (open ? 0.5 : 0.16)) continue;
        // Those at the edges stay low, or they would meet the ones growing from the next deck.
        const most = open ? 90 : slot === 0 ? CITY.deck - CITY.lane : 148;
        towers.push({
          side, along: along + (random() - 0.5) * 40, across: slot * 226 + (random() - 0.5) * 30,
          width: 80 + random() * 60, depth: 70 + random() * 70, height: most * (0.35 + 0.65 * Math.sqrt(random())),
        });
      }
    }
    for (let along = -1900; along <= 1900; along += 380) {
      // The spokes of the ring leave from the middle.
      if (along === 0) continue;
      outside.push({
        side, along: along + (random() - 0.5) * 120, across: (random() - 0.5) * 300,
        width: 120 + random() * 160, depth: 140 + random() * 140, height: 50 + random() ** 2 * 210,
      });
    }
  }
  return { towers, outside };
};
export const { towers: TOWERS, outside: OUTSIDE } = plan();

const { length: L, deck: D, thick, ring } = CITY;
const spoke = ring.radius - ring.tube + 10 - D - thick;

export const CITY_HULL: Hull = {
  vast: true,
  blocks: [
    ...SIDES.map((side) => onDeck(side, 0, -thick / 2, 0, 640, thick, L * 2)),
    ...TOWERS.map((t) => onDeck(t.side, t.across, t.height / 2, t.along, t.width, t.height, t.depth)),
    ...OUTSIDE.map((t) => onDeck(t.side, t.across, -thick - t.height / 2, t.along, t.width, t.height, t.depth)),
    ...SIDES.map((side) => onDeck(side, 0, -thick - spoke / 2, 0, 70, spoke, 110)),
    // The great frames ships fly in through, which tie the decks together.
    ...[-L - 20, L + 20].flatMap((z) => SIDES.map((side) => onDeck(side, 0, -70, z, 1220, 140, 90))),
    ...[-1100, 1100].flatMap((z) => [-1, 1].flatMap((x) => [-1, 1].map((y): Block => ({ at: vec(x * 405, y * 405, z), half: vec(85, 85, 30) })))),
  ],
  balls: [],
  ring,
  berth: vec(0, 0, 0),
  harbour: CITY.reach,
};
