import { length, lookRotation, scale } from './math';
import { returnAfterAbsence } from './raiders';
import { type ShipStats, createShip } from './ship';
import { type SystemDef, type WormholeDef, arrivalPoint } from './system';
import { type Place, type World, createWorld } from './world';

/** Every known system, plus the state of the ones visited so far. */
export interface Universe {
  systems: Map<string, SystemDef>;
  worlds: Map<string, World>;
  current: World;
  stats: ShipStats;
}

export interface Exit {
  system: SystemDef;
  wormhole: WormholeDef;
}

/** Ships leave a wormhole at least this fast, so they always clear its mouth. */
const EXIT_SPEED = 140;

export const createUniverse = (defs: SystemDef[], home: string, stats: ShipStats): Universe => {
  const systems = new Map(defs.map((def) => [def.id, def]));
  const def = systems.get(home);
  if (!def) throw new Error(`There is no system called ${home}`);
  const current = createWorld(def, stats);
  return { systems, worlds: new Map([[home, current]]), current, stats };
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
  const to = universe.worlds.get(system.id) ?? createWorld(system, universe.stats);
  universe.worlds.set(system.id, to);

  const { point, heading } = arrivalPoint(system, wormhole);
  const old = from.ship;
  to.ship = {
    ...createShip(point, lookRotation(heading), universe.stats),
    velocity: scale(heading, Math.max(EXIT_SPEED, length(old.velocity))),
    throttle: old.throttle,
    engineCut: old.engineCut,
    thrusterEnergy: old.thrusterEnergy,
    thrusterLockout: old.thrusterLockout,
  };
  to.defences = { ...from.defences };
  to.arms = { ...from.arms };
  to.hold = from.hold;

  for (const world of [from, to]) {
    world.bolts = [];
    world.torpedoes = [];
    world.mines = [];
    world.lock = null;
    world.insideWormhole = null;
    world.autopilot = null;
    world.evadingFor = 0;
  }
  // Only one system runs at a time, so the clocks of all of them add up to the time played.
  const played = [...universe.worlds.values()].reduce((sum, w) => sum + w.time, 0);
  from.leftAt = played;
  returnAfterAbsence(to, to.leftAt === null ? 0 : played - to.leftAt);
  universe.current = to;
  return to;
};
