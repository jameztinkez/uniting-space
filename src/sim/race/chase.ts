import { approach, clamp } from '../math';
import { type Equipment, type EquipmentEvent, SLOT_COUNT, type Slots, type Stockpile, emptySlots, mostOf } from './equipment';
import type { Entrant, Race } from './race';
import { RACER, speedOf } from './racer';

/** What makes a race a chase. In a getaway everybody is after the pilot. In a pursuit the pilot is after somebody. */
export interface ChaseDef {
  kind: 'getaway' | 'pursuit';
  /** Who is in the back seat, or who has to be caught. */
  who: string;
  /** Metres between the two sides at the start. */
  gap: number;
  /** What the bar that fills up is called. */
  hold: string;
  /** What `who` says along the way, and how much of the way has gone by then, from 0 to 1. */
  says: [number, string][];
  /** How it ended, in a few words. */
  won: string;
  lost: string;
}

export interface Chase {
  /** The one who is chased. */
  quarry: Entrant;
  /** How well they are held, from 0 to 1. At 1 they are caught. */
  grip: number;
  /** Who has a beam on them now. */
  holding: Entrant[];
  over: 'won' | 'lost' | null;
  /** How fast the pilot has been going lately, as a share of full speed. The others go by it a little. */
  tempo: number;
  /** What the pilot brought from their stockpile. */
  brought: Slots;
}

export type ChaseEvent = { type: 'out'; entrant: Entrant } | { type: 'gripped'; entrant: Entrant };

/** Metres behind somebody that a beam reaches, and in front, for whoever is right beside them. */
const BEAM = { behind: 62, ahead: 14 } as const;
/** How fast the grip closes, and lets go again, in shares of all of it each second. More hands close it faster. */
const GRIP = { getaway: { close: 0.075, more: 0.015, open: 0.09, hit: 0.06 }, pursuit: { close: 0.13, more: 0, open: 0.018, hit: 0.15 } } as const;
/** Hits that a henchman takes before they give up. A nuke counts for all of them. */
export const TOUGH = 2;

export const isFoe = (race: Race, a: Entrant, b: Entrant): boolean => a !== b && (!race.chase || a.isPlayer !== b.isPlayer);

/** Which way somebody's trouble is: 1 in front, -1 behind. Rockets go that way. */
export const facing = (race: Race, entrant: Entrant): 1 | -1 => {
  if (!race.chase) return 1;
  let least = Infinity;
  let way: 1 | -1 = race.chase.quarry === entrant ? -1 : 1;
  for (const other of race.entrants) {
    const gap = other.racer.travelled - entrant.racer.travelled;
    if (other.out || other.racer.lost > 0 || !isFoe(race, entrant, other) || Math.abs(gap) >= least) continue;
    [least, way] = [Math.abs(gap), gap < 0 ? -1 : 1];
  }
  return way;
};

/** How fast the others go, next to a racer flown well. It keeps a chase a chase, whoever flies it. */
export const paceOf = (race: Race, entrant: Entrant): number => {
  const { quarry, tempo } = race.chase!;
  const lead = entrant.racer.travelled - race.player.racer.travelled;
  const base = entrant.skill * (0.2 + 0.8 * tempo);
  if (race.player === quarry) {
    // The hunters stay behind. They take turns to come closer, and push hard when they are left behind.
    // Whoever brakes to let them past only gets boxed in.
    if (lead > -18) return Math.max(0.1, (speedOf(race.player.racer) / RACER.top) * (lead > 6 ? 0.7 : 0.93));
    const turn = Math.sin(race.clock * 0.42 + race.entrants.indexOf(entrant) * 1.9);
    // They need a moment to get going.
    const warm = 0.93 + 0.07 * clamp(race.clock / 16, 0, 1);
    return base * warm * (0.905 + Math.max(0, turn) * 0.1 + clamp((-lead - 100) / 380, 0, 1) * 0.17);
  }
  // The one who runs looks back, and waits a little.
  if (entrant === quarry) return base * (0.955 + clamp((80 - lead) / 80, 0, 1) * 0.02 - clamp((lead - 90) / 300, 0, 1) * 0.2);
  // Lookouts stay between the two.
  return base * (lead < 10 ? 1.07 : lead > 110 ? 0.86 : 0.96);
};

/** One step of the beam, and of who has won. Everything that hit somebody in this step is in `events`. */
export const stepChase = (race: Race, events: readonly { type: string }[], dt: number): ChaseEvent[] => {
  const chase = race.chase!;
  const made: ChaseEvent[] = [];
  if (chase.over) return made;
  const { quarry, holding } = chase;
  if (race.clock > 3) chase.tempo = approach(chase.tempo, clamp(speedOf(race.player.racer) / RACER.top, 0.6, 1.15), 6, dt);
  const rate = GRIP[race.def.chase!.kind];
  const safe = quarry.racer.lost > 0 || quarry.shield > 0 || quarry.cloak > 0;
  const able = (e: Entrant): boolean => !e.out && e.racer.lost <= 0 && e.racer.spun <= 0 && e.racer.dead <= 0;
  chase.holding = race.entrants.filter((e) => {
    if (safe || !isFoe(race, e, quarry) || !able(e)) return false;
    const gap = quarry.racer.travelled - e.racer.travelled;
    return gap > -BEAM.ahead && gap < BEAM.behind;
  });
  const n = chase.holding.length;
  if (n > 0 && holding.length === 0) made.push({ type: 'gripped', entrant: chase.holding[0]! });
  chase.grip = clamp(chase.grip + (n > 0 ? rate.close + (n - 1) * rate.more : -rate.open) * dt, 0, 1);
  for (const event of events) {
    if (event.type !== 'hit') continue;
    const { entrant, by, with: kind } = event as Extract<EquipmentEvent, { type: 'hit' }>;
    if (!isFoe(race, entrant, by)) continue;
    if (entrant === quarry) chase.grip = Math.min(1, chase.grip + rate.hit * (kind === 'nuke' ? 2 : 1));
    else if (!entrant.isPlayer && kind !== 'emp') {
      entrant.hits += kind === 'nuke' ? TOUGH : 1;
      if (entrant.hits < TOUGH) continue;
      entrant.out = true;
      made.push({ type: 'out', entrant });
    }
  }
  const caught = chase.grip >= 1;
  if (!caught && quarry.time === null) return made;
  chase.over = caught === (quarry !== race.player) ? 'won' : 'lost';
  chase.holding = [];
  race.player.time ??= race.clock;
  // Everybody switches off, and drifts to a stop.
  if (caught) for (const { racer } of race.entrants) racer.dead = 60;
  return made;
};

/** The order to pack things in for somebody who has not said what they want. */
const USEFUL: readonly Equipment[] = ['shield', 'missile', 'emp', 'rockets', 'mine', 'cloak', 'nuke'];

/** The kinds that would be taken along: what the pilot picked, or else the most useful of what there is. */
export const packedFrom = (stock: Stockpile, picked: readonly Equipment[] | null): Equipment[] => (picked ?? USEFUL).filter((kind) => (stock[kind] ?? 0) > 0).slice(0, SLOT_COUNT);

/** What goes in the slots. It stays in the stockpile too, until `unpack`. */
export const pack = (stock: Stockpile, picked: readonly Equipment[] | null): Slots => {
  const slots = emptySlots();
  packedFrom(stock, picked).forEach((kind, i) => (slots[i] = { kind, count: Math.min(mostOf(kind), stock[kind]!) }));
  return slots;
};

/** Puts back what is left after a chase, along with anything picked up on the way. The stockpile still has what was brought. */
export const unpack = (stock: Stockpile, brought: Slots, left: Slots): void => {
  for (const slot of brought) if (slot) stock[slot.kind] = Math.max(0, (stock[slot.kind] ?? 0) - slot.count);
  for (const slot of left) if (slot) stock[slot.kind] = Math.min(mostOf(slot.kind), (stock[slot.kind] ?? 0) + slot.count);
};
