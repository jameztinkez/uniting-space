import { length, lookRotation, scale } from './math';
import { refitAfterAbsence } from './freighters';
import { mendAfterAbsence } from './rings';
import { returnAfterAbsence } from './raiders';
import { createShip } from './ship';
import { statsFor } from './parts';
import { type Progress, createPilot, restoreFound } from './pilot';
import { type SystemDef, type WormholeDef, arrivalPoint } from './system';
import { type Place, type World, createWorld } from './world';

/** Every known system, plus the state of the ones visited so far. */
export interface Universe {
  systems: Map<string, SystemDef>;
  worlds: Map<string, World>;
  current: World;
  /** What an earlier visit left behind, if anything. */
  progress: Progress | null;
}

export interface Exit {
  system: SystemDef;
  wormhole: WormholeDef;
}

/** Ships leave a wormhole at least this fast, so they always clear its mouth. */
const EXIT_SPEED = 140;

export const createUniverse = (defs: SystemDef[], home: string, saved: Progress | null = null): Universe => {
  const systems = new Map(defs.map((def) => [def.id, def]));
  // The system they were in may have been withdrawn since.
  const def = systems.get(saved?.system ?? home) ?? systems.get(home);
  if (!def) throw new Error(`There is no system called ${home}`);
  const pilot = saved?.pilot ?? createPilot();
  const current = createWorld(def, statsFor(pilot.loadout), pilot);
  if (saved) {
    current.hold = saved.hold;
    current.arms.torpedoes = Math.min(saved.torpedoes, current.stats.torpedo.capacity);
    current.arms.mines = Math.min(saved.mines, current.stats.mineCapacity);
    restoreFound(current, saved);
  }
  return { systems, worlds: new Map([[def.id, current]]), current, progress: saved };
};

/** Where a wormhole comes out, or null if it leads nowhere we know of. */
export const exitOf = (universe: Universe, place: Place): Exit | null => {
  const system = place.leadsTo && universe.systems.get(place.leadsTo.system);
  const wormhole = system && system.wormholes.find((w) => w.id === place.leadsTo!.wormhole);
  return system && wormhole ? { system, wormhole } : null;
};

/** Systems one jump away from the current one. */
export const neighbours = (universe: Universe): SystemDef[] => [
  ...new Set(universe.current.places.flatMap((p) => exitOf(universe, p)?.system ?? [])),
];

/**
 * Moves the player's ship through a wormhole. Its damage, ammunition, energy and speed come along;
 * anyone chasing it does not. Each system remembers what was charted there.
 */
export const jump = (universe: Universe, { system, wormhole }: Exit): World => {
  const from = universe.current;
  let to = universe.worlds.get(system.id);
  if (!to) {
    to = createWorld(system, from.stats, from.pilot);
    if (universe.progress) restoreFound(to, universe.progress);
  }
  to.stats = from.stats;
  universe.worlds.set(system.id, to);

  const { point, heading } = arrivalPoint(system, wormhole);
  const old = from.ship;
  to.ship = {
    ...createShip(point, lookRotation(heading), from.stats),
    velocity: scale(heading, Math.max(EXIT_SPEED, length(old.velocity))),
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
    world.autopilot = null;
    world.evadingFor = 0;
    world.swing = null;
    world.ride = null;
  }
  // Only one system runs at a time, so the clocks of all of them add up to the time played.
  const played = [...universe.worlds.values()].reduce((sum, w) => sum + w.time, 0);
  from.leftAt = played;
  const away = to.leftAt === null ? 0 : played - to.leftAt;
  returnAfterAbsence(to, away);
  refitAfterAbsence(to, away);
  mendAfterAbsence(to, away);
  universe.current = to;
  return to;
};
