import { COMPANY } from '../src/sim/trains';
import { expect } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { add, distance, length, lookRotation, normalize, scale, sub, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { isCarved } from '../src/sim/carved';
import { alongDoor, doorAt, isHollow } from '../src/sim/shell';
import type { SystemDef } from '../src/sim/system';
import { type Place, type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

export const systems = loadSystems();
/** Alone in a system without debris, which is there to stop the autopilot and has tests of its own. */
export const load = (def: SystemDef = systems[0]!): World => {
  const world = createWorld({ ...def, fields: def.fields.filter((f) => f.kind !== 'debris') }, S);
  world.raiders = [];
  // Nobody to shoot at the ship, but the cargo ships still sail about in its way.
  for (const { guns } of [...world.freighters, ...world.rings, ...world.derelicts, ...world.fortresses]) for (const gun of guns) gun.alive = false;
  // Nor does the great gun fire.
  for (const { great } of world.fortresses) great.left = Infinity;
  for (const bird of world.birds) Object.assign(bird, { mode: 'leaving', alive: false, awayFor: Infinity });
  for (const worm of world.worms) Object.assign(worm, { mode: 'leaving', alive: false, awayFor: Infinity });
  for (const p of world.places) p.detected = true;
  return world;
};
export const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] =>
  stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
export const placeOf = (world: World, id: string): Place => world.places.find((p) => p.id === id)!;
export const statuses = (events: WorldEvent[]): string[] => events.flatMap((e) => (e.type === 'autopilot' ? [e.status] : []));

/** Flies there and returns the seconds taken, failing on any collision or unplanned jump. */
export const travel = (world: World, id: string): number => {
  let events = step(world, { autopilot: id });
  for (let t = 1; t < 240 * 60; t++) {
    if (statuses(events).includes('arrived')) return t / 60;
    events = step(world);
    if (events.some((e) => e.type === 'heat')) throw new Error(`flew into the heat of a star on the way to ${id}`);
    if (events.some((e) => e.type === 'wormhole')) throw new Error(`flew into a wormhole on the way to ${id}`);
    for (const p of world.places) {
      if (isCarved(p)) {
        if (p.carve.free(sub(world.ship.position, p.position)) < 29) throw new Error(`hit ${p.id} on the way to ${id}`);
        continue;
      }
      if (isHollow(p)) {
        const offset = sub(world.ship.position, p.position);
        const door = doorAt(p.shell, offset);
        const inWall = length(offset) > p.shell.inner - 31 && length(offset) < p.radius + 31;
        if (inWall && (!door || alongDoor(offset, door).off > door.radius - 31)) throw new Error(`scraped ${p.id} on the way to ${id}`);
        continue;
      }
      if (p.kind === 'field' || p.kind === 'wormhole' || p.kind === 'cloud') continue;
      if (distance(p.position, world.ship.position) < p.radius + 31) throw new Error(`hit ${p.id} on the way to ${id}`);
    }
  }
  throw new Error(`never reached ${id}`);
};

/** How many files the routes are split between, so they run at the same time. */
export const parts = 12;

/** Flies between every pair of places, taking every `parts`th place to start from. */
export const checkRoutes = (def: SystemDef, part: number): void => {
  const ids = load(def).places.map((p) => p.id);
  ids.forEach((from, i) => {
    if (i % parts !== part) return;
    for (const to of ids) {
      if (from === to) continue;
      const world = load(def);
      const start = placeOf(world, from);
      // Deep inside asteroid fields, just outside the heat of a star, near the surface of everything else.
      const out = start.kind === 'field' ? start.radius * 0.5 : Math.max(start.radius, start.heatRadius) + 400;
      world.ship.position = add(start.position, scale(normalize(vec(0.4, 0.9, 0.3)), out));
      const target = placeOf(world, to);
      world.ship.orientation = lookRotation(sub(world.ship.position, target.position));
      travel(world, to);
      // Nothing that moves can be stopped beside, but a train is there to be kept up with.
      if (target.kind === 'train') expect(length(sub(world.ship.velocity, target.velocity))).toBeLessThan(COMPANY.drift);
      else if (target.kind !== 'freighter' && target.kind !== 'comet') expect(length(world.ship.velocity)).toBeLessThan(20);
      expect(distance(world.ship.position, target.position) - target.radius).toBeLessThan(target.kind === 'ring' ? 2500 : target.kind === 'hole' ? target.gravityRadius : target.kind === 'fortress' || target.kind === 'nest' ? 10_000 : (target.image?.pull ?? target.gravityRadius) - target.radius);
    }
  });
};
