import { describe, expect, it } from 'vitest';
import firstLight from '../src/data/first-light.json';
import { BUBBLE_RADIUS, bubbleAt } from '../src/sim/bubble';
import { add, lookRotation, sub, vec } from '../src/sim/math';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { arrivalPoint, parseSystem } from '../src/sim/system';
import { loadSystems } from '../src/data/systems';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60)).flat();

/** By an open wormhole, with one raider this far from the middle of it and the player this far on the same side. */
const scene = (player: number, raider: number): World => {
  const world = createWorld(parseSystem(firstLight), S);
  world.raiders = world.raiders.slice(0, 1);
  const door = world.places.find((p) => p.kind === 'wormhole' && !p.hidden)!;
  const at = (far: number) => add(door.position, vec(0, far, 0));
  world.ship.position = world.ship.previousPosition = at(player);
  world.ship.orientation = lookRotation(vec(0, raider - player, 0.001));
  world.ship.engineCut = true;
  const foe = world.raiders[0]!;
  foe.position = foe.previousPosition = foe.home = at(raider);
  foe.orientation = lookRotation(sub(world.ship.position, foe.position));
  foe.mines = 0;
  return world;
};

describe('the bubble round a wormhole', () => {
  it('covers every ship that comes out of one', () => {
    for (const def of loadSystems()) {
      const world = createWorld(def, S);
      for (const w of def.wormholes) expect(bubbleAt(world, arrivalPoint(def, w).point)?.id).toBe(w.id);
    }
  });

  it('stops the player firing, dropping mines and using an EMP', () => {
    const world = scene(700, 1500);
    world.pilot.gear.push('emp');
    world.pilot.loadout.gear.push('emp');
    run(world, 0.1);
    const events = [...run(world, 1, { fireLaser: true, fireTorpedo: true }), ...run(world, 0.05, { dropMine: true }), ...run(world, 0.05, { useGear: 'emp' })];
    expect(events.some((e) => e.type === 'shot' && e.from === 'player')).toBe(false);
    expect(events).toContainEqual({ type: 'weapons-locked', by: 'bubble' });
    expect(events).toContainEqual({ type: 'gear-refused', id: 'emp', reason: 'bubble' });
    expect(world.mines).toHaveLength(0);
  });

  it('makes raiders break off, and their shots burn out on it', () => {
    const world = scene(700, 1500);
    world.raiders[0]!.mode = 'attack';
    const from = world.raiders[0]!.position;
    world.bolts.push({ from: 'raider', position: from, previousPosition: from, carry: vec(), own: vec(0, -1200, 0), life: 3, damage: 50 });
    const events = run(world, 2);
    expect(world.raiders[0]!.mode).toBe('patrol');
    expect(events.filter((e) => e.type === 'fizzled')).toHaveLength(1);
    expect(events.some((e) => e.type === 'hit')).toBe(false);
    expect(world.defences.shield).toBe(S.shield);
  });

  it('shelters whoever is inside from a player shooting in', () => {
    const world = scene(BUBBLE_RADIUS + 500, 700);
    const foe = world.raiders[0]!;
    foe.stunnedFor = 99;
    const events = run(world, 2, { fireLaser: true, fireTorpedo: true });
    expect(events.some((e) => e.type === 'shot' && e.from === 'player')).toBe(true);
    expect(events.some((e) => e.type === 'fizzled')).toBe(true);
    expect(foe.defences.shield).toBe(40);
  });

  it('puts out mines that drift in, and keeps their blast off anyone inside', () => {
    const world = scene(BUBBLE_RADIUS - 20, 8000);
    const mine = add(world.ship.position, vec(0, 60, 0));
    world.mines.push({ from: 'raider', position: mine, previousPosition: mine, carry: vec(), own: vec(), arming: 0, life: 60 });
    const inside = add(world.ship.position, vec(200, -200, 0));
    world.mines.push({ from: 'raider', position: inside, previousPosition: inside, carry: vec(), own: vec(), arming: 9, life: 60 });
    run(world, 0.5);
    expect(world.mines).toHaveLength(0);
    expect(world.defences.shield).toBe(S.shield);
  });

  it('leaves weapons alone outside', () => {
    const world = scene(BUBBLE_RADIUS + 200, BUBBLE_RADIUS + 900);
    expect(run(world, 0.5, { fireLaser: true }).some((e) => e.type === 'shot' && e.from === 'player')).toBe(true);
  });
});
