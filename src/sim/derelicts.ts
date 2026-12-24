import { type Armed, createGuns, fireAtPlayer, mendGuns } from './guns';
import { fromHull, roomOf } from './hulls';
import { type Quat, type Vec3, fromRotationVector, mul, vec } from './math';
import type { Crate, Salvage } from './salvage';
import type { DerelictDef, SystemDef } from './system';
import type { Place, World, WorldEvent } from './world';

/** A giant wreck. Its guns sleep until somebody takes something. */
export interface Derelict extends Armed {
  def: DerelictDef;
  awake: boolean;
  /** Seconds since they woke. They take a moment to find their feet. */
  awakeFor: number;
  inside: boolean;
}

/** Time to grab what you came for, or get behind something. */
const WAKING = 2.5;
const [UP, DOWN] = [vec(0, 1, 0), vec(0, -1, 0)];
const MOUNTS = [
  { at: vec(-110, 110, -90), up: DOWN }, { at: vec(110, -110, -200), up: UP },
  { at: vec(120, 110, -700), up: DOWN }, { at: vec(110, -110, -400), up: UP }, { at: vec(-160, 40, -480), up: vec(1, 0, 0) },
];

/** How a wreck lies in space. */
export const lying = ({ turned, leaning }: DerelictDef): Quat =>
  mul(fromRotationVector(vec(0, (turned * Math.PI) / 180, 0)), fromRotationVector(vec(0, 0, (leaning * Math.PI) / 180)));

export const createDerelicts = (system: SystemDef, places: Place[]): Derelict[] =>
  system.derelicts.map((def) => {
    const derelict: Derelict = {
      def, place: places.find((p) => p.id === def.id)!, guns: createGuns(def, 'turret', MOUNTS),
      firing: false, unseenFor: 0, awake: false, awakeFor: 0, inside: false,
    };
    mendGuns(derelict);
    return derelict;
  });

/** Where the cargo lies. The deeper in, the better it gets. */
const CACHES: { at: Vec3; tier: number; count: number }[] = [
  { at: vec(-60, -96, 330), tier: 0, count: 5 }, { at: vec(40, -96, 170), tier: 0, count: 4 },
  { at: vec(100, -96, 0), tier: 0, count: 5 }, { at: vec(-20, -96, -120), tier: 1, count: 4 }, { at: vec(-130, -96, -30), tier: 1, count: 3 },
  { at: vec(60, -96, -480), tier: 1, count: 4 }, { at: vec(-120, -96, -600), tier: 2, count: 2 }, { at: vec(40, -96, -760), tier: 2, count: 2 },
  { at: vec(420, -258, 300), tier: 1, count: 3 }, { at: vec(530, -258, 440), tier: 2, count: 2 },
];
const SAFE = vec(470, -258, 640);

/** Everything still aboard, leaving out what this pilot has had. */
export const stow = ({ place, def }: Derelict, taken: string[]): Crate[] => {
  const crates: { at: Vec3; contents: Salvage }[] = CACHES.map(({ at, tier, count }) => ({
    at, contents: { kind: 'goods', good: def.cargo[Math.min(tier, def.cargo.length - 1)]!, count },
  }));
  crates.push({ at: vec(-100, -96, -400), contents: { kind: 'torpedoes', count: 4 } }, { at: SAFE, contents: { kind: 'credits', count: def.credits } });
  // Last, so that adding one never changes what counts as taken.
  if (def.key) crates.push({ at: vec(-20, -96, -790), contents: { kind: 'key', count: 1, ...def.key } });
  return crates.flatMap(({ at, contents }, i) => {
    const once = `${def.id}/${i}`;
    if (taken.includes(once) || contents.count === 0) return [];
    const position = fromHull(place, at);
    return [{ position, previousPosition: position, velocity: vec(), contents, life: Infinity, stowedIn: place, once }];
  });
};

/** What is kept once the safe has been emptied, and the captain's log beside it read. */
export const logMark = (id: string): string => `${id}/${CACHES.length + 1}`;

/** What happens when something is taken from aboard a wreck. */
export const disturb = (world: World, crate: Crate, events: WorldEvent[]): void => {
  const derelict = world.derelicts.find((d) => d.place === crate.stowedIn);
  if (!derelict) return;
  const { place, def } = derelict;
  if (crate.contents.kind === 'credits') events.push({ type: 'derelict', place, phase: 'log', log: def.log });
  if (derelict.awake || !derelict.guns.some((g) => g.alive)) return;
  derelict.awake = true;
  derelict.awakeFor = 0;
  events.push({ type: 'derelict', place, phase: 'awake', log: null });
};

export const stepDerelicts = (world: World, dt: number, events: WorldEvent[]): void => {
  for (const derelict of world.derelicts) {
    const { place } = derelict;
    const inside = world.relaunchIn <= 0 && roomOf(place, world.ship.position) >= 0;
    if (inside && !derelict.inside) events.push({ type: 'derelict', place, phase: 'entered', log: null });
    // Passing through a doorway is not leaving.
    if (inside || world.gravitySource !== place) derelict.inside = inside;
    // Whoever woke them is gone, so they nod off again.
    if (derelict.awake && (world.relaunchIn > 0 || world.gravitySource !== place)) {
      derelict.awake = derelict.firing = false;
    }
    if (!derelict.awake) continue;
    derelict.awakeFor += dt;
    if (derelict.awakeFor > WAKING) fireAtPlayer(world, derelict, dt, events);
  }
};
