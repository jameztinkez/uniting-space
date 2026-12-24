import { FINERY, PARTS } from './parts';
import { GOODS, adjustHold, holdSpace } from './goods';
import { type Vec3, distance, vec } from './math';
import type { SecretDef, SystemDef } from './system';
import type { World, WorldEvent } from './world';

/** Something out in the dark that no chart, scan or contact list ever shows. Only its signal gives it away. */
export interface Secret {
  def: SecretDef;
  position: Vec3;
  found: boolean;
}

/** From this far off, the ship starts to pick something up. */
export const SIGNAL_RANGE = 14_000;
/** On a planet there is a hill in the way. */
const GROUND_RANGE = 5500;
/** Close enough to take whatever it is. */
export const SECRET_REACH = 300;
/** Seconds between pings, at the edge and right beside it. */
const PINGS = [4.5, 0.45] as const;

const mark = (system: string, id: string): string => `secret:${system}/${id}`;
export const isFound = (taken: string[], system: string, id: string): boolean => taken.includes(mark(system, id));

export const createSecrets = (def: SystemDef, taken: string[]): Secret[] =>
  def.secrets.map((s) => ({ def: s, position: vec(...s.position), found: isFound(taken, def.id, s.id) }));

/** Hands over what was inside, in words. What does not fit in the hold is lost, so there is always money too. */
const open = (world: World, { gives }: SecretDef): string[] => {
  const { pilot, hold, stats } = world;
  const got: string[] = [];
  if (gives.credits) {
    pilot.credits += gives.credits;
    got.push(`${gives.credits.toLocaleString('en-GB')} credits`);
  }
  if (gives.goods) {
    const count = Math.min(gives.goods.count, Math.floor(holdSpace(hold, stats)));
    if (count > 0) {
      adjustHold(hold, gives.goods.good, count);
      got.push(`${count} ${GOODS[gives.goods.good].name.toLowerCase()}`);
    }
  }
  if (gives.part && !pilot.parts.includes(gives.part)) {
    pilot.parts.push(gives.part);
    got.push(`a rare part, ${PARTS[gives.part].name}`);
  }
  if (gives.finery && !pilot.finery.includes(gives.finery)) {
    pilot.finery.push(gives.finery);
    got.push(`a decoration, ${FINERY[gives.finery].name}`);
  }
  return got;
};

export const stepSecrets = (world: World, dt: number, events: WorldEvent[]): void => {
  const { ship, secrets } = world;
  let nearest: Secret | null = null;
  const furthest = world.ground ? GROUND_RANGE : SIGNAL_RANGE;
  let range = furthest;
  for (const s of secrets) {
    const away = s.found ? Infinity : distance(s.position, ship.position);
    if (away < range) [nearest, range] = [s, away];
  }
  if (!nearest || world.relaunchIn > 0) {
    world.signal = 0;
    return;
  }
  world.signal = 1 - Math.max(0, range - SECRET_REACH) / (furthest - SECRET_REACH);
  world.pingIn -= dt;
  if (world.pingIn <= 0) {
    world.pingIn = PINGS[0] + (PINGS[1] - PINGS[0]) * world.signal;
    events.push({ type: 'ping', strength: world.signal });
  }
  // Nobody can pick anything up at warp speed.
  if (range > SECRET_REACH || ship.drive === 'warp') return;
  nearest.found = true;
  world.pilot.taken.push(mark(world.def.id, nearest.def.id));
  events.push({ type: 'secret', secret: nearest.def, got: open(world, nearest.def) });
};
