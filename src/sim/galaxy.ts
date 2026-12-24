import { openedMark } from './gates';
import { RACES, type RaceDef } from './race/events';
import { surfaceId } from './surface';
import { type SystemDef, isCrossroads } from './system';
import type { Universe } from './travel';
import { knownPlaces } from './world';

/** A system as the galaxy map shows it. Those not discovered yet appear only where a known wormhole leads. */
export interface MappedSystem {
  def: SystemDef;
  discovered: boolean;
}

export interface MappedLink {
  from: string;
  to: string;
  /** The wormhole that shows the way, and the system it is in. */
  door: { name: string; system: string };
}

const found = (universe: Universe, id: string): { charted: string[]; detected: string[]; named: string[] } | null => {
  const world = universe.worlds.get(id);
  if (!world) return universe.progress?.found[id] ?? null;
  const ids = (key: 'charted' | 'detected' | 'named'): string[] => world.places.filter((p) => p[key]).map((p) => p.id);
  return { charted: ids('charted'), detected: ids('detected'), named: ids('named') };
};

/** A system counts as discovered once the pilot has been there, or if they added it to the game themselves. */
export const isDiscovered = (universe: Universe, id: string): boolean => universe.systems.has(id) && (found(universe, id) !== null || universe.known.has(id));

/** Wormholes the pilot knows of in a system. */
export const knownDoors = (universe: Universe, def: SystemDef): SystemDef['wormholes'] => {
  const world = universe.worlds.get(def.id);
  if (world) {
    const known = new Set(knownPlaces(world).map((p) => p.id));
    return def.wormholes.filter((w) => known.has(w.id));
  }
  const seen = found(universe, def.id);
  return seen ? def.wormholes.filter((w) => !w.hidden || seen.charted.includes(w.id) || seen.detected.includes(w.id)) : [];
};

/** How much of a discovered system is on the charts. Cargo ships move about, so they do not count. */
export const chartedIn = (universe: Universe, def: SystemDef): { charted: number; total: number } => {
  const total = 1 + def.planets.length + def.stations.length + def.fields.length + def.wormholes.length
    + def.clouds.length + def.spheres.length + def.spheres.filter((s) => s.core).length + def.rings.length + def.comets.length + def.holes.length + def.derelicts.length + def.fortresses.length + def.ruins.length + def.birds.length + def.warrens.length;
  const movers = new Set([...def.freighters, ...def.trains, ...def.images].map((f) => f.id));
  return { charted: (found(universe, def.id)?.charted ?? []).filter((id) => !movers.has(id)).length, total };
};

/** The races and chases that the pilot knows of in a system: flown before, or on a planet that they have found or had pointed out. */
export const knownRaces = (universe: Universe, def: SystemDef): RaceDef[] => {
  const { races } = universe.current.pilot;
  const seen = found(universe, def.id);
  const known = new Set([...(seen?.charted ?? []), ...(seen?.named ?? [])]);
  return RACES.filter((r) => def.planets.some((p) => r.surface === surfaceId(def.id, p.id) && (known.has(p.id) || races[r.id] !== undefined)));
};

/** Discovered systems, those that known wormholes lead on to, and the links between them. */
export const galaxyChart = (universe: Universe): { systems: MappedSystem[]; links: MappedLink[] } => {
  const systems = new Map<string, MappedSystem>();
  const links: MappedLink[] = [];
  for (const def of universe.systems.values()) if (isDiscovered(universe, def.id)) systems.set(def.id, { def, discovered: true });
  for (const { def } of [...systems.values()]) {
    for (const { id, name, leadsTo, gate } of knownDoors(universe, def)) {
      // Nobody knows where a gate leads until it opens.
      if (gate?.key && !universe.current.pilot.taken.includes(openedMark(def.id, id))) continue;
      const other = leadsTo && universe.systems.get(leadsTo.system);
      if (!other) continue;
      if (!systems.has(other.id)) systems.set(other.id, { def: other, discovered: false });
      const joined = links.some((l) => (l.from === def.id && l.to === other.id) || (l.from === other.id && l.to === def.id));
      if (!joined) links.push({ from: def.id, to: other.id, door: { name, system: def.name } });
    }
  }
  return { systems: [...systems.values()], links };
};

/**
 * Where each system goes on the map, about 1 apart. Systems have no real position, so linked ones pull
 * together and all push apart. A crossroads stays in the middle, and pulls on nobody.
 * It covers every system, so nothing moves as more are discovered.
 */
export const galaxyLayout = (defs: SystemDef[]): Map<string, { x: number; y: number }> => {
  const spots = defs.map((_, i) => ({ x: Math.cos(i * 2.4) * Math.sqrt(i + 0.5), y: Math.sin(i * 2.4) * Math.sqrt(i + 0.5) }));
  const index = new Map(defs.map((d, i) => [d.id, i]));
  const middle = defs.findIndex(isCrossroads);
  const pairs = new Set<string>();
  defs.forEach((d, i) => {
    for (const { leadsTo } of d.wormholes) {
      const j = leadsTo ? index.get(leadsTo.system) : undefined;
      if (j !== undefined && j !== i && i !== middle && j !== middle) pairs.add(`${Math.min(i, j)},${Math.max(i, j)}`);
    }
  });
  const linked = [...pairs].map((p) => p.split(',').map(Number) as [number, number]);
  const steps = 300;
  for (let step = 0; step < steps; step++) {
    const push = spots.map(() => ({ x: 0, y: 0 }));
    const apply = (i: number, j: number, force: (gap: number) => number): void => {
      const [dx, dy] = [spots[i]!.x - spots[j]!.x, spots[i]!.y - spots[j]!.y];
      const gap = Math.max(0.01, Math.hypot(dx, dy));
      const f = force(gap) / gap;
      push[i]!.x += dx * f;
      push[i]!.y += dy * f;
      push[j]!.x -= dx * f;
      push[j]!.y -= dy * f;
    };
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) apply(i, j, (gap) => (i === middle || j === middle ? 1.6 : 1) * (1 / gap + 4 * Math.max(0, 1.3 - gap)));
    for (const [i, j] of linked) apply(i, j, (gap) => -0.5 * gap * gap);
    // A pull to the middle, so that the map stays round and nobody drifts off.
    spots.forEach((s, i) => {
      if (i === middle) [s.x, s.y] = [0, 0];
      if (i === middle) return;
      const [x, y] = [push[i]!.x - s.x * 0.7, push[i]!.y - s.y * 0.7];
      const size = Math.hypot(x, y);
      const most = 0.3 * (1 - step / steps);
      const scale = size > most ? most / size : 1;
      s.x += x * scale;
      s.y += y * scale;
    });
  }
  return new Map(defs.map((d, i) => [d.id, spots[i]!]));
};
