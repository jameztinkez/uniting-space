import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { damagePlayer } from '../src/sim/combat';
import { GEAR_TIMES, isCloaked } from '../src/sim/gear';
import { refit } from '../src/sim/market';
import { add, distance, length, vec } from '../src/sim/math';
import { type GearId, starterLoadout, statsFor } from '../src/sim/parts';
import type { Raider } from '../src/sim/raiders';
import { type Controls, NO_CONTROLS } from '../src/sim/ship';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] =>
  stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();

/** Empty space with these fitted, and one raider attacking from `z` metres ahead if given. */
const fitted = (gear: GearId[], z?: number): { world: World; raider: Raider } => {
  const loadout = { ...starterLoadout(), gear };
  loadout.parts.engine = 'engine-colossus';
  const world = createWorld(loadSystems()[0]!, statsFor(loadout));
  refit(world, loadout);
  world.ship.position = vec(0, 40_000, 0);
  world.ship.orientation = { x: 0, y: 0, z: 0, w: 1 };
  const raider = world.raiders[0]!;
  raider.position = raider.previousPosition = add(world.ship.position, vec(0, 0, z ?? 0));
  raider.mines = 0;
  raider.mode = 'attack';
  world.raiders = z === undefined ? [] : [raider];
  return { world, raider };
};
const phase = (world: World) => world.gear.timers.cloak.phase;

describe('the cloak', () => {
  it('takes five seconds to engage, with no thrust and no weapons', () => {
    const { world } = fitted(['cloak']);
    step(world, { useGear: 'cloak' });
    expect(phase(world)).toBe('engaging');
    const events = run(world, 4.8, { thruster: true, throttleChange: 1, fireLaser: true, fireTorpedo: true, dropMine: true, strafeX: 1 });
    expect(phase(world)).toBe('engaging');
    expect(length(world.ship.velocity)).toBeLessThan(1);
    expect(events.filter((e) => e.type === 'shot' || e.type === 'mine-dropped')).toEqual([]);
    run(world, 0.4);
    expect(isCloaked(world)).toBe(true);
  });

  it('allows thrust once engaged, and lasts three minutes', () => {
    const { world } = fitted(['cloak']);
    step(world, { useGear: 'cloak' });
    run(world, 5.1);
    run(world, 5, { thruster: true });
    expect(length(world.ship.velocity)).toBeGreaterThan(100);
    run(world, 170);
    expect(isCloaked(world)).toBe(true);
    run(world, 6);
    expect(phase(world)).toBe('cooling');
  });

  it('drops when you fire, then needs 30 seconds', () => {
    const { world } = fitted(['cloak']);
    step(world, { useGear: 'cloak' });
    run(world, 6);
    expect(step(world, { fireLaser: true }).some((e) => e.type === 'shot')).toBe(true);
    expect(phase(world)).toBe('cooling');
    run(world, 29);
    expect(step(world, { useGear: 'cloak' })).toContainEqual({ type: 'gear-refused', id: 'cloak', reason: 'recharging' });
    run(world, 1.5);
    step(world, { useGear: 'cloak' });
    expect(phase(world)).toBe('engaging');
  });

  it('is disabled by a hit, even while engaging', () => {
    for (const wait of [1, 6]) {
      const { world } = fitted(['cloak']);
      step(world, { useGear: 'cloak' });
      run(world, wait);
      damagePlayer(world, 5, []);
      expect(phase(world)).toBe('cooling');
    }
  });

  it('hides you from raiders until they give up', () => {
    const { world, raider } = fitted(['cloak'], 700);
    raider.stunnedFor = 6;
    step(world, { useGear: 'cloak' });
    run(world, 6);
    expect(isCloaked(world)).toBe(true);
    const events = run(world, 14, { thruster: true });
    expect(events.filter((e) => e.type === 'shot' && e.from === 'raider')).toEqual([]);
    expect(raider.mode).not.toBe('attack');
  });
});

describe('equipment', () => {
  it('does nothing unless fitted', () => {
    const { world } = fitted([]);
    expect(step(world, { useGear: 'emp' })).toContainEqual({ type: 'gear-refused', id: 'emp', reason: 'missing' });
  });

  it('EMP leaves raiders drifting and silent for six seconds', () => {
    const { world, raider } = fitted(['emp'], 500);
    step(world, { useGear: 'emp' });
    expect(raider.stunnedFor).toBeGreaterThan(5);
    expect(run(world, 5.5).filter((e) => e.type === 'shot')).toEqual([]);
    run(world, 1);
    expect(raider.stunnedFor).toBeLessThanOrEqual(0);
    expect(step(world, { useGear: 'emp' })).toContainEqual({ type: 'gear-refused', id: 'emp', reason: 'recharging' });
  });

  it.each(['aegis', 'aegisOnce'] as const)('%s stops all weapon damage for a minute', (id) => {
    const { world } = fitted([id]);
    step(world, { useGear: id });
    damagePlayer(world, 10_000, []);
    expect(world.defences).toMatchObject({ hull: world.stats.hull, shield: world.stats.shield });
    run(world, GEAR_TIMES[id].active + 0.5);
    damagePlayer(world, 20, []);
    expect(world.defences.shield).toBeLessThan(world.stats.shield);
  });

  it.each(['aegis', 'aegisOnce'] as const)('%s lets nothing out either, until the pilot lowers it', (id) => {
    const { world, raider } = fitted([id, 'turret', 'emp'], 500);
    world.arms.mines = 1;
    step(world, { useGear: 'turret' });
    step(world, { useGear: id });
    const all = { fireLaser: true, fireTorpedo: true, dropMine: true };
    const events = run(world, 3, all);
    const ours = (list: WorldEvent[]) => list.filter((e) => (e.type === 'shot' || e.type === 'mine-dropped') && e.from === 'player');
    expect(ours(events)).toEqual([]);
    expect(events).toContainEqual({ type: 'weapons-locked', by: 'shield' });
    expect(step(world, { useGear: 'emp' })).toContainEqual({ type: 'gear-refused', id: 'emp', reason: 'shield' });
    expect(raider.stunnedFor).toBeLessThanOrEqual(0);
    step(world, { useGear: id });
    expect(ours(run(world, 1, all)).length).toBeGreaterThan(2);
    damagePlayer(world, 20, []);
    expect(world.defences.shield).toBeLessThan(world.stats.shield);
  });

  it('the one-shot shield is gone once used, even if lowered early', () => {
    const { world } = fitted(['aegisOnce']);
    world.pilot.gear = ['aegisOnce'];
    step(world, { useGear: 'aegisOnce' });
    expect(world.pilot.gear).toEqual([]);
    step(world, { useGear: 'aegisOnce' });
    expect(step(world, { useGear: 'aegisOnce' })).toContainEqual({ type: 'gear-refused', id: 'aegisOnce', reason: 'missing' });
  });

  it('the battleship shield needs five minutes before it can be raised again', () => {
    const { world } = fitted(['aegis']);
    step(world, { useGear: 'aegis' });
    step(world, { useGear: 'aegis' });
    run(world, 298);
    expect(step(world, { useGear: 'aegis' })).toContainEqual({ type: 'gear-refused', id: 'aegis', reason: 'recharging' });
    run(world, 3);
    step(world, { useGear: 'aegis' });
    expect(world.gear.timers.aegis.phase).toBe('active');
  });

  it('slingshot throws you clear', () => {
    const { world, raider } = fitted(['slingshot'], -400);
    step(world, { useGear: 'slingshot' });
    expect(length(world.ship.velocity)).toBeGreaterThan(3000);
    raider.stunnedFor = 9;
    run(world, 3);
    expect(distance(world.ship.position, vec(0, 40_000, 0))).toBeGreaterThan(5000);
  });

  it('turret hits nine times in ten, at a quarter of the rate of the lasers, only when on', () => {
    const { world, raider } = fitted(['turret'], 600);
    let [shots, hits] = [0, 0];
    const watch = (seconds: number): void => {
      for (let i = 0; i < seconds * 60; i++) {
        // A tireless target that never shoots back, weaving from side to side.
        raider.defences = { shield: 1e6, hull: 1e6, sinceHit: 0 };
        raider.cooldown = 9;
        raider.mode = 'attack';
        for (const e of step(world)) {
          if (e.type === 'shot' && e.from === 'player') shots++;
          if (e.type === 'hit' && !e.onPlayer) hits++;
        }
      }
    };
    watch(5);
    expect(shots).toBe(0);
    step(world, { useGear: 'turret' });
    watch(120);
    expect(shots).toBeGreaterThan(60);
    expect(shots).toBeLessThanOrEqual(Math.ceil(120 / (world.stats.laser.interval * 4)) + 1);
    expect(hits / shots).toBeGreaterThan(0.82);
    expect(hits / shots).toBeLessThan(0.97);
  });
});
