import { changeStanding, factionsIn } from '../factions';
import { add, clamp, dot, scale, sub } from '../math';
import { createRng } from '../rng';
import type { World, WorldEvent } from '../world';
import { type Crate, type EquipmentEvent, type Shot, type Slots, type Stockpile, createCrates, emptySlots, keepWhatIsLeft, stepEquipment, tempted } from './equipment';
import { type Chase, type ChaseEvent, paceOf, stepChase, unpack } from './chase';
import type { RaceDef } from './events';
import type { SkinId } from './skins';
import { Obstacles, createLand } from './land';
import { HANDS_OFF, RACER, type Racer, type RacerEvent, type Steering, createRacer, isFalling, loseRacer, speedOf, stepRacer } from './racer';
import { type Track, buildTrack } from './track';

/** Seconds from the lights coming on to the start, and how many there are. */
export const COUNTDOWN = 3;
/** Seconds of looking round the track first. */
export const LOOK_ROUND = 3.2;

export interface Entrant {
  name: string;
  colour: string;
  trim: string;
  isPlayer: boolean;
  racer: Racer;
  /** What the computer flies by. Unused for the player until they have finished. */
  skill: number;
  wild: number;
  /** Where on the track it would like to be, as a share of the width away from the best way round. */
  wander: number;
  wanderIn: number;
  /** Seconds each lap took. */
  laps: number[];
  /** Seconds the whole race took, once it is over. */
  time: number | null;
  slots: Slots;
  /** Seconds left of a shield, of a cloak, and of being left alone after a hit. */
  shield: number;
  cloak: number;
  mercy: number;
  /** When they were last hit, and last had no room for something, on the race clock. */
  struckAt: number;
  refusedAt: number;
  /** Seconds until a rival looks at what to use again, and until they may attack again. */
  thinkIn: number;
  holdFire: number;
  /** In a chase: how often they have been hit, and whether they have given up. */
  hits: number;
  out: boolean;
}

export type RaceEvent =
  | EquipmentEvent
  | ChaseEvent
  | (RacerEvent & { entrant: Entrant })
  | { type: 'light'; left: number }
  | { type: 'go' }
  | { type: 'lap'; entrant: Entrant; lap: number; time: number; best: boolean }
  | { type: 'bump'; entrant: Entrant }
  | { type: 'finished'; entrant: Entrant; place: number };

export interface Race {
  def: RaceDef;
  track: Track;
  /** What there is to fly into. Null on a track that holds on, where nobody flies. */
  obstacles: Obstacles | null;
  entrants: Entrant[];
  player: Entrant;
  /** Things to collect, and things let loose. */
  crates: Crate[];
  shots: Shot[];
  nextShot: number;
  /** Null in an ordinary race. */
  chase: Chase | null;
  /** Seconds since the start. Below zero while everybody waits for it. */
  clock: number;
  rng: () => number;
}

/** Which of all the possible hills to have. */
const LAND = 1066;
/** Metres between one row on the grid and the next. */
const ROW = 15;
/** How far behind or ahead of the player the others start to ease off or push, and by how much. It keeps races close. */
const LEASH = { from: 60, to: 420, most: 0.06 };

/** `brought` is what the pilot takes along to a chase. */
export const createRace = (def: RaceDef, seed = 1, track = buildTrack(def.track), brought: Slots = emptySlots()): Race => {
  const rng = createRng(seed);
  const entrant = (name: string, colour: string, trim: string, skill: number, wild: number, row: number, isPlayer = false): Entrant => ({
    name, colour, trim, isPlayer, skill, wild, wander: 0, wanderIn: 0, laps: [], time: null,
    slots: emptySlots(), shield: 0, cloak: 0, mercy: 0, struckAt: -99, refusedAt: -99, thinkIn: def.crates ? rng() : 0, holdFire: def.crates ? 6 + rng() * 4 : 0, hits: 0, out: false,
    racer: createRacer(-14 - row * ROW, (row % 2 === 0 ? -1 : 1) * 9),
  });
  // Nobody gives a good place on the grid to a borrowed racer.
  const player = entrant('You', def.racer.colour, def.racer.trim, 0.97, 0.1, def.rivals.length, true);
  const crates = def.crates ? createCrates(track, def.crates, rng) : [];
  const entrants = [...def.rivals.map((r, i) => entrant(r.name, r.colour, r.trim, r.skill, r.wild, i)), player];
  let chase: Chase | null = null;
  if (def.chase) {
    const { kind, gap } = def.chase;
    chase = { quarry: kind === 'getaway' ? player : entrants[0]!, grip: 0, holding: [], over: null, tempo: 1, brought: brought.map((s) => s && { ...s }) };
    player.slots = brought.map((s) => s && { ...s });
    Object.assign(player.racer, { travelled: -14, x: 0 });
    // The hunters start in rows of two. So do the lookouts, in front of the pilot.
    entrants.forEach(({ racer }, i) => {
      if (racer === player.racer) return;
      racer.travelled = kind === 'getaway' ? -14 - gap - Math.floor(i / 2) * ROW * 1.6 : i === 0 ? gap : 30 + i * ROW * 1.6;
      racer.x = kind === 'pursuit' && i === 0 ? 0 : (i % 2 === 0 ? -1 : 1) * 9;
    });
  }
  return { def, track, chase, crates, shots: [], nextShot: 1, obstacles: def.track.holds ? null : new Obstacles(track, createLand(track, LAND)), player, entrants, clock: -(COUNTDOWN + LOOK_ROUND), rng };
};

/** Everybody in the order they are in, or finished in. */
export const standings = (race: Race): Entrant[] =>
  [...race.entrants].sort((a, b) => (a.time !== null || b.time !== null ? (a.time ?? Infinity) - (b.time ?? Infinity) : b.racer.travelled - a.racer.travelled));

export const placeOf = (race: Race, entrant: Entrant): number => standings(race).indexOf(entrant) + 1;

/** The lap somebody is on, from 1. */
export const lapOf = (race: Race, { racer }: Entrant): number => clamp(Math.floor(racer.travelled / race.track.length) + 1, 1, race.def.laps);

/** How the computer flies through the air: points at where it wants to come down, and boosts once it does. */
const glide = ({ track }: Race, { racer, wander, wild }: Entrant, speed: number): Steering => {
  const spot = track.at(racer.travelled);
  const there = track.at(racer.travelled + clamp(racer.height * 6, 70, speed * 0.9));
  const target = add(there.position, scale(there.right, there.line + wander * there.half * (1 + wild)));
  const way = sub(target, add(spot.position, scale(spot.right, racer.x)));
  const aim = Math.atan2(dot(way, spot.right), dot(way, spot.forward)) - racer.nose;
  const drift = Math.abs(racer.slide) > 0.09;
  return { turn: clamp(aim * 5, -1, 1), brake: false, boost: racer.tank > 0 && Math.abs(aim) < 0.12 && (drift || (racer.boosting && Math.abs(racer.slide) > 0.02)) };
};

/** How the computer flies: towards the best way round a little way ahead, braking only for bends too sharp to take. */
export const drive = (race: Race, entrant: Entrant): Steering => {
  const { track, entrants, def } = race;
  const { racer } = entrant;
  const speed = Math.max(40, speedOf(racer));
  if (racer.flying) return glide(race, entrant, speed);
  const ahead = 26 + speed * 0.36;
  const there = track.at(racer.travelled + ahead);
  let target = there.line + entrant.wander * there.half;
  // Goes round whoever is in the way, on the side with more room.
  for (const { racer: other, out } of entrants) {
    const gap = other.travelled - racer.travelled;
    if (other === racer || out || other.lost > 0 || gap < 2 || gap > 55 || speedOf(other) > speed + 4 || Math.abs(other.x - target) > 9) continue;
    target = other.x + (other.x > (there.half * Math.sign(racer.x - other.x)) * 0.3 ? -10 : 10);
  }
  target = clamp(def.crates ? tempted(race, entrant, target) : target, -there.half + 5, there.half - 5);
  const now = track.at(racer.travelled + speed * 0.09);
  const wanted = Math.atan2(target - racer.x, ahead);
  const most = RACER.turn * (0.6 + 0.4 * clamp(speed / RACER.top, 0, 1));
  const turning = (now.bend * racer.along * (1 - RACER.help) + (wanted - racer.nose) * 4.2) / most;
  // The sharpest bend that is coming up before it could slow down for it.
  let sharpest = 0;
  for (let m = 0; m < speed * 0.7; m += 18) sharpest = Math.max(sharpest, Math.abs(track.at(racer.travelled + m).bend));
  const brake = Math.abs(turning) > 1.12 || sharpest * speed > RACER.turn * 1.32;
  // Out of a slide, once the nose points where it wants to go.
  if (Math.abs(racer.slide) > 0.2 && racer.tank > 0.2 && Math.abs(turning) < 0.9) return { turn: turning, brake: false, boost: true };
  const boost = !brake && Math.abs(turning) < 0.45 && sharpest * RACER.boostTop < RACER.turn * 0.95 && (racer.boosting || racer.tank > 0.45);
  return { turn: turning, brake, boost };
};

const LIGHTS = [3, 2, 1];

export const stepRace = (race: Race, steering: Steering, dt: number): RaceEvent[] => {
  const { track, entrants, player, def } = race;
  const events: RaceEvent[] = [];
  const before = race.clock;
  race.clock += dt;
  for (const left of LIGHTS) if (before < -left && race.clock >= -left) events.push({ type: 'light', left });
  if (race.clock < 0) return events;
  if (before < 0) events.push({ type: 'go' });

  for (const entrant of entrants) {
    const { racer } = entrant;
    if (entrant.out) continue;
    const flies = !entrant.isPlayer || entrant.time !== null;
    entrant.wanderIn -= dt;
    if (entrant.wanderIn <= 0) {
      entrant.wanderIn = 1.2 + race.rng() * 2.5;
      entrant.wander = (race.rng() * 2 - 1) * entrant.wild * 0.6;
    }
    let best = 1;
    if (!entrant.isPlayer) {
      const lead = racer.travelled - player.racer.travelled;
      const strain = clamp((Math.abs(lead) - LEASH.from) / (LEASH.to - LEASH.from), 0, 1) * LEASH.most;
      best = race.chase ? paceOf(race, entrant) : entrant.skill * (player.time === null ? 1 - Math.sign(lead) * strain : 1);
      // They don't all get away from the line at once.
      if (race.clock < (1 - entrant.skill) * 2.5) continue;
    }
    const from = racer.travelled;
    const done = stepRacer(racer, track.at(from), track, flies ? drive(race, entrant) : steering, dt, best);
    const into = racer.flying && race.obstacles ? race.obstacles.hit(racer.travelled, racer.x, racer.height) : null;
    if (into) done.push(loseRacer(racer, into));
    events.push(...done.map((e) => ({ ...e, entrant })));
    if (racer.lost > 0) {
      // The ground is as far as it falls.
      if (!into && isFalling(racer) && race.obstacles?.hit(racer.travelled, racer.x, racer.height) === 'rock') {
        racer.height -= racer.climb * dt;
        Object.assign(racer, { climb: 0, along: racer.along * 0.9, across: racer.across * 0.9 });
      }
      continue;
    }

    const lap = Math.floor(racer.travelled / track.length);
    if (from >= 0 && lap > entrant.laps.length && entrant.time === null) {
      // The line was crossed somewhere inside this step.
      const at = race.clock - (dt * (racer.travelled - lap * track.length)) / Math.max(0.01, racer.travelled - from);
      const time = at - entrant.laps.reduce((sum, l) => sum + l, 0);
      const quickest = entrant.laps.length > 0 && time < Math.min(...entrant.laps);
      entrant.laps.push(time);
      if (lap >= def.laps) entrant.time = at;
      events.push({ type: 'lap', entrant, lap, time, best: quickest });
      if (lap >= def.laps) events.push({ type: 'finished', entrant, place: placeOf(race, entrant) });
    }
  }
  if (def.crates && !race.chase?.over) events.push(...stepEquipment(race, steering.use ?? null, dt));
  if (race.chase) {
    const running = race.chase.over === null;
    events.push(...stepChase(race, events, dt));
    // However it ends, it ends once.
    if (running && race.chase.over && !events.some((e) => e.type === 'finished' && e.entrant === player)) events.push({ type: 'finished', entrant: player, place: race.chase.over === 'won' ? 1 : 2 });
  }
  events.push(...bump(entrants.filter((e) => !e.out)));
  return events;
};

/** Pushes apart racers that touch. Whoever is behind loses a little speed, and whoever is in front gains a little. */
const bump = (entrants: Entrant[]): RaceEvent[] => {
  const events: RaceEvent[] = [];
  for (let i = 0; i < entrants.length; i++) {
    for (let j = i + 1; j < entrants.length; j++) {
      const [a, b] = [entrants[i]!, entrants[j]!];
      const [p, q] = [a.racer, b.racer];
      if (p.lost > 0 || q.lost > 0) continue;
      const [along, aside] = [q.travelled - p.travelled, q.x - p.x];
      const overlap = RACER.half * 2 - Math.abs(aside);
      if (Math.abs(along) > RACER.length || overlap <= 0 || Math.abs(p.height - q.height) > 3) continue;
      const side = aside === 0 ? 1 : Math.sign(aside);
      const closing = (p.across - q.across) * side;
      p.x -= (side * overlap) / 2;
      q.x += (side * overlap) / 2;
      if (closing > 0) {
        const swap = (closing * side) / 2 + side * 2;
        p.across -= swap;
        q.across += swap;
        if (closing > 5) events.push(...[a, b].filter((e) => e.isPlayer).map((entrant) => ({ type: 'bump' as const, entrant })));
      }
      const [back, front] = along > 0 ? [p, q] : [q, p];
      const gain = clamp(back.along - front.along, 0, 40);
      if (Math.abs(along) > RACER.length * 0.55 && gain > 0) {
        back.along -= gain * 0.5;
        front.along += gain * 0.3;
      }
    }
  }
  return events;
};

export interface Result {
  name: string;
  isPlayer: boolean;
  colour: string;
  time: number;
}

/** How it ended, or will: those still flying are given the time they are on course for. */
export const resultsOf = (race: Race): Result[] => {
  const distance = race.def.laps * race.track.length;
  return race.entrants.map(({ name, isPlayer, trim, time, racer }) => ({
    name, isPlayer, colour: trim, time: time ?? race.clock + (distance - racer.travelled) / Math.max(60, (racer.travelled / Math.max(1, race.clock))),
  })).sort((a, b) => a.time - b.time);
};

/** What a pilot has done in one race before. */
export interface RaceRecord {
  place: number;
  time: number;
  lap: number;
}

export interface Winnings {
  place: number;
  credits: number;
  time: number;
  /** Set if this beat the pilot's own best time, or best lap. */
  bestTime: boolean;
  bestLap: boolean;
  firstWin: boolean;
  /** The skin this win gave, if any. */
  skin: SkinId | null;
  /** Equipment that went into the stockpile. */
  kept: Stockpile;
}

/** The share of a prize paid to somebody who has already done as well before. */
const AGAIN = 0.4;

export const prizeFor = (def: RaceDef, place: number, before: RaceRecord | undefined): number => {
  const prize = def.prizes[place - 1] ?? 0;
  return Math.round((before && before.place <= place ? prize * AGAIN : prize) / 10) * 10;
};

/** Pays the pilot for a finished race, and writes it down. */
export const settle = (race: Race, world: World, events: WorldEvent[]): Winnings => {
  const { def, player } = race;
  const { pilot } = world;
  const before = pilot.races[def.id];
  const { chase } = race;
  // A chase is won or lost, which is first or second.
  const place = chase ? (chase.over === 'won' ? 1 : 2) : resultsOf(race).findIndex((r) => r.isPlayer) + 1;
  const time = player.time!;
  const lap = chase ? time : Math.min(...player.laps);
  // The time of a chase that was lost says nothing about one that was won.
  const counts = !chase || !before || before.place === place;
  const credits = prizeFor(def, place, before);
  const firstWin = place === 1 && before?.place !== 1;
  pilot.credits += credits;
  if (counts) pilot.races[def.id] = { place: Math.min(place, before?.place ?? Infinity), time: Math.min(time, before?.time ?? Infinity), lap: Math.min(lap, before?.lap ?? Infinity) };
  else if (firstWin) pilot.races[def.id] = { place, time, lap };
  const hosts = factionsIn(world).find((f) => f.id === def.honour.faction);
  if (firstWin && hosts) changeStanding(world, hosts, def.honour.amount, events);
  if (chase) unpack(pilot.stockpile, chase.brought, player.slots);
  const kept = def.crates && !chase ? keepWhatIsLeft(pilot.stockpile, player.slots) : {};
  return { place, credits, time, kept, skin: firstWin && def.skin ? def.skin : null, bestTime: !!before && counts && (!chase || place === 1) && time < before.time, bestLap: !!before && !chase && lap < before.lap, firstWin };
};

export { HANDS_OFF };
