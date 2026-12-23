import { isAgainst, isOutlaw } from './factions';
import { type Vec3, add, distance, normalize, scale, sub, vec } from './math';
import { createGroup, sendHome } from './raiders';
import { type FactionDef, type SystemDef } from './system';
import type { Place, World } from './world';

/** Ships from other systems, passing through. */
export const isVisitor = (groupId: string): boolean => groupId.startsWith(MARK);
const MARK = 'visitors-';

/** The most groups of them there can be at once. */
const MOST = 3;
/** More wormholes than this in one place make it a crossroads. */
const CROSSROADS = 12;
/** Open space they leave round everything they fly past. */
const CLEARANCE = 1500;
/** Those who would attack start this far from the pilot. */
const HEAD_START = 14_000;

/** How many jumps away every system is that wormholes lead to from here. */
const jumpsFrom = (from: string, network: SystemDef[]): Map<string, number> => {
  const byId = new Map(network.map((s) => [s.id, s]));
  const jumps = new Map([[from, 0]]);
  // Nearly everything is one jump from the crossroads in the middle, so ways through that make nobody a neighbour.
  for (const [id, far] of jumps) if (id === from || (byId.get(id)?.wormholes.length ?? 0) <= CROSSROADS) for (const { leadsTo } of byId.get(id)?.wormholes ?? []) if (leadsTo && byId.has(leadsTo.system) && !jumps.has(leadsTo.system)) jumps.set(leadsTo.system, far + 1);
  return jumps;
};

/** Every faction that has a home, and which system that is. The first to claim one has it. */
export const homesIn = (network: SystemDef[]): Map<string, { faction: FactionDef; system: SystemDef }> => {
  const homes = new Map<string, { faction: FactionDef; system: SystemDef }>();
  for (const system of network) for (const faction of system.factions) if (faction.home && !homes.has(faction.id)) homes.set(faction.id, { faction, system });
  return homes;
};

/** How close a straight line comes to a point. */
const gapTo = (point: Vec3, from: Vec3, to: Vec3): number => {
  const [leg, off] = [sub(to, from), sub(point, from)];
  const long = Math.max(1, leg.x ** 2 + leg.y ** 2 + leg.z ** 2);
  return distance(off, scale(leg, Math.min(1, Math.max(0, (off.x * leg.x + off.y * leg.y + off.z * leg.z) / long))));
};

/** A way round some of the sights that runs into nothing, or null if none turns up. */
export const planRoute = (world: World, roll: () => number, clearOf: Vec3 | null): Vec3[] | null => {
  const still = world.places.filter((p) => p.kind !== 'freighter' && p.kind !== 'comet' && p.kind !== 'train');
  const room = (p: Place): number => (p.kind === 'star' ? Math.max(p.radius, p.heatRadius) : p.kind === 'hole' ? p.gravityRadius : p.radius) + CLEARANCE;
  const sights = still.filter((p) => ['station', 'planet', 'wormhole', 'field'].includes(p.kind) && !p.hidden && !p.enclosure);
  const isClear = (from: Vec3, to: Vec3): boolean => still.every((p) => gapTo(p.position, from, to) > room(p));
  const points: Vec3[] = [];
  for (let tries = 0; tries < 80 && points.length < 4; tries++) {
    const sight = sights[Math.floor(roll() * sights.length)];
    if (!sight) return null;
    const side = normalize(vec(roll() - 0.5, (roll() - 0.3) * 0.6, roll() - 0.5));
    const point = add(sight.position, scale(side, room(sight) + 800 + roll() * 2500));
    if (points.length === 0 && clearOf && distance(point, clearOf) < HEAD_START) continue;
    const last = points.at(-1);
    if (!isClear(point, last ?? point) || (last && distance(point, last) < 6000)) continue;
    points.push(point);
  }
  while (points.length > 1 && !isClear(points.at(-1)!, points[0]!)) points.pop();
  return points.length > 1 ? points : null;
};

/**
 * Sends the last visitors home and lets some new ones in, more often from close by than from far off. Whether they are
 * friends or enemies depends on what the pilot has done. `gentle` keeps out anyone who attacks strangers.
 */
export const bringVisitors = (world: World, roll: () => number, gentle = false): void => {
  const { def, network, pilot } = world;
  world.raiders = world.raiders.filter((r) => !isVisitor(r.groupId));
  world.guests = [];
  if (def.ground) return;
  const jumps = jumpsFrom(def.id, network);
  const homes = [...homesIn(network).values()].filter(({ faction, system }) => system.id !== def.id && !def.factions.some((f) => f.id === faction.id) && !((gentle || def.peaceful) && isOutlaw(faction)));
  const wanted = 1 + Number(roll() < 0.65) + Number(roll() < 0.3);
  let outlaws = 0;
  while (homes.length > 0 && world.guests.length < Math.min(MOST, wanted)) {
    const weights = homes.map(({ faction, system }) => (isOutlaw(faction) ? (outlaws > 0 ? 0 : 0.5) : 1) / (1 + (jumps.get(system.id) ?? 6)));
    let at = roll() * weights.reduce((sum, w) => sum + w, 0);
    const chosen = homes.splice(Math.max(0, weights.findIndex((w) => (at -= w) < 0)), 1)[0]!.faction;
    if (isOutlaw(chosen) && outlaws > 0) continue;
    const against = isAgainst(world, { faction: chosen.id, angry: false }, chosen);
    const route = planRoute(world, roll, against ? world.ship.position : null);
    if (!route) continue;
    if (isOutlaw(chosen)) outlaws += 1;
    world.guests.push(chosen);
    const group = createGroup({ id: `${MARK}${chosen.id}`, name: chosen.ships ?? chosen.name, faction: chosen.id, route, position: route[0]!, count: against ? 2 : 2 + Number(roll() < 0.5) });
    // Somewhere on their way already, not all at the start.
    for (const raider of group) sendHome(raider);
    world.raiders.push(...group);
  }
  for (const { id } of world.guests) if (!pilot.met.includes(id)) pilot.met.push(id);
};
