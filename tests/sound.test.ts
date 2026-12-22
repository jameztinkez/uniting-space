import { describe, expect, it } from 'vitest';
import { loopLevels, placeSound } from '../src/audio/mix';
import firstLight from '../src/data/first-light.json';
import { add, identity, vec } from '../src/sim/math';
import { NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { parseSystem } from '../src/sim/system';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const load = (): World => {
  const world = createWorld(parseSystem(firstLight), S);
  world.ship.orientation = identity();
  return world;
};

describe('where sounds come from', () => {
  it('puts sounds on the correct side and fades them with distance', () => {
    const world = load();
    const at = (x: number, z: number) => placeSound(world, add(world.ship.position, vec(x, 0, z)), 500);
    expect(at(300, 0).pan).toBeGreaterThan(0.7);
    expect(at(-300, 0).pan).toBeLessThan(-0.7);
    expect(at(0, 300).pan).toBeCloseTo(0);
    expect(at(0, 100).gain).toBeGreaterThan(at(0, 1000).gain * 3);
    expect(at(0, 20_000).gain).toBeLessThan(0.01);
  });
});

describe('continuous sounds', () => {
  it('follow the throttle and stop when the engine is cut', () => {
    const world = load();
    const idle = loopLevels(world).engine;
    world.ship.throttle = 1;
    expect(loopLevels(world).engine).toBeGreaterThan(idle * 4);
    world.ship.engineCut = true;
    expect(loopLevels(world).engine).toBe(0);
  });

  it('swap the warp roar for quiet wind when coasting', () => {
    const world = load();
    world.ship.velocity = vec(0, 0, S.warpSpeed);
    world.ship.drive = 'warp';
    expect(loopLevels(world)).toMatchObject({ warp: 1, coast: 0 });
    world.ship.drive = 'normal';
    world.ship.engineCut = true;
    expect(loopLevels(world)).toMatchObject({ warp: 0, engine: 0, coast: 1 });
  });

  it('let you hear a wormhole before you reach it', () => {
    const world = load();
    expect(loopLevels(world).wormhole).toBe(0);
    const door = world.places.find((p) => p.kind === 'wormhole')!;
    world.ship.position = add(door.position, vec(0, 0, 1000));
    expect(loopLevels(world).wormhole).toBeGreaterThan(0.3);
  });

  it('fall silent when the ship is destroyed', () => {
    const world = load();
    world.ship.throttle = 1;
    world.relaunchIn = 2;
    expect(Object.values(loopLevels(world)).every((level) => level === 0)).toBe(true);
  });
});

it('reports every shot, so each one can be heard', () => {
  const world = load();
  world.raiders = [];
  const events: WorldEvent[] = [];
  for (let i = 0; i < 60; i++) events.push(...stepWorld(world, { ...NO_CONTROLS, fireLaser: true, fireTorpedo: true }, 1 / 60));
  const shots = events.filter((e) => e.type === 'shot');
  expect(shots.filter((s) => s.weapon === 'torpedo')).toHaveLength(1);
  expect(shots.filter((s) => s.weapon === 'laser').length).toBeGreaterThanOrEqual(7);
});
