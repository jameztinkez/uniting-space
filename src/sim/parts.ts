import { STARTER_SHIP, type ShipStats } from './ship';

/** Places on the ship that always hold one part. */
export const SLOTS = ['engine', 'wings', 'hold', 'thrusters', 'shield', 'lasers'] as const;
export type Slot = (typeof SLOTS)[number];

export const SLOT_NAMES: Record<Slot, string> = {
  engine: 'Engine', wings: 'Wings', hold: 'Hold', thrusters: 'Thrusters', shield: 'Shield', lasers: 'Lasers',
};

interface Part {
  slot: Slot;
  name: string;
  price: number;
  note: string;
  /** Power it draws from the engine. For engines, the power supplied. */
  power: number;
  /** Never sold: it has to be won. The part it is built on gives it its shape. */
  prize?: PartBase;
  /** All temper. A ship with any of these fitted has half the shield and half the hull. */
  feisty?: true;
  apply(stats: ShipStats): void;
}

const turn = (s: ShipStats, by: number): void => {
  s.pitchRate *= by;
  s.yawRate *= by;
  s.rollRate *= by;
};

const define = <T extends Record<string, Part>>(parts: T): { [K in keyof T]: Part } => parts;

/** The first part listed for each slot is the one every ship starts with. */
export const PARTS = define({
  'engine-wren': { slot: 'engine', name: 'Wren', price: 0, power: 4, note: 'The engine every pilot starts with.', apply: () => {} },
  'engine-kestrel': {
    slot: 'engine', name: 'Kestrel', price: 3600, power: 8, note: 'Faster, with lasers that recharge sooner.',
    apply: (s) => { s.maxSpeed *= 1.12; s.weaponPower *= 1.25; s.weaponRecharge *= 1.25; },
  },
  'engine-colossus': {
    slot: 'engine', name: 'Colossus', price: 9800, power: 13, note: 'Much faster, in warp too. Enough power for heavy equipment.',
    apply: (s) => {
      s.maxSpeed *= 1.25; s.thrusterSpeed *= 1.08; s.warpSpeed *= 1.2; s.weaponPower *= 1.6; s.weaponRecharge *= 1.6;
    },
  },

  'wings-standard': { slot: 'wings', name: 'Standard', price: 0, power: 0, note: 'A bit of everything.', apply: () => {} },
  'wings-swept': {
    slot: 'wings', name: 'Swept', price: 2400, power: 0, note: 'Faster, but slower to turn.',
    apply: (s) => { s.maxSpeed *= 1.15; s.thrusterSpeed *= 1.12; turn(s, 0.9); },
  },
  'wings-broad': {
    slot: 'wings', name: 'Broad', price: 2100, power: 0, note: 'Turns and strafes sharply, at a lower top speed.',
    apply: (s) => { turn(s, 1.25); s.strafeSpeed *= 1.3; s.maxSpeed *= 0.93; },
  },

  'hold-30': { slot: 'hold', name: 'Small', price: 0, power: 0, note: '30 units.', apply: () => {} },
  'hold-60': {
    slot: 'hold', name: 'Medium', price: 1800, power: 0, note: '60 units. Slightly slower.',
    apply: (s) => { s.holdSize = 60; s.maxSpeed *= 0.94; turn(s, 0.96); },
  },
  'hold-110': {
    slot: 'hold', name: 'Large', price: 5200, power: 0, note: '110 units. Slower, and heavy in turns.',
    apply: (s) => { s.holdSize = 110; s.maxSpeed *= 0.85; s.thrusterSpeed *= 0.92; turn(s, 0.88); },
  },

  'thrusters-standard': { slot: 'thrusters', name: 'Standard', price: 0, power: 0, note: 'About seven seconds of boost.', apply: () => {} },
  'thrusters-long': {
    slot: 'thrusters', name: 'Long burn', price: 1500, power: 0, note: 'Over half as much boost again.',
    apply: (s) => { s.thrusterCapacity *= 1.6; },
  },
  'thrusters-surge': {
    slot: 'thrusters', name: 'Surge', price: 4200, power: 2, note: 'Faster and longer boost that recovers sooner.',
    apply: (s) => { s.thrusterSpeed *= 1.2; s.thrusterCapacity *= 1.3; s.thrusterRecharge *= 1.6; s.coastAcceleration *= 1.5; },
  },

  'shield-standard': { slot: 'shield', name: 'Standard', price: 0, power: 0, note: 'Holds against a raider or two.', apply: () => {} },
  'shield-reinforced': {
    slot: 'shield', name: 'Reinforced', price: 2200, power: 2, note: 'Over half as strong again.',
    apply: (s) => { s.shield *= 1.6; s.shieldRecharge *= 1.25; },
  },
  'shield-bulwark': {
    slot: 'shield', name: 'Bulwark', price: 6400, power: 4, note: 'More than twice the strength.',
    apply: (s) => { s.shield *= 2.4; s.shieldRecharge *= 1.7; },
  },

  'lasers-standard': { slot: 'lasers', name: 'Standard', price: 0, power: 0, note: 'Quick and dependable.', apply: () => {} },
  'lasers-twin': {
    slot: 'lasers', name: 'Twin', price: 2600, power: 2, note: 'Hits 40% harder.',
    apply: (s) => { s.laser.damage *= 1.4; },
  },
  'lasers-lance': {
    slot: 'lasers', name: 'Lance', price: 7200, power: 4, note: 'Hits nearly twice as hard, from further away.',
    apply: (s) => { s.laser.damage *= 1.9; s.laser.range *= 1.25; s.laser.speed *= 1.15; },
  },

  // Won in stories. Each is a little better than money can buy, or good in a way that nothing on sale is.
  'engine-lodestar': {
    slot: 'engine', name: 'Lodestar', price: 0, power: 15, prize: 'engine-colossus', note: 'Found, not built. It pulls towards somewhere, and gets there first.',
    apply: (s) => { s.maxSpeed *= 1.32; s.thrusterSpeed *= 1.12; s.warpSpeed *= 1.35; s.weaponPower *= 1.7; s.weaponRecharge *= 1.7; },
  },
  'wings-umbra': {
    slot: 'wings', name: 'Umbra', price: 0, power: 0, prize: 'wings-swept', note: 'Shaped after something with feathers. Fast, and still sharp in a turn.',
    apply: (s) => { s.maxSpeed *= 1.12; s.thrusterSpeed *= 1.1; turn(s, 1.18); s.strafeSpeed *= 1.2; },
  },
  'hold-lamplighter': {
    slot: 'hold', name: 'Lamplighter', price: 0, power: 0, prize: 'hold-60', note: '85 units, packed so well that the ship hardly notices.',
    apply: (s) => { s.holdSize = 85; s.maxSpeed *= 0.98; },
  },
  'thrusters-comet': {
    slot: 'thrusters', name: 'Comet', price: 0, power: 2, prize: 'thrusters-surge', note: 'Burns twice as long as it should, and nobody knows why.',
    apply: (s) => { s.thrusterSpeed *= 1.22; s.thrusterCapacity *= 2; s.thrusterRecharge *= 1.7; s.coastAcceleration *= 1.6; },
  },
  'shield-verger': {
    slot: 'shield', name: 'Verger', price: 0, power: 4, prize: 'shield-bulwark', note: 'Old, and very strict about what it lets through.',
    apply: (s) => { s.shield *= 2.7; s.shieldRecharge *= 2; s.shieldDelay *= 0.7; },
  },
  'shield-ember': {
    slot: 'shield', name: 'Ember', price: 0, power: 3, prize: 'shield-reinforced', note: 'It goes out, and then it comes straight back on again.',
    apply: (s) => { s.shield *= 2; s.shieldRecharge *= 3.2; s.shieldDelay *= 0.45; },
  },
  'lasers-answer': {
    slot: 'lasers', name: 'Answer', price: 0, power: 4, prize: 'lasers-lance', note: 'Fires sooner after every shot than the last people to see it expected.',
    apply: (s) => { s.laser.damage *= 1.9; s.laser.interval *= 0.82; s.laser.range *= 1.3; s.laser.speed *= 1.2; },
  },

  // Two of a kind, for somebody with more nerve than sense.
  'lasers-feisty': {
    slot: 'lasers', name: 'Feisty', price: 0, power: 1, prize: 'lasers-twin', feisty: true, note: 'Very fast, very cross, and hardly uses any power. Halves your shield and hull.',
    apply: (s) => { s.laser.damage *= 1.7; s.laser.interval *= 0.5; s.laser.power *= 0.3; s.laser.speed *= 1.25; },
  },
  'engine-feisty': {
    slot: 'engine', name: 'Feisty Heart', price: 0, power: 16, prize: 'engine-colossus', feisty: true, note: 'A quarter faster than the best that money can buy. Halves your shield and hull.',
    apply: (s) => { s.maxSpeed *= 1.25 * 1.25; s.thrusterSpeed *= 1.08 * 1.25; s.warpSpeed *= 1.2 * 1.25; s.weaponPower *= 1.7; s.weaponRecharge *= 1.7; },
  },

  // Left in the dark for whoever comes looking.
  'wings-heron': {
    slot: 'wings', name: 'Heron', price: 0, power: 0, prize: 'wings-broad', note: 'Turns on the spot, and loses no speed for it.',
    apply: (s) => { turn(s, 1.4); s.strafeSpeed *= 1.5; },
  },
  'hold-pocket': {
    slot: 'hold', name: 'Deep Pocket', price: 0, power: 0, prize: 'hold-110', note: '140 units. It is bigger inside than out, so do not lean in too far.',
    apply: (s) => { s.holdSize = 140; s.maxSpeed *= 0.9; turn(s, 0.95); },
  },
  'lasers-wasp': {
    slot: 'lasers', name: 'Wasp', price: 0, power: 2, prize: 'lasers-twin', note: 'Lots of small, fast, angry shots.',
    apply: (s) => { s.laser.damage *= 0.8; s.laser.interval *= 0.45; s.laser.speed *= 1.25; },
  },
});
/** Shapes that a prize can take after. */
type PartBase = 'wings-broad' | 'hold-110' | 'lasers-twin' | 'engine-colossus' | 'wings-swept' | 'hold-60' | 'thrusters-surge' | 'shield-bulwark' | 'shield-reinforced' | 'lasers-lance';
export type PartId = keyof typeof PARTS;
export const PART_IDS = Object.keys(PARTS) as [PartId, ...PartId[]];
export const partsFor = (slot: Slot): PartId[] => PART_IDS.filter((id) => PARTS[id].slot === slot);
export const PRIZE_IDS = ['engine-lodestar', 'wings-umbra', 'hold-lamplighter', 'thrusters-comet', 'shield-verger', 'shield-ember', 'lasers-answer', 'wings-heron', 'hold-pocket', 'lasers-wasp', 'lasers-feisty', 'engine-feisty'] as const satisfies readonly PartId[];

/** Things to wear, which change nothing but how the ship looks. All of them are won. */
export const FINERY = {
  lamps: { name: 'Running lights', note: 'A small lamp on every corner of the ship.' },
  stripe: { name: 'Racing stripe', note: 'It does not make you faster. It has been tested.' },
  runes: { name: 'Wing runes', note: 'Copied from a wall that nobody can read.' },
  tail: { name: 'Tail feathers', note: 'Shed by something very large.' },
  garland: { name: 'Garland', note: 'Leaves along the spine. They have not wilted, and they are not going to.' },
  figurehead: { name: 'Figurehead', note: 'One bolt, very large, on the nose. On loan.' },
  icicles: { name: 'Icicles', note: 'For bravery.' },
  claws: { name: 'Claws', note: 'So that they know you are one of theirs.' },
  pennants: { name: 'Pennants', note: 'Meant for a wedding. They have been in a box for ninety years.' },
  constellation: { name: 'Constellation', note: 'Every light that you passed on the way.' },
  balloon: { name: 'Little balloon', note: 'It bobs along behind you. The Aeronauts tie one to every friend.' },
  flags: { name: 'Prayer flags', note: 'A string of small flags, given to you by the Lotus Order.' },
  crest: { name: 'Feather crest', note: 'A fan of long feathers, worn by the Sky Watchers on special days.' },
  halo: { name: 'Halo', note: 'A ring of light behind the cockpit. Rings seem to approve.' },
  antlers: { name: 'Antlers', note: 'Nobody knows what they came off. It must have been enormous.' },
  propeller: { name: 'Propeller', note: 'It has no air to push against, and it spins anyway.' },
  bugle: { name: 'Bugle', note: 'Two navies played the same tune on it, on the same day, for the first time.' },
  plaster: { name: 'Sticking plaster', note: 'From the people of The Pieces, who know that it does not fix anything. It helps anyway.' },
  doormat: { name: 'Welcome mat', note: 'The machines made four billion of these. This one is yours.' },
  'windup-key': { name: 'Wind-up key', note: 'It turns by itself while you fly. Try not to think about what happens when it stops.' },
  'milk-tooth': { name: 'Milk tooth', note: 'A very small one, for something the size of a solar system. It looks good on the front of a ship.' },
  'jar-of-daylight': { name: 'Jar of daylight', note: 'Marigold, in a jar. It never goes out, and it is rather hard to sleep next to.' },
  'stopped-clock': { name: 'Stopped clock', note: 'It says eleven minutes past nine. It is right twice a day, which is more than most pilots can say.' },
  'wing-mirrors': { name: 'Wing mirrors', note: 'Bandits in the mirror are closer than they look.' },
  'rubber-ring': { name: 'Rubber ring', note: 'For pilots who have been to the bottom and back.' },
  'half-and-half-scarf': { name: 'Half-and-half scarf', note: 'Half red and half blue. You will not be thanked for it at either end.' },
  'lion-cub': { name: 'Leo', note: 'A lion cub, in a very small ship. He bounces along beside you, and he thinks that you are following him.' },
  'peacock-feather': { name: 'Peacock feather', note: 'One feather, worn on the head of the ship. In Vrindavan everybody knows who else wears one.' },
  bell: { name: "Ship's bell", note: 'It rings by itself now and then. Pilots pretend not to notice.' },
} as const;
export type FineryId = keyof typeof FINERY;
export const FINERY_IDS = Object.keys(FINERY) as [FineryId, ...FineryId[]];

/** Equipment bolted on besides the parts. Its key is its place in this list, plus one: mines come first. */
export const GEAR = {
  emp: { name: 'EMP', price: 2800, power: 2, note: 'Shuts down every raider within 1.6 km for 6 seconds.' },
  aegis: { name: 'Battleship shield', price: 18000, power: 4, note: 'Weapons cannot hurt you for a minute, but you cannot fire either. Takes five minutes to recharge.' },
  slingshot: { name: 'Slingshot', price: 3200, power: 1, note: 'Hurls you forward at 3,500 m/s, out of danger.' },
  turret: { name: 'Turret', price: 4600, power: 3, note: 'Aims and fires by itself when switched on. Its drag slows you down.' },
  cloak: { name: 'Cloak', price: 12000, power: 5, note: 'Hides you for up to 3 minutes. Firing or being hit ends it.' },
  aegisOnce: { name: 'One-shot shield', price: 1500, power: 2, note: 'A battleship shield that burns out after one use. You cannot fire through it.' },
} as const;
export type GearId = keyof typeof GEAR;
/** Gone once used. The pilot buys another. */
export const SINGLE_USE: readonly GearId[] = ['aegisOnce'];
export const GEAR_IDS = Object.keys(GEAR) as [GearId, ...GearId[]];
/** Mines take key 1. */
export const gearKey = (id: GearId): string => String(GEAR_IDS.indexOf(id) + 2);

/** What the ship looks like underneath its parts. It changes nothing else. Those with a `price` are sold in the showroom, and the rest are won. */
export const SHIP_SHAPES = {
  standard: { name: 'Standard', note: 'Pointed at the front, with wings on the sides. It does the job.' },
  rocket: { name: 'Skyrocket', price: 6000, note: 'Round, pointed, and exactly what you drew when you were six.' },
  saucer: { name: 'Teatime', price: 12_000, note: 'A saucer. No cup. People will say they have seen you, and nobody will believe them.' },
  crosswind: { name: 'Crosswind', price: 20_000, note: 'Four wings, so there’s always one pointing at whoever you’re cross with.' },
  manta: { name: 'Manta', price: 32_000, note: 'All wing and very quiet. It looks as if it is swimming.' },
  hawk: { name: 'Goshawk', note: 'It always looks like it’s seen something small and slow.' },
  ladybird: { name: 'Ladybird', note: 'Ten spots, two feelers, and a lot more engine than you’d think.' },
  // Won somewhere secret, so nobody is told about it before.
  sweetheart: { name: 'Sweetheart', secret: true, note: 'Small, low and curvy. It looks fast even when it is parked.' },
} as const satisfies Record<string, { name: string; note: string; price?: number; secret?: boolean }>;
export type ShipShape = keyof typeof SHIP_SHAPES;
export const SHIP_SHAPE_IDS = Object.keys(SHIP_SHAPES) as [ShipShape, ...ShipShape[]];
/** The ones that have to be won. */
export const PRIZE_SHAPES = ['sweetheart', 'hawk', 'ladybird'] as const satisfies readonly ShipShape[];

/** Things on the ship whose colour the pilot picks. For thrusters it is the flame. */
export const PAINTED = ['hull', ...SLOTS, 'turret', 'finery'] as const;
export type Painted = (typeof PAINTED)[number];

export interface Loadout {
  parts: Record<Slot, PartId>;
  gear: GearId[];
  finery: FineryId[];
  shape: ShipShape;
  colours: Record<Painted, string>;
}

/** The paint each shape comes in. The pilot can change all of it. */
export const SHAPE_COLOURS: Record<ShipShape, Record<Painted, string>> = {
  standard: { hull: '#b9b3a6', wings: '#b9b3a6', hold: '#d9812e', engine: '#4a4d55', thrusters: '#ffa658', shield: '#4a4d55', lasers: '#d9812e', turret: '#4a4d55', finery: '#8fe0ff' },
  rocket: { hull: '#ece6d6', wings: '#d8402c', hold: '#2f5f9e', engine: '#8a8f98', thrusters: '#ffb04a', shield: '#2f5f9e', lasers: '#f0b429', turret: '#8a8f98', finery: '#ffe27a' },
  saucer: { hull: '#c3cad3', wings: '#97a1b0', hold: '#5d6675', engine: '#3f4550', thrusters: '#7dffcf', shield: '#54b89c', lasers: '#e8b23a', turret: '#8e97a5', finery: '#7dffcf' },
  crosswind: { hull: '#e6e8ea', wings: '#2f7f86', hold: '#e08a3c', engine: '#3c444c', thrusters: '#ffc27a', shield: '#2f7f86', lasers: '#e08a3c', turret: '#3c444c', finery: '#ffd9a0' },
  manta: { hull: '#2b3f5a', wings: '#3a5877', hold: '#1b2738', engine: '#121a26', thrusters: '#58c8ff', shield: '#58c8ff', lasers: '#cfe8ff', turret: '#2b3f5a', finery: '#58c8ff' },
  hawk: { hull: '#7a5232', wings: '#9a6c3e', hold: '#d9b98a', engine: '#3a2a1e', thrusters: '#ffb35c', shield: '#e0a93a', lasers: '#eadbb8', turret: '#6d4a2f', finery: '#ffcf6a' },
  ladybird: { hull: '#d3261c', wings: '#1b1b20', hold: '#2a2a30', engine: '#2a2a30', thrusters: '#ffd873', shield: '#f2efe6', lasers: '#f2efe6', turret: '#1b1b20', finery: '#ffd873' },
  sweetheart: { hull: '#1746b8', wings: '#f2f4f8', hold: '#e2b23c', engine: '#f2f4f8', thrusters: '#ffd873', shield: '#e2b23c', lasers: '#e2b23c', turret: '#f2f4f8', finery: '#e2b23c' },
};

export const starterLoadout = (): Loadout => ({
  parts: Object.fromEntries(SLOTS.map((slot) => [slot, partsFor(slot)[0]!])) as Record<Slot, PartId>,
  gear: [],
  finery: [],
  shape: 'standard',
  colours: { ...SHAPE_COLOURS.standard },
});

export const powerSupply = ({ parts }: Loadout): number => PARTS[parts.engine].power;
export const powerUse = ({ parts, gear }: Loadout): number =>
  SLOTS.filter((slot) => slot !== 'engine').reduce((sum, slot) => sum + PARTS[parts[slot]].power, 0) +
  gear.reduce((sum, id) => sum + GEAR[id].power, 0);

/** The ship these parts add up to. */
export const statsFor = (loadout: Loadout): ShipStats => {
  const stats = structuredClone(STARTER_SHIP);
  for (const slot of SLOTS) PARTS[loadout.parts[slot]].apply(stats);
  // Once, however many of them there are.
  if (SLOTS.some((slot) => PARTS[loadout.parts[slot]].feisty)) {
    stats.shield *= 0.5;
    stats.hull *= 0.5;
  }
  if (loadout.gear.includes('turret')) {
    stats.maxSpeed *= 0.88;
    stats.thrusterSpeed *= 0.92;
  }
  return stats;
};
