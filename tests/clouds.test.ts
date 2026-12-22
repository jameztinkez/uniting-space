import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { SCAN_COOLDOWN } from '../src/sim/scanner';
import { add, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { type Place, type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const [firstLight, lanternReach] = loadSystems();
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] =>
  stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world)).flat();
const placeOf = (world: World, id: string): Place => world.places.find((p) => p.id === id)!;

describe('plasma clouds', () => {
  /** A raider 600 m behind the player, somewhere empty or in the middle of The Veil. */
  const hunted = (inCloud: boolean): World => {
    const world = createWorld(firstLight!, S);
    const veil = placeOf(world, 'the-veil');
    world.ship.position = inCloud ? veil.position : add(veil.position, vec(0, 9000, 0));
    world.raiders = world.raiders.slice(0, 1);
    world.raiders[0]!.position = add(world.ship.position, vec(0, 0, -600));
    world.raiders[0]!.mode = 'attack';
    return world;
  };
  const shotsAt = (events: WorldEvent[]): number => events.filter((e) => e.type === 'shot' && e.from === 'raider').length;

  it('stop raiders from locking on and firing', () => {
    expect(shotsAt(run(hunted(false), 8))).toBeGreaterThan(5);
    const world = hunted(true);
    const events = run(world, 8);
    expect(shotsAt(events)).toBe(0);
    expect(events.filter((e) => e.type === 'lock-broken')).toHaveLength(1);
  });

  it('make raiders give up after a while, and hide you from patrols', () => {
    const world = hunted(true);
    run(world, 14);
    expect(world.raiders[0]!.mode).toBe('patrol');
    world.raiders[0]!.position = add(world.ship.position, vec(0, 0, -600));
    run(world, 2);
    expect(world.raiders[0]!.mode).toBe('patrol');
  });

  it('let raiders find you again once you leave', () => {
    const world = hunted(true);
    run(world, 2);
    world.ship.position = add(world.ship.position, vec(0, 9000, 0));
    world.raiders[0]!.position = add(world.ship.position, vec(0, 0, -600));
    expect(shotsAt(run(world, 9))).toBeGreaterThan(0);
  });

  it('stop the warp drive, but not the ship', () => {
    const world = hunted(true);
    world.raiders = [];
    const events = step(world, { toggleWarp: true });
    expect(events).toContainEqual(expect.objectContaining({ type: 'ship', event: 'warp-blocked' }));
    world.ship.velocity = vec(0, 0, 3000);
    world.ship.engineCut = true;
    run(world, 0.5);
    expect(world.ship.velocity.z).toBeGreaterThan(2000);
  });

  it('hide a wormhole from every scan made outside', () => {
    const world = createWorld(lanternReach!, S);
    world.raiders = [];
    const cloud = placeOf(world, 'the-drowning');
    const door = placeOf(world, 'drowned-door');
    expect(door.cloud).toBe(cloud.id);
    const scanAt = (y: number): Extract<WorldEvent, { type: 'scan' }> => {
      world.ship.position = add(cloud.position, vec(0, y, 0));
      run(world, SCAN_COOLDOWN + 0.1);
      return step(world, { scan: true }).find((e) => e.type === 'scan')!;
    };
    const outside = scanAt(cloud.radius + 500);
    expect(outside.revealed).toEqual([]);
    expect(outside.faintNear).toBe(cloud);
    expect(door.charted).toBe(false);
    expect(scanAt(cloud.radius * 0.6).revealed).toEqual([door]);
  });
});
