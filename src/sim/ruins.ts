import { type Block, type Hull, fromHull, roomOf, toHull } from './hulls';
import { type Vec3, clamp, distance, vec } from './math';
import type { Crate, Salvage } from './salvage';
import type { RuinDef, SystemDef } from './system';
import type { Place, World, WorldEvent } from './world';

export const RUIN_DESIGNS = ['temple', 'colossus'] as const;
export type RuinDesign = (typeof RUIN_DESIGNS)[number];

/** What a ruin is made of. Its doors slide by `slide` once every stone is awake. */
export interface RuinPlan {
  body: Block[];
  doors: { block: Block; slide: Vec3 }[];
  stones: Vec3[];
  rooms: Block[];
  /** Where the treasure lies, the best last. */
  caches: Vec3[];
  /** Beside the words on the wall. */
  chest: Vec3;
}

const box = (x: number, y: number, z: number, w: number, h: number, l: number): Block => ({ at: vec(x, y, z), half: vec(w / 2, h / 2, l / 2) });
const both = (make: (side: number) => Block): Block[] => [make(-1), make(1)];

export const STONE = { half: vec(38, 260, 38) };
/** Stones in a circle, rising and falling as it goes round. */
const circle = (count: number, radius: number, rise: number, from: number): Vec3[] =>
  Array.from({ length: count }, (_, i) => {
    const angle = from + (i * Math.PI * 2) / count;
    return vec(Math.sin(angle) * radius, Math.sin(angle * 2 + 0.6) * rise, Math.cos(angle) * radius);
  });

/** Two stepped pyramids, one the reflection of the other, with a passage right through where they meet. */
const temple: RuinPlan = {
  body: [
    ...both((s) => box(s * 490, 0, 0, 620, 300, 1600)),
    ...both((s) => box(0, 0, s * 490, 360, 300, 620)).flatMap(({ at }) => [
      ...both((s) => box(s * 125, 0, at.z, 110, 300, 620)), ...both((s) => box(0, s * 105, at.z, 140, 90, 620)),
    ]),
    ...both((s) => box(0, s * 220, 0, 1280, 140, 1280)), ...both((s) => box(0, s * 355, 0, 960, 130, 960)),
    ...both((s) => box(0, s * 480, 0, 640, 120, 640)), ...both((s) => box(0, s * 595, 0, 340, 110, 340)), ...both((s) => box(0, s * 710, 0, 110, 120, 110)),
    // Columns along two edges, some still holding up what they were built to hold.
    ...[-720, 720].flatMap((x) => [-680, -340, 0, 340, 680].map((z) => box(x, 270, z, 60, 240, 60))),
    ...[-720, 720].flatMap((x) => [-510, 170].map((z) => box(x, 410, z, 90, 40, 420))),
    // Steps up to the way in, front and back.
    ...both((s) => box(0, -90, s * 840, 420, 60, 80)), ...both((s) => box(0, -125, s * 900, 560, 50, 120)),
  ],
  doors: both((s) => box(0, 0, s * 740, 136, 116, 40)).map((block) => ({ block, slide: vec(0, -118, 0) })),
  stones: circle(7, 1650, 420, 0.224),
  rooms: [box(0, 0, 0, 360, 300, 360), ...both((s) => box(0, 0, s * 490, 140, 120, 620))],
  caches: [vec(-120, -120, 90), vec(120, -120, 90), vec(-120, -120, -90), vec(120, -120, -90), vec(0, -120, -20)],
  chest: vec(0, -120, 110),
};

/** Somebody enormous, sitting. The mouth is the way in. */
const colossus: RuinPlan = {
  body: [
    box(0, -1290, 150, 1500, 100, 1700), box(0, -700, -120, 1140, 1080, 900), box(0, 60, -500, 1140, 1500, 180), box(0, 860, -500, 820, 120, 180),
    // Legs and feet, side by side.
    ...both((s) => box(s * 260, -480, 420, 320, 280, 640)), ...both((s) => box(s * 260, -900, 610, 280, 680, 260)), ...both((s) => box(s * 260, -1190, 700, 310, 110, 480)),
    box(0, 0, -160, 740, 960, 480), box(0, 400, -160, 1120, 190, 460), ...both((s) => box(s * 470, 60, -140, 210, 560, 250)),
    // Forearms along the thighs, hands open.
    ...both((s) => box(s * 460, -260, 210, 190, 170, 760)), ...both((s) => box(s * 400, -310, 680, 260, 60, 220)), ...both((s) => box(s * 520, -250, 690, 40, 70, 200)),
    box(0, 555, -130, 250, 130, 250),
    // The head is a room.
    box(0, 655, -100, 560, 90, 560), box(0, 1190, -100, 560, 120, 560), ...both((s) => box(s * 240, 915, -100, 80, 430, 560)), box(0, 915, -340, 400, 430, 80),
    ...both((s) => box(s * 145, 780, 140, 110, 160, 80)), box(0, 995, 140, 400, 270, 80), box(0, 950, 205, 64, 130, 60),
    // Its brow, a cloth down each side of the face, and a crown.
    box(0, 1095, 200, 480, 50, 50), ...both((s) => box(s * 330, 830, -150, 100, 620, 420)), box(0, 1275, -100, 660, 70, 660), box(0, 1350, -100, 420, 100, 420), box(0, 1440, -100, 180, 100, 180),
  ],
  doors: [{ block: box(0, 780, 145, 176, 160, 50), slide: vec(0, -150, 0) }],
  stones: circle(6, 1560, 520, 0.55),
  rooms: [box(0, 915, -100, 400, 430, 400), box(0, 780, 140, 180, 160, 80)],
  caches: [vec(-130, 730, 40), vec(130, 730, 40), vec(-130, 730, -200), vec(130, 730, -200), vec(0, 730, -230)],
  chest: vec(0, 730, -120),
};

export const RUINS: Record<RuinDesign, RuinPlan> = { temple, colossus };
export const RUIN_REACH = 2100;

const hullOf = ({ body, doors, stones, rooms }: RuinPlan, open: boolean): Hull => ({
  blocks: [...body, ...stones.map((at) => ({ at, half: STONE.half })), ...(open ? [] : doors.map((d) => d.block))],
  balls: [], berth: vec(), rooms, vast: true,
});
export const RUIN_HULLS = Object.fromEntries(RUIN_DESIGNS.map((d) => [d, { shut: hullOf(RUINS[d], false), open: hullOf(RUINS[d], true) }])) as Record<RuinDesign, Record<'shut' | 'open', Hull>>;

export interface Ruin {
  def: RuinDef;
  place: Place;
  /** Seconds each stone will stay awake. */
  stones: number[];
  /** How far open its doors are, from 0 to 1. */
  open: number;
  /** Set once the pilot has been told what the stones are for, or been in, on this visit. */
  told: boolean;
  inside: boolean;
}

/** How long a stone stays awake, how close a ship must pass to wake it, and how long the doors take. */
export const AWAKE_FOR = 40;
export const WAKE_RANGE = 330;
const OPENING_TIME = 6;

export const ruinMark = (system: string, ruin: string): string => `${system}/${ruin}/open`;

export const createRuins = (system: SystemDef, places: Place[], taken: string[]): Ruin[] =>
  system.ruins.map((def) => {
    const open = taken.includes(ruinMark(system.id, def.id));
    const place = places.find((p) => p.id === def.id)!;
    if (open) place.hull = RUIN_HULLS[def.design].open;
    return { def, place, stones: RUINS[def.design].stones.map(() => (open ? Infinity : 0)), open: open ? 1 : 0, told: false, inside: false };
  });

/** Everything still lying in there, leaving out what this pilot has had. */
export const treasure = ({ def, place }: Ruin, taken: string[]): Crate[] => {
  const { caches, chest } = RUINS[def.design];
  const crates: { at: Vec3; contents: Salvage }[] = caches.map((at, i) => ({
    at, contents: { kind: 'goods', good: def.cargo[Math.min(def.cargo.length - 1, i >> 1)]!, count: i === caches.length - 1 ? 3 : 4 },
  }));
  crates.push({ at: chest, contents: { kind: 'credits', count: def.credits } });
  if (def.key) crates.push({ at: vec(chest.x + 60, chest.y, chest.z), contents: { kind: 'key', count: 1, ...def.key } });
  return crates.flatMap(({ at, contents }, i) => {
    const once = `${def.id}/${i}`;
    if (taken.includes(once) || contents.count === 0) return [];
    const position = fromHull(place, at);
    return [{ position, previousPosition: position, velocity: vec(), contents, life: Infinity, stowedIn: place, once }];
  });
};

/** What is kept once the chest has been opened, and the wall behind it read. */
export const wordsMark = ({ id, design }: Ruin['def']): string => `${id}/${RUINS[design].caches.length}`;

/** The words are cut into the wall behind the chest. */
export const readWords = (world: World, crate: Crate, events: WorldEvent[]): void => {
  const ruin = world.ruins.find((r) => r.place === crate.stowedIn);
  if (ruin && crate.contents.kind === 'credits') events.push({ type: 'ruin', place: ruin.place, phase: 'words', awake: 0, total: 0, words: ruin.def.words });
};

export const awakeIn = ({ stones }: Ruin): number => stones.filter((s) => s > 0).length;

/** The stone the pilot should make for: the nearest one still asleep. */
export const nextStone = (world: World, ruin: Ruin): Vec3 | null => {
  const from = toHull(ruin.place, world.ship.position);
  const asleep = RUINS[ruin.def.design].stones.filter((_, i) => ruin.stones[i] === 0);
  const nearest = asleep.reduce<Vec3 | null>((best, at) => (!best || distance(at, from) < distance(best, from) ? at : best), null);
  return nearest && fromHull(ruin.place, nearest);
};

export const stepRuins = (world: World, dt: number, events: WorldEvent[]): void => {
  for (const ruin of world.ruins) {
    const { place, def, stones } = ruin;
    const plan = RUINS[def.design];
    const say = (phase: Extract<WorldEvent, { type: 'ruin' }>['phase']): void => {
      events.push({ type: 'ruin', place, phase, awake: awakeIn(ruin), total: stones.length, words: null });
    };
    const here = world.relaunchIn <= 0 && distance(place.position, world.ship.position) < place.radius + 700;
    if (!here) ruin.told = ruin.inside = false;

    if (ruin.open === 0) {
      if (here && !ruin.told) {
        ruin.told = true;
        say('near');
      }
      const before = awakeIn(ruin);
      const at = here ? toHull(place, world.ship.position) : null;
      let woken = false;
      plan.stones.forEach((stone, i) => {
        stones[i] = Math.max(0, stones[i]! - dt);
        if (!at || Math.abs(at.x - stone.x) > WAKE_RANGE || Math.abs(at.z - stone.z) > WAKE_RANGE) return;
        const level = clamp(at.y, stone.y - STONE.half.y, stone.y + STONE.half.y);
        if (distance(at, vec(stone.x, level, stone.z)) > WAKE_RANGE) return;
        woken ||= stones[i] === 0;
        stones[i] = AWAKE_FOR;
      });
      if (awakeIn(ruin) === stones.length) {
        stones.fill(Infinity);
        ruin.open = dt / OPENING_TIME;
        world.pilot.taken.push(ruinMark(world.def.id, def.id));
        say('opening');
      } else if (woken) say('stone');
      else if (awakeIn(ruin) < before) say('quiet');
    } else if (ruin.open < 1) {
      ruin.open = Math.min(1, ruin.open + dt / OPENING_TIME);
      if (ruin.open === 1) {
        place.hull = RUIN_HULLS[def.design].open;
        say('open');
      }
    }

    const inside = here && roomOf(place, world.ship.position) >= 0;
    if (inside && !ruin.inside) {
      ruin.inside = true;
      say('entered');
    }
  }
};
