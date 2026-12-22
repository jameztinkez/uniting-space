import { describe, expect, it } from 'vitest';
import { distance } from '../src/sim/math';
import { STARTER_SHIP as S } from '../src/sim/ship';
import { createWorld } from '../src/sim/world';
import { load, placeOf, statuses, step, systems, travel } from './routes';

describe('autopilot', () => {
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
