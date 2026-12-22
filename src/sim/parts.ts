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
    slot: 'wings', name: 'Swept', price: 2400, power: 0, note: 'Faster, but slides wider in turns.',
    apply: (s) => { s.maxSpeed *= 1.15; s.thrusterSpeed *= 1.12; s.driftResponse *= 1.25; },
  },
  'wings-broad': {
    slot: 'wings', name: 'Broad', price: 2100, power: 0, note: 'Turns and strafes sharply, at a lower top speed.',
    apply: (s) => { turn(s, 1.25); s.strafeSpeed *= 1.3; s.driftResponse *= 0.75; s.maxSpeed *= 0.93; },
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
});
export type PartId = keyof typeof PARTS;
export const PART_IDS = Object.keys(PARTS) as [PartId, ...PartId[]];
export const partsFor = (slot: Slot): PartId[] => PART_IDS.filter((id) => PARTS[id].slot === slot);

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

/** Things on the ship whose colour the pilot picks. For thrusters it is the flame. */
export const PAINTED = ['hull', ...SLOTS, 'turret'] as const;
export type Painted = (typeof PAINTED)[number];

export interface Loadout {
  parts: Record<Slot, PartId>;
  gear: GearId[];
  colours: Record<Painted, string>;
}

export const starterLoadout = (): Loadout => ({
  parts: Object.fromEntries(SLOTS.map((slot) => [slot, partsFor(slot)[0]!])) as Record<Slot, PartId>,
  gear: [],
  colours: { hull: '#b9b3a6', wings: '#b9b3a6', hold: '#d9812e', engine: '#4a4d55', thrusters: '#ffa658', shield: '#4a4d55', lasers: '#d9812e', turret: '#4a4d55' },
});

export const powerSupply = ({ parts }: Loadout): number => PARTS[parts.engine].power;
export const powerUse = ({ parts, gear }: Loadout): number =>
  SLOTS.filter((slot) => slot !== 'engine').reduce((sum, slot) => sum + PARTS[parts[slot]].power, 0) +
  gear.reduce((sum, id) => sum + GEAR[id].power, 0);

/** The ship these parts add up to. */
export const statsFor = (loadout: Loadout): ShipStats => {
  const stats = structuredClone(STARTER_SHIP);
  for (const slot of SLOTS) PARTS[loadout.parts[slot]].apply(stats);
  if (loadout.gear.includes('turret')) {
    stats.maxSpeed *= 0.88;
    stats.thrusterSpeed *= 0.92;
  }
  return stats;
};
