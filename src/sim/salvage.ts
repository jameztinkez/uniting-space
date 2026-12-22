import { skim } from './ground';
import { type GoodId, adjustHold, holdSpace } from './goods';
import { type Vec3, add, distance, length, normalize, scale, sub, vec } from './math';
import { disturb } from './derelicts';
import { readWords } from './ruins';
import type { Raider } from './raiders';
import { type Controls, coastDown } from './ship';
import { roomOf } from './hulls';
import type { Place, World, WorldEvent } from './world';

export type Salvage =
  | { kind: 'goods'; good: GoodId; count: number }
  | { kind: 'torpedoes'; count: number }
  | { kind: 'mines'; count: number }
  | { kind: 'credits'; count: number }
  | { kind: 'key'; count: number; id: string; name: string; description: string };

/** Something a destroyed ship left behind, drifting until it is pulled in. */
export interface Crate {
  position: Vec3;
  previousPosition: Vec3;
  velocity: Vec3;
  contents: Salvage;
  life: number;
  /** The ship it is still aboard. The beam cannot reach in there from outside. */
  stowedIn: Place | null;
  /** Set for things that can only ever be taken once. */
  once?: string;
}

export interface Tractor {
  /** The crate the beam would take hold of. */
  target: Crate | null;
  active: boolean;
  warned: boolean;
}

export const createTractor = (): Tractor => ({ target: null, active: false, warned: false });

export const TRACTOR_RANGE = 1500;
const PULL_SPEED = 320;
const CATCH_RANGE = 40;
const CRATE_LIFE = 240;
/** Below warp speeds, wreckage loses the speed it was thrown out with. */
const SETTLE_TIME = 3;

const CARGO: { good: GoodId; most: number; weight: number }[] = [
  { good: 'scrap', most: 5, weight: 4 },
  { good: 'alloys', most: 3, weight: 3 },
  { good: 'crystals', most: 2, weight: 2 },
  { good: 'relics', most: 1, weight: 1 },
];

/** What a raider was carrying: always some cargo, and sometimes the weapons it had not used. */
export const dropCrates = (world: World, raider: Raider): void => {
  const roll = world.random;
  let pick = roll() * CARGO.reduce((sum, c) => sum + c.weight, 0);
  const cargo = CARGO.find((c) => (pick -= c.weight) < 0) ?? CARGO[0]!;
  const loot: Salvage[] = [{ kind: 'goods', good: cargo.good, count: 1 + Math.floor(roll() * cargo.most) }];
  if (roll() < 0.4) loot.push({ kind: 'torpedoes', count: 1 + Math.floor(roll() * 2) });
  const mines = Math.min(2, raider.mines);
  if (mines > 0) loot.push({ kind: 'mines', count: mines });
  for (const contents of loot) {
    const burst = scale(vec(roll() - 0.5, roll() - 0.5, roll() - 0.5), 70);
    world.crates.push({
      position: raider.position,
      previousPosition: raider.position,
      velocity: add(raider.velocity, burst),
      contents,
      life: CRATE_LIFE,
      stowedIn: null,
    });
  }
};

/** Drifts along as a coasting ship would, then settles. */
export const drift = (world: World, velocity: Vec3, dt: number): Vec3 => {
  const { stats } = world;
  const speed = length(velocity);
  if (speed > stats.thrusterSpeed) return scale(velocity, coastDown(speed, stats.thrusterSpeed, stats.coastDrag, dt) / speed);
  return scale(velocity, Math.exp(-dt / SETTLE_TIME));
};

/** Cargo still aboard a ship can only be seen, and pulled in, from the same room. */
export const isOutOfReach = ({ stowedIn, position }: Crate, from: Vec3): boolean => {
  if (!stowedIn) return false;
  const room = roomOf(stowedIn, from);
  return room < 0 || room !== roomOf(stowedIn, position);
};

const fits = (world: World, contents: Salvage): boolean => {
  const { hold, stats, arms } = world;
  switch (contents.kind) {
    case 'goods': return holdSpace(hold, stats) >= 1;
    case 'torpedoes': return arms.torpedoes < stats.torpedo.capacity;
    case 'mines': return arms.mines < stats.mineCapacity;
    case 'credits': case 'key': return true;
  }
};

/** Moves drifting crates, and pulls the nearest useful one in while the beam runs. */
export const stepSalvage = (world: World, controls: Controls | null, dt: number, events: WorldEvent[]): void => {
  const { tractor, ship } = world;
  const range = (c: Crate): number => distance(c.position, ship.position);
  const near = controls && ship.drive !== 'warp'
    ? world.crates.filter((c) => range(c) < TRACTOR_RANGE && !isOutOfReach(c, ship.position)).sort((a, b) => range(a) - range(b))
    : [];
  tractor.target = near.find((c) => fits(world, c.contents)) ?? null;
  tractor.active = tractor.target !== null && controls!.useBeam;
  if (!controls?.useBeam) tractor.warned = false;
  else if (!tractor.target && near.length > 0 && !tractor.warned) {
    tractor.warned = true;
    events.push({ type: 'hold-full' });
  }

  for (const crate of world.crates) {
    const pulled = tractor.active && crate === tractor.target;
    // Cargo lying in a hold stays where it is.
    if (crate.stowedIn && !pulled && crate.velocity.x === 0 && crate.velocity.y === 0 && crate.velocity.z === 0) {
      crate.previousPosition = crate.position;
      continue;
    }
    crate.previousPosition = crate.position;
    crate.life -= dt;
    crate.velocity = pulled
      ? add(ship.velocity, scale(normalize(sub(ship.position, crate.position)), PULL_SPEED))
      : drift(world, crate.velocity, dt);
    crate.position = add(crate.position, scale(crate.velocity, dt));
    if (world.ground) skim(world.ground, crate, 6);
  }
  const caught = tractor.active && range(tractor.target!) < CATCH_RANGE ? tractor.target : null;
  if (caught) take(world, caught, events);
  world.crates = world.crates.filter((c) => c.life > 0 && c.contents.count > 0);
};

/** Takes aboard as much of a crate as there is room for, leaving the rest in it. */
const take = (world: World, crate: Crate, events: WorldEvent[]): void => {
  const { contents } = crate;
  const { hold, stats, arms, pilot } = world;
  const room = contents.kind === 'goods'
    ? holdSpace(hold, stats)
    : contents.kind === 'credits' || contents.kind === 'key' ? Infinity
    : contents.kind === 'torpedoes' ? stats.torpedo.capacity - arms.torpedoes : stats.mineCapacity - arms.mines;
  const count = Math.min(contents.count, room);
  if (contents.kind === 'goods') adjustHold(hold, contents.good, count);
  else if (contents.kind === 'credits') pilot.credits += count;
  else if (contents.kind === 'key') pilot.keys.push({ id: contents.id, name: contents.name });
  else arms[contents.kind] += count;
  contents.count -= count;
  if (crate.once && contents.count === 0) pilot.taken.push(crate.once);
  disturb(world, crate, events);
  readWords(world, crate, events);
  events.push({ type: 'salvaged', contents: { ...contents, count } });
};
