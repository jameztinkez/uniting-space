import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { damageTarget } from '../src/sim/combat';
import { holdUsed } from '../src/sim/goods';
import { add, distance, length, vec } from '../src/sim/math';
import type { Raider } from '../src/sim/raiders';
import type { Salvage } from '../src/sim/salvage';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] =>
  stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();

/** Empty space with one raider parked `z` metres ahead (or behind, if negative), facing the same way as the player. */
const withRaider = (z: number): { world: World; raider: Raider } => {
  const world = createWorld(loadSystems()[0]!, S);
  world.crates = [];
  world.raiders = world.raiders.slice(0, 1);
  world.ship.position = vec(0, 40_000, 0);
  world.ship.orientation = { x: 0, y: 0, z: 0, w: 1 };
  const raider = world.raiders[0]!;
  raider.position = raider.previousPosition = vec(0, 40_000, z);
  raider.orientation = { x: 0, y: 0, z: 0, w: 1 };
  raider.mines = 0;
  return { world, raider };
};
const leave = (world: World, contents: Salvage, z = 600): void => {
  const position = add(world.ship.position, vec(0, 0, z));
  world.crates.push({ position, previousPosition: position, velocity: vec(), contents, life: 100, stowedIn: null });
};

describe('salvage', () => {
  it('is left behind by every raider, including the mines it still had', () => {
    const { world, raider } = withRaider(500);
    raider.mines = 3;
    damageTarget(world, raider, 500, []);
    expect(raider.alive).toBe(false);
    expect(world.crates.filter((c) => c.contents.kind === 'goods')).toHaveLength(1);
    expect(world.crates.find((c) => c.contents.kind === 'mines')?.contents.count).toBe(2);
  });

  it('is pulled aboard by the beam, even while coasting fast', () => {
    const { world } = withRaider(20_000);
    world.raiders = [];
    world.ship.velocity = vec(0, 0, 3000);
    world.ship.engineCut = true;
    leave(world, { kind: 'goods', good: 'alloys', count: 3 });
    world.crates[0]!.velocity = vec(0, 0, 3000);
    const events = run(world, 5, { useBeam: true });
    expect(world.hold).toEqual({ alloys: 3 });
    expect(world.crates).toEqual([]);
    expect(events.filter((e) => e.type === 'salvaged')).toHaveLength(1);
  });

  it('gives torpedoes and mines up to what the ship can carry', () => {
    const { world } = withRaider(20_000);
    world.raiders = [];
    world.arms.torpedoes = S.torpedo.capacity - 1;
    world.arms.mines = 0;
    leave(world, { kind: 'torpedoes', count: 2 }, 300);
    leave(world, { kind: 'mines', count: 2 }, 500);
    run(world, 6, { useBeam: true });
    expect(world.arms).toMatchObject({ torpedoes: S.torpedo.capacity, mines: 2 });
    expect(world.crates.map((c) => c.contents)).toEqual([{ kind: 'torpedoes', count: 1 }]);
    expect(holdUsed(world.hold)).toBe(0);
  });

  it('stays outside when the hold is full', () => {
    const { world } = withRaider(20_000);
    world.raiders = [];
    world.hold = { iron: S.holdSize };
    leave(world, { kind: 'goods', good: 'relics', count: 1 });
    expect(run(world, 4, { useBeam: true }).filter((e) => e.type === 'hold-full')).toHaveLength(1);
    expect(world.crates).toHaveLength(1);
  });
});

describe('mines', () => {
  it('destroy a raider on your tail, and spare you', () => {
    const { world, raider } = withRaider(-450);
    raider.mode = 'attack';
    raider.velocity = vec(0, 0, 200);
    world.ship.throttle = 1;
    world.ship.velocity = vec(0, 0, 120);
    const events = [...step(world, { dropMine: true }), ...run(world, 6)];
    expect(events).toContainEqual(expect.objectContaining({ type: 'mine-dropped', from: 'player' }));
    expect(raider.alive).toBe(false);
    expect(world.arms.mines).toBe(1);
  });

  it('work on a pursuer while coasting at warp speed', () => {
    const { world, raider } = withRaider(-450);
    raider.mode = 'attack';
    raider.velocity = raider.matched = world.ship.velocity = vec(0, 0, 4000);
    world.ship.engineCut = true;
    run(world, 1);
    step(world, { dropMine: true });
    run(world, 7);
    expect(raider.alive).toBe(false);
  });

  it('come to rest where they are dropped', () => {
    const { world } = withRaider(20_000);
    world.raiders = [];
    step(world, { dropMine: true });
    run(world, 12);
    expect(length(world.mines[0]!.own)).toBeLessThan(3);
    expect(distance(world.mines[0]!.position, world.ship.position)).toBeLessThan(260);
  });

  it('are dropped by raiders when you sit behind them, and hurt', () => {
    const { world, raider } = withRaider(260);
    raider.mines = 1;
    raider.mode = 'attack';
    raider.mineCooldown = 0;
    // Held in place, so only the mine moves.
    let hurt = 0;
    for (let i = 0; i < 60 * 6; i++) {
      raider.position = vec(0, 40_000, 260);
      raider.orientation = { x: 0, y: 0, z: 0, w: 1 };
      raider.cooldown = 9;
      hurt += step(world, { thruster: i > 60 }).filter((e) => e.type === 'hit' && e.onPlayer).length;
    }
    expect(raider.mines).toBe(0);
    expect(hurt).toBe(1);
    expect(world.defences.hull).toBe(S.hull);
  });

  it('can be shot', () => {
    const { world } = withRaider(20_000);
    world.raiders = [];
    const position = add(world.ship.position, vec(0, 0, 600));
    world.mines.push({ from: 'raider', position, previousPosition: position, carry: vec(), own: vec(), arming: 0, life: 60 });
    const events = run(world, 2, { fireLaser: true, aim: vec(0, 0, 600) });
    expect(events.some((e) => e.type === 'explosion')).toBe(true);
    expect(world.mines).toEqual([]);
    expect(world.defences.shield).toBe(S.shield);
  });

  it('run out, and do not work during warp', () => {
    const { world } = withRaider(20_000);
    world.raiders = [];
    world.arms.mines = 0;
    expect(step(world, { dropMine: true })).toContainEqual({ type: 'no-mines' });
    world.arms.mines = 1;
    world.ship.drive = 'warp';
    expect(step(world, { dropMine: true })).toContainEqual({ type: 'weapons-locked', by: 'warp' });
    expect(world.arms.mines).toBe(1);
  });
});
