import { type Vec3, add, cross, distance, length, lookRotation, normalize, scale, sub, vec } from './math';
import { canLand, surfaceOf } from './surface';
import { isDiscovered, knownDoors } from './galaxy';
import { isSealed } from './gates';
import { refitAfterAbsence } from './freighters';
import { mendAfterAbsence } from './rings';
import { returnAfterAbsence } from './raiders';
import { createShip, forwardOf } from './ship';
import { statsFor } from './parts';
import { type Pilot, type Progress, createPilot, restoreFound } from './pilot';
import { type SystemDef, type WormholeDef, arrivalPoint } from './system';
import { addBandits } from './bandits';
import { addDuels, bringRival, giveUp } from './duel';
import { RETREAT_POINTS } from './rivals';
import type { Trip } from './trips';
import { bringVisitors } from './visitors';
import { type Place, type World, createWorld, launchShip } from './world';

/** Every known system, plus the state of the ones visited so far. */
export interface Universe {
  systems: Map<string, SystemDef>;
  worlds: Map<string, World>;
  current: World;
  /** What an earlier visit left behind, if anything. */
  progress: Progress | null;
  /** The system chosen on the galaxy map. Until the pilot gets there, every wormhole leads to it. */
  bound: string | null;
  /** Systems that are on the galaxy map from the start. */
  known: ReadonlySet<string>;
  /** Decides who is passing through. From 0 to 1. */
  roll: () => number;
  /** Where everybody starts. Nobody may fight a duel there. */
  home: string;
  /** Where the autopilot has been told to go, if that is more than one flight away. */
  trip: Trip | null;
}

export interface Exit {
  system: SystemDef;
  wormhole: WormholeDef;
}

/** Ships leave a wormhole at least this fast, so they always clear its mouth. */
const EXIT_SPEED = 140;
/** Seconds that visitors stay in a system after the pilot has left it. */
const MOVED_ON = 90;

export const createUniverse = (defs: SystemDef[], home: string, saved: Progress | null = null, known: string[] = [], roll: () => number = Math.random): Universe => {
  const systems = new Map(defs.map((def) => [def.id, def]));
  // The system they were in may have been withdrawn since.
  const def = systems.get(saved?.system ?? home) ?? systems.get(home);
  if (!def) throw new Error(`There is no system called ${home}`);
  const pilot = saved?.pilot ?? createPilot();
  const current = createWorld(rebuild(def, roll), statsFor(pilot.loadout), pilot, defs);
  if (saved) {
    current.hold = saved.hold;
    current.arms.torpedoes = Math.min(saved.torpedoes, current.stats.torpedo.capacity);
    current.arms.mines = Math.min(saved.mines, current.stats.mineCapacity);
    restoreFound(current, saved);
  }
  const universe: Universe = { systems, worlds: new Map([[def.id, current]]), current, progress: saved, bound: null, known: new Set(known), roll, home, trip: null };
  // Anyone who was in a system before factions kept count has met whoever lives there.
  meet(pilot, [def, ...Object.keys(saved?.found ?? {}).flatMap((id) => systems.get(id) ?? [])]);
  // Whoever leaves the game in the middle of a duel has run from it.
  if (pilot.duelling) {
    pilot.duelling = false;
    pilot.score.retreats += 1;
    pilot.score.points += RETREAT_POINTS;
  }
  // Nobody has to fight strangers in their first minutes.
  addBandits(current, roll, !saved);
  addDuels(current, roll, def.id === home);
  bringVisitors(current, roll, !saved);
  bringRival(current);
  setCourse(universe, saved?.bound ?? null);
  return universe;
};

const meet = (pilot: Pilot, systems: SystemDef[]): void => {
  for (const { id } of systems.flatMap((s) => s.factions)) if (!pilot.met.includes(id)) pilot.met.push(id);
};

/** Chooses the system that wormholes lead to, or none. Only a discovered one will do. */
export const setCourse = (universe: Universe, id: string | null): void => {
  universe.bound = id !== null && id !== systemNow(universe).id && isDiscovered(universe, id) && !isBanished(universe, id) ? id : null;
};

/** Where a wormhole comes out: at the system the pilot chose, or else wherever it normally leads, if anywhere. */
export const exitOf = (universe: Universe, place: Place): Exit | null => {
  if (place.kind !== 'wormhole' || isSealed(place)) return null;
  const usual = allowed(universe, usualExit(universe, place));
  const system = universe.bound && !isBanished(universe, universe.bound) ? universe.systems.get(universe.bound) : undefined;
  if (!system || usual?.system === system) return usual;
  // Come out somewhere already on the charts, so that nothing hidden is given away.
  const wormhole = knownDoors(universe, system).find((w) => !w.gate?.key) ?? system.wormholes.find((w) => !w.hidden) ?? system.wormholes[0];
  return wormhole ? { system, wormhole } : usual;
};

/** True while the pilot may not go back there after losing a duel. */
export const isBanished = (universe: Universe, id: string): boolean => (universe.current.pilot.banished[id] ?? 0) > 0;

const allowed = (universe: Universe, exit: Exit | null): Exit | null => (exit && !isBanished(universe, exit.system.id) ? exit : null);

/** Where somebody thrown out of this system ends up: next door if possible, and back at the start if not. */
export const exileFrom = (universe: Universe): Exit => {
  const { current, systems, home } = universe;
  const near = (p: Place): number => distance(p.position, current.ship.position);
  const doors = current.places.filter((p) => p.kind === 'wormhole' && (!p.hidden || p.charted)).sort((a, b) => near(a) - near(b));
  const ways = doors.flatMap((p) => allowed(universe, usualExit(universe, p)) ?? []);
  // Better not somewhere whose only way out leads straight back.
  const open = ways.find(({ system }) => system.wormholes.some((w) => w.leadsTo && w.leadsTo.system !== current.def.id && !isBanished(universe, w.leadsTo.system)));
  const start = systems.get(home)!;
  return open ?? { system: start, wormhole: start.wormholes.find((w) => !w.hidden && !w.gate) ?? start.wormholes[0]! };
};

const usualExit = (universe: Universe, place: Place): Exit | null => {
  const system = place.leadsTo && !isSealed(place) && universe.systems.get(place.leadsTo.system);
  const wormhole = system && system.wormholes.find((w) => w.id === place.leadsTo!.wormhole);
  return system && wormhole ? { system, wormhole } : null;
};

/** Systems the pilot could jump to next. */
export const neighbours = (universe: Universe): SystemDef[] => universe.current.def.ground ? [systemNow(universe)] : [
  ...new Set(universe.current.places.flatMap((p) => [exitOf(universe, p)?.system ?? [], usualExit(universe, p)?.system ?? []].flat())),
];

/** Where the pilot is likeliest to go next: through the wormhole they have picked, if any, and then through the nearest ones. */
export const likelyNext = (universe: Universe, picked: string | null, most: number): SystemDef[] => {
  const { current } = universe;
  if (current.def.ground) return [systemNow(universe)];
  const far = (p: Place): number => (p.id === picked ? 0 : distance(p.position, current.ship.position));
  const doors = current.places.filter((p) => p.kind === 'wormhole').sort((a, b) => far(a) - far(b));
  return [...new Set(doors.flatMap((p) => exitOf(universe, p)?.system ?? []))].slice(0, most);
};

/** The system the pilot is in, or whose planet they are on. */
export const systemNow = (universe: Universe): SystemDef => {
  const { def } = universe.current;
  return (def.ground && universe.systems.get(def.ground.system)) ?? def;
};

/** The shapes that a station that is always being rebuilt can take. */
const REBUILDS = ['wheel', 'hangar', 'gantry', 'refinery', 'pagoda', 'pyramid', 'lighthouse', 'cathedral', 'casino', 'lodge'] as const;

/** The system as it is today: some people cannot leave their stations alone. `last` is how it was before. */
export const rebuild = (def: SystemDef, roll: () => number, last: SystemDef = def): SystemDef => (!def.stations.some((s) => s.rebuilt) ? def : {
  ...def,
  stations: def.stations.map((s) => {
    if (!s.rebuilt) return s;
    const choices = REBUILDS.filter((d) => d !== last.stations.find((x) => x.id === s.id)?.design);
    return { ...s, design: choices[Math.floor(roll() * choices.length)]! };
  }),
});

const visit = (universe: Universe, def: SystemDef): World => {
  const from = universe.current;
  let to = universe.worlds.get(def.id);
  if (to && def.stations.some((s) => s.rebuilt)) {
    // The same place, with everything found there still on the charts, but somebody has been busy.
    const { places, time } = to;
    to = createWorld(rebuild(def, universe.roll, to.def), from.stats, from.pilot, [...universe.systems.values()]);
    to.time = time;
    for (const p of to.places) {
      const old = places.find((x) => x.id === p.id);
      if (old) [p.charted, p.named, p.detected] = [old.charted, old.named, old.detected];
    }
    addBandits(to, universe.roll);
    addDuels(to, universe.roll, false);
  }
  if (!to) {
    to = createWorld(rebuild(def, universe.roll), from.stats, from.pilot, [...universe.systems.values()]);
    addBandits(to, universe.roll);
    addDuels(to, universe.roll, def.id === universe.home);
    if (universe.progress) restoreFound(to, universe.progress);
  }
  universe.worlds.set(def.id, to);
  return to;
};

/**
 * Moves the player's ship somewhere else. Its damage, ammunition and energy come along; anyone chasing it does not.
 * Each place remembers what was charted there.
 */
const carry = (universe: Universe, to: World, point: Vec3, heading: Vec3, speed: number): World => {
  const from = universe.current;
  giveUp(from);
  const old = from.ship;
  to.stats = from.stats;
  to.ship = {
    ...createShip(point, lookRotation(heading), from.stats),
    velocity: scale(heading, speed),
    throttle: old.throttle,
    engineCut: old.engineCut,
    thrusterEnergy: old.thrusterEnergy,
    thrusterLockout: old.thrusterLockout,
  };
  to.defences = { ...from.defences };
  to.arms = { ...from.arms };
  to.hold = from.hold;
  to.gear = from.gear;

  for (const world of [from, to]) {
    world.bolts = [];
    world.torpedoes = [];
    world.mines = [];
    world.lock = null;
    world.insideWormhole = null;
    world.bubble = null;
    world.jammed = 0;
    world.entering = null;
    world.autopilot = null;
    world.evadingFor = 0;
    world.swing = null;
    world.ride = null;
    world.fall = null;
  }
  // Only one of them runs at a time, so the clocks of all of them add up to the time played.
  const played = [...universe.worlds.values()].reduce((sum, w) => sum + w.time, 0);
  from.leftAt = played;
  const away = to.leftAt === null ? 0 : played - to.leftAt;
  returnAfterAbsence(to, away);
  refitAfterAbsence(to, away);
  mendAfterAbsence(to, away);
  meet(to.pilot, [to.def]);
  // Whoever was passing through has had time to move on.
  if (to.leftAt === null || away > MOVED_ON) bringVisitors(to, universe.roll);
  bringRival(to);
  universe.current = to;
  return to;
};

/** Moves the player's ship through a wormhole. It keeps its speed. */
export const jump = (universe: Universe, { system, wormhole }: Exit): World => {
  const { point, heading } = arrivalPoint(system, wormhole);
  const speed = Math.max(EXIT_SPEED, length(universe.current.ship.velocity));
  const to = carry(universe, visit(universe, system), point, heading, speed);
  if (universe.bound === system.id) universe.bound = null;
  return to;
};

/** The surface under a planet's clouds, or null if there is nowhere to land. */
export const surfaceBelow = (universe: Universe, place: Place): SystemDef | null => {
  const { def } = universe.current;
  const planet = def.planets.find((p) => p.id === place.id);
  return planet && canLand(planet) ? surfaceOf(def, planet) : null;
};

/** Comes out of the clouds with the engine running, whatever it was doing before. */
export const descend = (universe: Universe, surface: SystemDef): World => {
  const to = visit(universe, surface);
  const start = launchShip(to.def, to.places, to.stats);
  carry(universe, to, start.position, forwardOf(start), 300);
  to.ship.engineCut = false;
  to.ship.throttle = Math.max(0.6, to.ship.throttle);
  return to;
};

/** Leaves a planet for the space above it, clear of its gravity and everything near it. */
export const ascend = (universe: Universe): World => {
  const system = systemNow(universe);
  const to = visit(universe, system);
  const planet = to.places.find((p) => p.id === universe.current.def.ground!.planet)!;
  const way = sub(to.ship.position, planet.position);
  const first = length(way) > 1 ? normalize(way) : vec(0, 0, 1);
  const side = normalize(cross(first, Math.abs(first.y) < 0.9 ? vec(0, 1, 0) : vec(1, 0, 0)));
  // Back out over the spot where the ship went in, or as near to that as there is room for.
  const ways = [first, ...[0.6, -0.6, 1.3, -1.3, 2.2, -2.2, Math.PI].map((angle) => add(scale(first, Math.cos(angle)), scale(side, Math.sin(angle))))];
  const pointOver = (out: Vec3): Vec3 => add(planet.position, scale(out, planet.gravityRadius + 300));
  const clear = (out: Vec3): boolean => to.places.every((p) => p === planet || p.kind === 'sphere' || distance(p.position, pointOver(out)) > p.gravityRadius + 500);
  const out = ways.find(clear) ?? first;
  carry(universe, to, pointOver(out), out, 700);
  to.ship.engineCut = false;
  return to;
};
