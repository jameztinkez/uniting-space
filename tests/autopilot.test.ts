import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { add, distance, length, lookRotation, normalize, scale, sub, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import type { SystemDef } from '../src/sim/system';
import { type Place, type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const systems = loadSystems();
/** Alone in a system without debris, which is there to stop the autopilot and has tests of its own. */
const load = (def: SystemDef = systems[0]!): World => {
  const world = createWorld({ ...def, fields: def.fields.filter((f) => f.kind !== 'debris') }, S);
  world.raiders = [];
  for (const p of world.places) p.detected = true;
  return world;
};
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] =>
  stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const placeOf = (world: World, id: string): Place => world.places.find((p) => p.id === id)!;
const statuses = (events: WorldEvent[]): string[] => events.flatMap((e) => (e.type === 'autopilot' ? [e.status] : []));

/** Flies there and returns the seconds taken, failing on any collision or unplanned jump. */
const travel = (world: World, id: string): number => {
  let events = step(world, { autopilot: id });
  for (let t = 1; t < 240 * 60; t++) {
    if (statuses(events).includes('arrived')) return t / 60;
    events = step(world);
    if (events.some((e) => e.type === 'heat')) throw new Error(`flew into the heat of a star on the way to ${id}`);
    if (events.some((e) => e.type === 'wormhole')) throw new Error(`flew into a wormhole on the way to ${id}`);
    for (const p of world.places) {
      if (p.kind === 'field' || p.kind === 'wormhole' || p.kind === 'cloud') continue;
      if (distance(p.position, world.ship.position) < p.radius + 31) throw new Error(`hit ${p.id} on the way to ${id}`);
    }
  }
  throw new Error(`never reached ${id}`);
};

describe('autopilot', () => {
  it.each(systems.map((s) => [s.name, s] as const))('reaches every place in %s from every other, facing the wrong way', (_, def) => {
    const ids = load(def).places.map((p) => p.id);
    for (const from of ids) {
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
        expect(length(world.ship.velocity)).toBeLessThan(20);
        expect(distance(world.ship.position, target.position) - target.radius).toBeLessThan(target.gravityRadius - target.radius);
      }
    }
  }, 60_000);

  it('uses warp for long trips, and is far quicker than flying there', () => {
    const world = load();
    const away = distance(world.ship.position, placeOf(world, 'goliath').position);
    expect(travel(world, 'goliath')).toBeLessThan(away / S.thrusterSpeed / 5);
  });

  it('stops within reach of a station, where the ship is repaired', () => {
    const world = load();
    travel(world, 'tarn-refinery');
    step(world);
    expect(world.haven?.id).toBe('tarn-refinery');
  });

  it('gives way as soon as the pilot touches a flight control', () => {
    const world = load();
    step(world, { autopilot: 'goliath' });
    for (let i = 0; i < 300; i++) step(world);
    expect(statuses(step(world, { manual: true, throttleChange: -1 }))).toEqual(['off']);
    expect(world.autopilot).toBeNull();
  });

  it('stays off if a flight control is touched at the same moment', () => {
    const world = load();
    step(world, { autopilot: 'goliath', manual: true });
    expect(world.autopilot).toBeNull();
  });

  it('turns off when asked again, and changes course for a new target', () => {
    const world = load();
    expect(statuses(step(world, { autopilot: 'goliath' }))).toEqual(['engaged']);
    expect(statuses(step(world, { autopilot: 'rime' }))).toEqual(['engaged']);
    expect(world.autopilot?.id).toBe('rime');
    expect(statuses(step(world, { autopilot: 'rime' }))).toEqual(['off']);
  });

  it('will not reveal or fly to a hidden place', () => {
    const world = createWorld(systems[0]!, S);
    expect(step(world, { autopilot: 'quiet-door' }).some((e) => e.type === 'autopilot')).toBe(false);
  });

  it('leaves the weapons to the pilot', () => {
    const world = load();
    step(world, { autopilot: 'haven' });
    expect(step(world, { fireLaser: true }).some((e) => e.type === 'shot')).toBe(true);
    expect(world.autopilot).not.toBeNull();
  });
});
