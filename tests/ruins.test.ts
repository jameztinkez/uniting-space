import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { fromHull, overlap, roomOf } from '../src/sim/hulls';
import { type Vec3, add, distance, length, lookRotation, scale, sub, vec } from '../src/sim/math';
import { createPilot } from '../src/sim/pilot';
import { AWAKE_FOR, RUINS, RUIN_DESIGNS, RUIN_HULLS, RUIN_REACH, STONE, type RuinDesign, awakeIn, nextStone } from '../src/sim/ruins';
import { type Controls, NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const DEF = loadSystems()[2]!;
const step = (world: World, controls: Partial<Controls> = {}): WorldEvent[] => stepWorld(world, { ...NO_CONTROLS, ...controls }, 1 / 60);
const run = (world: World, seconds: number, controls: Partial<Controls> = {}): WorldEvent[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => step(world, controls)).flat();
const phases = (events: WorldEvent[]): string[] => events.flatMap((e) => (e.type === 'ruin' ? [e.phase] : []));

const visit = (design: RuinDesign, pilot = createPilot()) => {
  const world = createWorld(DEF, S, pilot);
  world.raiders = [];
  world.storm = null;
  const ruin = world.ruins.find((r) => r.def.design === design)!;
  const go = (to: Vec3): void => {
    world.ship.position = world.ship.previousPosition = fromHull(ruin.place, to);
    world.ship.velocity = vec();
  };
  go(vec(0, 0, RUIN_REACH + 400));
  world.ship.engineCut = true;
  /** Hangs beside each stone for a moment. */
  const wake = (count = Infinity): WorldEvent[] => RUINS[design].stones.slice(0, count).flatMap((at) => {
    go(add(at, scale(at, 150 / length(at))));
    return run(world, 0.5);
  });
  return { world, ruin, go, wake };
};

/** From open space in through the doors to the chest. */
const WAY_IN: Record<RuinDesign, Vec3[]> = {
  temple: [vec(0, 0, 1300), vec(0, 0, 170), vec(0, -60, 110), vec(0, 0, 0), vec(0, 0, -400), vec(0, 0, -1300)],
  colossus: [vec(0, 780, 700), vec(0, 780, 100), vec(0, 780, -100), vec(80, 1000, -200)],
};

describe.each(RUIN_DESIGNS)('the %s', (design) => {
  const plan = RUINS[design];

  it('fits in the space it is given, with its stones clear of it', () => {
    for (const { at, half } of RUIN_HULLS[design].shut.blocks) {
      expect(length(vec(Math.abs(at.x) + half.x, Math.abs(at.y) + half.y, Math.abs(at.z) + half.z))).toBeLessThan(RUIN_REACH);
    }
    const alone = { position: vec(), orientation: lookRotation(vec(0, 0, 1)), hull: { blocks: plan.body, balls: [], berth: null } };
    for (const { x, y, z } of plan.stones) for (const up of [-260, 0, 260]) expect(overlap(alone, vec(x, y + up, z), 200)).toBeNull();
  });

  it('is shut until its stones are awake, then lets ships in', () => {
    const { world, ruin, wake } = visit(design);
    const path = WAY_IN[design];
    const blocked = (): boolean => path.slice(1).some((to, i) => {
      const steps = Math.ceil(distance(path[i]!, to) / 4);
      return Array.from({ length: steps + 1 }, (_, n) => add(path[i]!, scale(sub(to, path[i]!), n / steps)))
        .some((point) => overlap({ ...ruin.place, hull: ruin.place.hull! }, fromHull(ruin.place, point), 18) !== null);
    });
    expect(blocked()).toBe(true);
    const events = [...wake(), ...run(world, 7)];
    expect(phases(events)).toEqual(expect.arrayContaining(['near', 'stone', 'opening', 'open']));
    expect(blocked()).toBe(false);
  });

  it('leaves time to reach every stone on engines alone', () => {
    const { stones } = plan;
    const lap = stones.slice(1).reduce((sum, at, i) => sum + distance(at, stones[i]!), 0);
    expect(lap / S.maxSpeed).toBeLessThan(AWAKE_FOR * 0.7);
  });

  it('forgets a pilot who dawdles, stone by stone', () => {
    const { world, ruin, go, wake } = visit(design);
    wake(3);
    expect(awakeIn(ruin)).toBe(3);
    const asleep = nextStone(world, ruin)!;
    expect(plan.stones.slice(3).some((at) => distance(fromHull(ruin.place, at), asleep) < 1)).toBe(true);
    go(vec(0, 0, RUIN_REACH + 400));
    expect(phases(run(world, AWAKE_FOR + 1)).filter((p) => p === 'quiet')).toHaveLength(3);
    expect(awakeIn(ruin)).toBe(0);
  });

  it('gives up its treasure and its words once, and stays open', () => {
    const { world, ruin, go, wake } = visit(design);
    const total = world.crates.filter((c) => c.stowedIn === ruin.place).length;
    expect(total).toBe(plan.caches.length + 1);
    go(add(plan.chest, vec(0, 60, 0)));
    expect(roomOf(ruin.place, world.ship.position)).toBe(0);
    wake();
    run(world, 7);
    go(add(plan.chest, vec(0, 60, 0)));
    const before = world.pilot.credits;
    const events = run(world, 2, { useBeam: true });
    expect(events.find((e) => e.type === 'ruin' && e.phase === 'words')).toMatchObject({ words: ruin.def.words });
    expect(world.pilot.credits).toBeGreaterThanOrEqual(before + ruin.def.credits);

    const again = visit(design, world.pilot);
    expect(again.ruin.open).toBe(1);
    expect(again.ruin.place.hull).toBe(RUIN_HULLS[design].open);
    expect(again.world.crates.filter((c) => c.stowedIn === again.ruin.place).length).toBeLessThan(total);
    expect(STONE.half.y).toBeGreaterThan(0);
  });
});
