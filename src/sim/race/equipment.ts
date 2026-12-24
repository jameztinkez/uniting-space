import { approach, clamp } from '../math';
import { facing, isFoe } from './chase';
import type { Entrant, Race } from './race';
import { RACER, speedOf } from './racer';
import type { Track } from './track';

export const EQUIPMENT = ['shield', 'mine', 'rockets', 'missile', 'nuke', 'cloak', 'emp'] as const;
export type Equipment = (typeof EQUIPMENT)[number];

/** What each kind is called, and what it does, for the pilot. */
export const ABOUT: Record<Equipment, { name: string; does: string }> = {
  shield: { name: 'Shield', does: 'Stops the next thing that hits you. Lasts 8 seconds' },
  mine: { name: 'Mine', does: 'Drops behind you, and waits' },
  rockets: { name: 'Rockets', does: 'Two at once, straight up the track' },
  missile: { name: 'Homing missile', does: 'Chases whoever is in front' },
  nuke: { name: 'Nuke', does: 'Drops behind you, and goes off after 3 seconds. Don’t be there' },
  cloak: { name: 'Cloak', does: 'Nobody can see you or aim at you for 6 seconds' },
  emp: { name: 'EMP', does: 'Cuts everybody else’s engines nearby for 1 second' },
};

/** How many of one kind a slot holds, and so does the stockpile. */
export const mostOf = (kind: Equipment): number => (kind === 'nuke' ? 1 : 3);
export const SLOT_COUNT = 4;

export interface Slot {
  kind: Equipment;
  count: number;
}

export type Slots = (Slot | null)[];

export const emptySlots = (): Slots => Array.from({ length: SLOT_COUNT }, () => null);

/** Puts one away, and says in which slot. Null if there is no room for that kind. */
export const stow = (slots: Slots, kind: Equipment): number | null => {
  const same = slots.findIndex((s) => s?.kind === kind);
  if (same >= 0) {
    if (slots[same]!.count >= mostOf(kind)) return null;
    slots[same]!.count += 1;
    return same;
  }
  const free = slots.indexOf(null);
  if (free < 0) return null;
  slots[free] = { kind, count: 1 };
  return free;
};

/** What a pilot has kept from races, for the chases. */
export type Stockpile = Partial<Record<Equipment, number>>;

/** Adds what somebody finished a race with, up to the limit. Returns how many of each were kept. */
export const keepWhatIsLeft = (stock: Stockpile, slots: Slots): Stockpile => {
  const kept: Stockpile = {};
  for (const slot of slots) {
    if (!slot) continue;
    const had = stock[slot.kind] ?? 0;
    const has = Math.min(mostOf(slot.kind), had + slot.count);
    if (has > had) kept[slot.kind] = has - had;
    stock[slot.kind] = has;
  }
  return kept;
};

/** Something to collect on the track. */
export interface Crate {
  at: number;
  x: number;
  kind: Equipment;
  /** Seconds until it is there again. */
  gone: number;
}

/** Something let loose on the track. `at` is measured like a racer's own distance. */
export interface Shot {
  id: number;
  kind: 'mine' | 'rocket' | 'missile' | 'nuke';
  owner: Entrant;
  at: number;
  x: number;
  height: number;
  speed: number;
  /** Which way it goes, seen from whoever let it loose: 1 forwards, -1 back at whoever is behind them. */
  way: 1 | -1;
  /** Who a missile is after. */
  target: Entrant | null;
  /** Seconds until it goes off, or gives up. */
  left: number;
  /** Seconds since it was let loose. */
  age: number;
}

export type EquipmentEvent =
  | { type: 'collected'; entrant: Entrant; kind: Equipment; slot: number }
  | { type: 'full'; entrant: Entrant; kind: Equipment }
  | { type: 'used'; entrant: Entrant; kind: Equipment }
  | { type: 'nothing'; entrant: Entrant }
  | { type: 'hit'; entrant: Entrant; by: Entrant; with: Equipment }
  | { type: 'blocked'; entrant: Entrant; by: Entrant }
  | { type: 'blast'; at: number; x: number; height: number; big: boolean };

export const EFFECTS = {
  shield: 8, cloak: 6,
  /** Seconds that the engines stay off, and how far along the track it reaches. */
  emp: { off: 1, reach: 190 },
  nuke: { fuse: 3, reach: 125 },
  mine: { arms: 0.5, reach: 5.5, lasts: 45 },
  rocket: { faster: 170, lasts: 2.4 },
  missile: { faster: 115, slowest: 330, lasts: 6, sees: 650 },
  /** Seconds of spinning, for each thing that can hit you. */
  spin: { mine: 1, rocket: 0.75, missile: 1.05, nuke: 1.5 },
  /** Seconds after a spin when nothing else can hit you. */
  mercy: 1.8,
} as const;

/** Seconds before a crate that somebody took is back. */
const BACK = 5;
/** How often each kind turns up, next to the others. */
const CHANCES: [Equipment, number][] = [['rockets', 5], ['shield', 5], ['mine', 4], ['missile', 4], ['emp', 2.5], ['cloak', 2.5], ['nuke', 1.2]];

const pick = (rng: () => number): Equipment => {
  let left = rng() * CHANCES.reduce((sum, [, n]) => sum + n, 0);
  for (const [kind, n] of CHANCES) if ((left -= n) <= 0) return kind;
  return 'shield';
};

/** Rows of crates across the track. `rows` are shares of a lap. */
export const createCrates = (track: Track, rows: readonly number[], rng: () => number): Crate[] =>
  rows.flatMap((share) => {
    const { half } = track.at(share * track.length);
    return [-0.62, -0.21, 0.21, 0.62].map((side) => ({ at: share * track.length, x: side * half, kind: pick(rng), gone: 0 }));
  });

/** Metres from one place to another, whichever way is shorter. Above zero if the second is in front. */
export const gapBetween = (track: Track, from: number, to: number): number => {
  const gap = (((to - from) % track.length) + track.length) % track.length;
  return gap > track.length / 2 ? gap - track.length : gap;
};

const inRace = (e: Entrant): boolean => e.racer.lost <= 0 && !e.out;
const seen = (e: Entrant): boolean => inRace(e) && e.cloak <= 0;

/** Spins somebody round, unless something stops it. */
const strike = (victim: Entrant, by: Entrant, kind: keyof typeof EFFECTS.spin, events: EquipmentEvent[]): void => {
  if (!inRace(victim) || victim.mercy > 0) return;
  if (victim.shield > 0) {
    victim.shield = 0;
    victim.mercy = 0.6;
    events.push({ type: 'blocked', entrant: victim, by });
    return;
  }
  victim.racer.spun = EFFECTS.spin[kind];
  victim.mercy = victim.racer.spun + EFFECTS.mercy;
  events.push({ type: 'hit', entrant: victim, by, with: kind === 'rocket' ? 'rockets' : kind });
};

/** Whoever is next in front, near enough to see, and not hidden. Or behind, if that is where the trouble is. */
export const inFront = (race: Race, entrant: Entrant, reach: number): Entrant | null => {
  const way = facing(race, entrant);
  let best: Entrant | null = null;
  let least = reach;
  for (const other of race.entrants) {
    if (!isFoe(race, entrant, other) || !seen(other) || other.time !== null) continue;
    const gap = (other.racer.travelled - entrant.racer.travelled) * way;
    if (gap > 4 && gap < least) [best, least] = [other, gap];
  }
  return best;
};

/** Uses what is in a slot. */
export const useSlot = (race: Race, entrant: Entrant, slot: number, events: EquipmentEvent[]): void => {
  const held = entrant.slots[slot];
  const { racer } = entrant;
  if (!held || !inRace(entrant) || racer.spun > 0) return;
  const { kind } = held;
  const way = facing(race, entrant);
  const target = kind === 'missile' ? inFront(race, entrant, EFFECTS.missile.sees) : null;
  // It would only be wasted.
  if (kind === 'missile' && !target) return void events.push({ type: 'nothing', entrant });
  if ((kind === 'shield' && entrant.shield > 0) || (kind === 'cloak' && entrant.cloak > 0)) return void events.push({ type: 'nothing', entrant });
  held.count -= 1;
  if (held.count === 0) entrant.slots[slot] = null;
  const loose = (shot: Partial<Shot> & Pick<Shot, 'kind' | 'left'>): void => {
    race.shots.push({ id: race.nextShot++, owner: entrant, at: racer.travelled, x: racer.x, height: Math.max(RACER.hover, racer.height), speed: 0, way: 1, target: null, age: 0, ...shot });
  };
  // Firing gives you away.
  if (kind !== 'shield' && kind !== 'cloak') entrant.cloak = 0;
  if (kind === 'shield') entrant.shield = EFFECTS.shield;
  else if (kind === 'cloak') entrant.cloak = EFFECTS.cloak;
  else if (kind === 'mine') loose({ kind: 'mine', at: racer.travelled - 9, left: EFFECTS.mine.lasts });
  else if (kind === 'nuke') loose({ kind: 'nuke', at: racer.travelled - 9, left: EFFECTS.nuke.fuse });
  else if (kind === 'rockets') for (const side of [-1, 1]) loose({ kind: 'rocket', way, at: racer.travelled + 7 * way, x: racer.x + side * 2.2, speed: way > 0 ? Math.max(200, racer.along) + EFFECTS.rocket.faster : racer.along - EFFECTS.rocket.faster, left: EFFECTS.rocket.lasts });
  else if (kind === 'missile') loose({ kind: 'missile', way, at: racer.travelled + 7 * way, speed: way > 0 ? Math.max(EFFECTS.missile.slowest, racer.along + EFFECTS.missile.faster) : racer.along - EFFECTS.missile.faster, target, left: EFFECTS.missile.lasts });
  else if (kind === 'emp') {
    for (const other of race.entrants) {
      if (!isFoe(race, entrant, other) || !inRace(other) || Math.abs(gapBetween(race.track, racer.travelled, other.racer.travelled)) > EFFECTS.emp.reach) continue;
      if (other.shield > 0) {
        other.shield = 0;
        events.push({ type: 'blocked', entrant: other, by: entrant });
      } else {
        other.racer.dead = EFFECTS.emp.off;
        events.push({ type: 'hit', entrant: other, by: entrant, with: 'emp' });
      }
    }
  }
  events.push({ type: 'used', entrant, kind });
};

const explode = (race: Race, shot: Shot, events: EquipmentEvent[]): void => {
  shot.left = 0;
  events.push({ type: 'blast', at: shot.at, x: shot.x, height: shot.height, big: shot.kind === 'nuke' });
  if (shot.kind !== 'nuke') return;
  // Whoever dropped it had their three seconds.
  for (const e of race.entrants) if (Math.abs(gapBetween(race.track, shot.at, e.racer.travelled)) < EFFECTS.nuke.reach) strike(e, shot.owner, 'nuke', events);
};

const moveShots = (race: Race, dt: number, events: EquipmentEvent[]): void => {
  const { track } = race;
  for (const shot of race.shots) {
    shot.left -= dt;
    shot.age += dt;
    if (shot.left <= 0) {
      if (shot.kind === 'nuke') explode(race, shot, events);
      continue;
    }
    const step = shot.speed * dt;
    shot.at += step;
    if (shot.kind === 'nuke') continue;
    // What is dropped in the air comes down.
    const over = shot.kind === 'missile' && shot.target ? shot.target.racer.height : RACER.hover;
    shot.height = approach(shot.height, over, 0.25, dt);
    if (shot.kind === 'missile') {
      // Once it has gone past, it does not come back.
      if (shot.target && (!seen(shot.target) || gapBetween(track, shot.at, shot.target.racer.travelled) * shot.way < -8)) shot.target = null;
      if (shot.target) {
        // It cannot turn on the spot, so that a hard swerve at the last moment may shake it off.
        const wanted = clamp((shot.target.racer.x - shot.x) * 6, -36, 36);
        shot.x += wanted * dt;
      }
    }
    const { half } = track.at(shot.at);
    if (Math.abs(shot.x) > half - 0.5 && shot.kind !== 'mine') {
      if (shot.height < RACER.reach) {
        explode(race, shot, events);
        continue;
      }
    }
    const reach = shot.kind === 'mine' ? EFFECTS.mine.reach : 4.4;
    for (const e of race.entrants) {
      if ((e === shot.owner && (shot.kind !== 'mine' || shot.age < 2)) || (shot.kind === 'mine' && shot.age < EFFECTS.mine.arms) || !inRace(e) || (e !== shot.owner && !isFoe(race, e, shot.owner))) continue;
      const gap = gapBetween(track, shot.at, e.racer.travelled);
      const closing = Math.abs(shot.speed - e.racer.along) * dt;
      if (Math.abs(gap) > reach + closing || Math.abs(e.racer.x - shot.x) > reach || Math.abs(e.racer.height - shot.height) > 5) continue;
      explode(race, shot, events);
      strike(e, shot.owner, shot.kind, events);
      break;
    }
  }
  race.shots = race.shots.filter((s) => s.left > 0);
};

const collect = (race: Race, entrant: Entrant, events: EquipmentEvent[]): void => {
  const { racer } = entrant;
  if (!inRace(entrant) || racer.height > 8 || entrant.time !== null) return;
  for (const crate of race.crates) {
    if (crate.gone > 0 || Math.abs(racer.x - crate.x) > 5.2) continue;
    if (Math.abs(gapBetween(race.track, crate.at, racer.travelled)) > 6) continue;
    const slot = stow(entrant.slots, crate.kind);
    if (slot === null) {
      // Said once, not for every step on the way past.
      if (entrant.isPlayer && race.clock - entrant.refusedAt > 1) events.push({ type: 'full', entrant, kind: crate.kind });
      entrant.refusedAt = race.clock;
      continue;
    }
    crate.gone = BACK;
    events.push({ type: 'collected', entrant, kind: crate.kind, slot });
  }
};

/** Which slot a rival uses now, if any. They look about twice a second. */
export const chooseSlot = (race: Race, entrant: Entrant): number | null => {
  const { slots, racer } = entrant;
  if (entrant.thinkIn > 0 || racer.spun > 0 || racer.flying) return null;
  entrant.thinkIn = 0.45;
  const has = (kind: Equipment): number => slots.findIndex((s) => s?.kind === kind);
  const chased = race.shots.some((s) => s.target === entrant && gapBetween(race.track, s.at, racer.travelled) < 260);
  // The careful ones notice more.
  if (chased && race.rng() < 0.35 + entrant.skill * 0.4) {
    for (const kind of ['shield', 'cloak'] as const) if (has(kind) >= 0) return has(kind);
  }
  if (entrant.holdFire > 0) return null;
  // Nobody gangs up on the pilot: once they have been hit, they are left alone for a while.
  const fair = (e: Entrant): boolean => !e.isPlayer || race.clock - e.struckAt > (race.chase ? 7 : 9);
  const way = facing(race, entrant);
  const others = race.entrants.filter((e) => isFoe(race, entrant, e) && seen(e) && fair(e)).map((e) => ({ e, gap: gapBetween(race.track, racer.travelled, e.racer.travelled) }));
  const near = (from: number, to: number, wide = 99): boolean => others.some(({ e, gap }) => gap > from && gap < to && Math.abs(e.racer.x - racer.x) < wide);
  const wants: [Equipment, boolean][] = [
    ['nuke', near(-150, -60) && !near(-60, 20)],
    ['rockets', way > 0 ? near(25, 170, 4) : near(-170, -25, 4)],
    ['missile', (() => { const next = inFront(race, entrant, 480); return !!next && fair(next) && (next.racer.travelled - racer.travelled) * way > 45; })()],
    ['emp', others.filter(({ gap }) => Math.abs(gap) < 150).length >= (race.chase ? 1 : 2)],
    ['mine', near(-110, -14, 7)],
    ['shield', slots.filter(Boolean).length === SLOT_COUNT && entrant.shield <= 0],
    ['cloak', slots.filter(Boolean).length === SLOT_COUNT && entrant.cloak <= 0],
  ];
  for (const [kind, now] of wants) {
    if (!now || has(kind) < 0 || race.rng() > 0.55) continue;
    entrant.holdFire = 3.5 + race.rng() * 5;
    return has(kind);
  }
  return null;
};

/** Where a rival steers to pick something up or keep clear of a mine, as metres to the right of the middle. */
export const tempted = (race: Race, entrant: Entrant, target: number): number => {
  const { racer, slots } = entrant;
  const room = (kind: Equipment): boolean => {
    const same = slots.find((s) => s?.kind === kind);
    return same ? same.count < mostOf(kind) : slots.includes(null);
  };
  let aim = target;
  let least = 14;
  for (const crate of race.crates) {
    const gap = gapBetween(race.track, racer.travelled, crate.at);
    if (crate.gone > 0 || gap < 12 || gap > speedOf(racer) * 0.9 || !room(crate.kind)) continue;
    const off = Math.abs(crate.x - target);
    if (off < least) [aim, least] = [crate.x, off];
  }
  for (const { kind, at, x } of race.shots) {
    if (kind !== 'mine' && kind !== 'nuke') continue;
    const gap = gapBetween(race.track, racer.travelled, at);
    // Not everybody looks where they are going.
    if (gap < 8 || gap > 60 + entrant.skill * 90 || Math.abs(x - aim) > 8) continue;
    aim = x + (aim >= x ? 9 : -9);
  }
  return aim;
};

/** One step of everything that has been collected, dropped and fired. `use` is the slot the pilot pressed. */
export const stepEquipment = (race: Race, use: number | null, dt: number): EquipmentEvent[] => {
  const events: EquipmentEvent[] = [];
  for (const crate of race.crates) {
    if (crate.gone <= 0) continue;
    crate.gone -= dt;
    if (crate.gone <= 0) crate.kind = pick(race.rng);
  }
  for (const e of race.entrants) {
    e.shield = Math.max(0, e.shield - dt);
    e.cloak = Math.max(0, e.cloak - dt);
    e.mercy = Math.max(0, e.mercy - dt);
    e.thinkIn -= dt;
    e.holdFire -= dt;
    collect(race, e, events);
    if (e.time !== null || e.out) continue;
    const slot = e.isPlayer ? use : chooseSlot(race, e);
    if (slot !== null) useSlot(race, e, slot, events);
  }
  moveShots(race, dt, events);
  for (const event of events) if (event.type === 'hit') event.entrant.struckAt = race.clock;
  return events;
};

/** Seconds until a missile that is after somebody gets to them, or null if there is none. */
export const missileIn = (race: Race, entrant: Entrant): number | null => {
  const times = race.shots.filter((s) => s.target === entrant).map((s) => (gapBetween(race.track, s.at, entrant.racer.travelled) * s.way) / Math.max(20, (s.speed - entrant.racer.along) * s.way));
  return times.length > 0 ? Math.max(0, Math.min(...times)) : null;
};
