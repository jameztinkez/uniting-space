import { describe, expect, it } from 'vitest';
import { distance, vec } from '../src/sim/math';
import { createPilot } from '../src/sim/pilot';
import { SECRET_REACH, SIGNAL_RANGE } from '../src/sim/secrets';
import { STARTER_SHIP } from '../src/sim/ship';
import { findLayoutProblems, toVec } from '../src/sim/system';
import { type World, type WorldEvent, createWorld, knownPlaces } from '../src/sim/world';
import { step, systems } from './routes';

const start = (pilot = createPilot()): World => {
  const world = createWorld(systems[0]!, STARTER_SHIP, pilot);
  world.raiders = [];
  world.prowl = null;
  return world;
};
const beside = (world: World, away: number): void => {
  const at = world.secrets[0]!.position;
  world.ship.position = vec(at.x + away, at.y, at.z);
  world.ship.velocity = vec();
};
const run = (world: World, seconds: number): WorldEvent[] => {
  const events: WorldEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) events.push(...step(world));
  return events;
};

describe('hidden objects', () => {
  it('are in every system, a fair way from everything on the map', () => {
    // A sea is big enough to hide something in.
    for (const def of systems) {
      expect(def.secrets.length, def.name).toBeGreaterThan(0);
      const world = createWorld(def, STARTER_SHIP);
      for (const s of def.secrets) for (const p of world.places) if (!p.carve && !p.water) expect(distance(toVec(s.position), p.position) - p.radius, `${s.id} and ${p.id}`).toBeGreaterThan(p.kind === 'freighter' ? 2000 : 3000);
    }
  });

  it('never show up as places, whatever is scanned or found', () => {
    const world = start();
    beside(world, 2000);
    step(world, { scan: true });
    run(world, 3);
    for (const p of world.places) p.detected = true;
    const ids = world.def.secrets.map((s) => s.id);
    expect(knownPlaces(world).some((p) => ids.includes(p.id))).toBe(false);
  });

  it('give off a signal that gets stronger and quicker close by', () => {
    const world = start();
    beside(world, SIGNAL_RANGE + 500);
    step(world);
    expect(world.signal).toBe(0);
    const at = (away: number): { signal: number; pings: number } => {
      beside(world, away);
      world.pingIn = 0;
      const pings = run(world, 10).filter((e) => e.type === 'ping').length;
      return { signal: world.signal, pings };
    };
    const [far, near] = [at(12_000), at(1500)];
    expect(far.signal).toBeGreaterThan(0);
    expect(near.signal).toBeGreaterThan(far.signal + 0.5);
    expect(near.pings).toBeGreaterThan(far.pings * 2);
  });

  it('pay once, for ever', () => {
    const world = start();
    const before = world.pilot.credits;
    beside(world, SECRET_REACH - 50);
    const found = run(world, 2).filter((e) => e.type === 'secret');
    expect(found).toHaveLength(1);
    expect(world.pilot.credits).toBeGreaterThan(before);
    const again = start(world.pilot);
    beside(again, SECRET_REACH - 50);
    expect(run(again, 2).some((e) => e.type === 'secret' || e.type === 'ping')).toBe(false);
  });

  it('cannot be inside anything solid', () => {
    const def = structuredClone(systems[0]!);
    def.secrets[0]!.position = [...def.stations[0]!.position];
    expect(findLayoutProblems(def).some((p) => p.startsWith(def.secrets[0]!.id))).toBe(true);
  });
});
