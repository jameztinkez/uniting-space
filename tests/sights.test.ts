import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { EDGE, GROUND_KINDS, createGround, stormAt, turnBack } from '../src/sim/ground';
import { add, distance, lookRotation, scale, vec } from '../src/sim/math';
import { brush } from '../src/sim/scenery';
import { STARTER_SHIP as S, type Controls, NO_CONTROLS } from '../src/sim/ship';
import { problemsWith } from '../src/sim/system';
import { SIGHTS, SIGHT_ROOM, designsFor } from '../src/sim/sights';
import { canLand, surfaceOf } from '../src/sim/surface';
import { THEMES } from '../src/sim/themes';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const SYSTEMS = loadSystems();
const LANDS = SYSTEMS.flatMap((system) => system.planets.filter(canLand).map((planet) => ({ name: planet.name, system, planet, def: surfaceOf(system, planet) })));
const HAVEN = LANDS[0]!;
const run = (world: World, seconds: number, controls: Partial<Controls> = {}, until: (events: WorldEvent[]) => boolean = () => false): WorldEvent[] => {
  const events: WorldEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) {
    const now = stepWorld(world, { ...NO_CONTROLS, ...(t === 0 || controls.throttleTo !== undefined ? controls : {}) }, 1 / 60);
    events.push(...now);
    if (until(now)) break;
  }
  return events;
};
const alone = (land = HAVEN): World => {
  const world = createWorld(land.def, S);
  world.raiders = [];
  return world;
};

describe('the sights of a planet', () => {
  it.each(LANDS)('on $name are all there, apart from each other and from the edge', ({ def }) => {
    const { sights, pads } = def.ground!;
    expect(sights).toHaveLength(SIGHTS);
    expect(new Set(sights.map((s) => s.design)).size).toBe(SIGHTS);
    for (const s of sights) {
      expect(Math.hypot(s.x, s.z)).toBeLessThan(EDGE - 1200);
      for (const o of sights) if (o !== s) expect(Math.hypot(o.x - s.x, o.z - s.z)).toBeGreaterThan(3000);
      for (const p of pads) if (p.x !== s.x || p.z !== s.z) expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeGreaterThan(p.radius + SIGHT_ROOM);
    }
  });

  it('are different on every planet of a system', () => {
    for (const system of SYSTEMS) {
      const here = LANDS.filter((l) => l.system === system).map((l) => new Set(l.def.ground!.sights.map((s) => s.design)));
      for (const [i, a] of here.entries()) for (const b of here.slice(i + 1)) expect([...a].filter((d) => b.has(d)).length, system.id).toBeLessThan(SIGHTS);
      expect(here.filter((s) => s.has('hero')).length).toBeLessThanOrEqual(1);
    }
  });

  it.each(THEMES)('can all be built where people like %s', (theme) => {
    const names = new Set<string>();
    for (const kind of GROUND_KINDS) {
      const designs = designsFor(kind, theme);
      const ground = createGround({ ...HAVEN.def.ground!, kind, theme, pads: [], trail: [], sights: designs.map((design, i) => ({ id: design, design, x: i * 1500 - 9000, z: 0, turn: i % 4 })) });
      for (const s of ground.sights) {
        names.add(s.name);
        expect(s.tall, s.name).toBeGreaterThan(60);
        expect(s.tall, s.name).toBeLessThan(620);
        expect(s.radius, s.name).toBeLessThan(620);
        expect(s.props.length, s.name).toBeLessThan(420);
        for (const p of s.props) for (const n of [p.foot.x, p.foot.y, p.foot.z, p.wide, p.tall, p.top, p.lean, p.leanZ!]) expect(Number.isFinite(n), s.name).toBe(true);
        for (const p of s.props) expect(p.wide > 0 && p.tall > 0 && p.top >= 0, s.name).toBe(true);
      }
    }
    expect(names.size).toBeGreaterThan(20);
  });

  it('are solid, but an arch can be flown through', () => {
    const ground = createGround({ ...HAVEN.def.ground!, sights: [{ id: 'a', design: 'keyhole', x: 0, z: 0, turn: 0 }], pads: [{ x: 0, z: 0, radius: 600 }], trail: [] });
    const { floor } = ground.sights[0]!;
    const fly = (x: number): number => {
      const mover = { position: vec(x, floor + 90, -400), velocity: vec(0, 0, 340) };
      let worst = 0;
      for (let i = 0; i < 150; i++) {
        mover.position = add(mover.position, scale(mover.velocity, 1 / 60));
        worst = Math.max(worst, brush(ground, mover));
      }
      return worst;
    };
    expect(fly(0)).toBe(0);
    expect(fly(165)).toBeGreaterThan(100);
  });

  it('pay the first time they are seen, and more for the last one, but only once', () => {
    const world = alone();
    const { pilot } = world;
    const before = pilot.credits;
    const visit = (w: World): WorldEvent[] => w.ground!.sights.flatMap((s) => {
      w.ship.position = vec(s.x + s.radius + 200, s.floor + s.tall / 2, s.z);
      return run(w, 0.05);
    }).filter((e) => e.type === 'sight');
    const seen = visit(world);
    expect(seen.map((e) => e.type === 'sight' && e.seen)).toEqual([1, 2, 3, 4, 5]);
    expect(pilot.credits - before).toBe(5 * 100 + 900);
    const again = createWorld(HAVEN.def, S, pilot);
    again.raiders = [];
    expect(visit(again).every((e) => e.type === 'sight' && e.credits === 0)).toBe(true);
    expect(pilot.credits - before).toBe(5 * 100 + 900);
  });

  it.each(LANDS.filter((_, i) => i % 5 === 0))('can be reached by autopilot on $name', (land) => {
    const world = alone(land);
    for (const place of world.places.filter((p) => p.kind === 'sight').slice(0, 2)) {
      const events = run(world, 150, { autopilot: place.id }, (now) => now.some((e) => e.type === 'autopilot' && e.status === 'arrived') || now.some((e) => e.type === 'crashed'));
      expect(events.some((e) => e.type === 'autopilot' && e.status === 'arrived'), place.name).toBe(true);
      expect(place.charted).toBe(true);
      expect(distance(place.position, world.ship.position)).toBeLessThan(place.radius + 900);
    }
  }, 30_000);
});

describe('the edge of the land', () => {
  it('turns back whoever flies at it, however fast, and says so once', () => {
    const world = alone();
    world.ship.position = vec(EDGE - 2500, 2500, 0);
    world.ship.orientation = lookRotation(vec(1, 0, 0));
    let furthest = 0;
    const events: WorldEvent[] = [];
    for (let i = 0; i < 60 * 15; i++) {
      events.push(...stepWorld(world, { ...NO_CONTROLS, throttleTo: 1, thruster: true }, 1 / 60));
      furthest = Math.max(furthest, Math.hypot(world.ship.position.x, world.ship.position.z));
    }
    expect(furthest).toBeGreaterThan(EDGE);
    expect(furthest).toBeLessThan(EDGE + 1600);
    expect(events.filter((e) => e.type === 'edge')).toHaveLength(1);
  });

  it('leaves everything inside it alone', () => {
    const mover = { position: vec(9000, 500, 9000), velocity: vec(600, 0, 600) };
    turnBack(mover);
    expect(mover.velocity).toEqual(vec(600, 0, 600));
    expect(stormAt(mover.position)).toBe(0);
    for (const { def } of LANDS) for (const p of [...def.stations, ...def.derelicts, ...def.ruins, ...def.raiders, ...def.secrets]) expect(Math.hypot(p.position[0], p.position[2]), `${def.id} ${p.id}`).toBeLessThan(EDGE);
  });
});

it('says when something on a planet is too far out to reach', () => {
  const { land } = HAVEN.planet;
  const out = (position: [number, number, number]): string[] => problemsWith({ ...HAVEN.system, stories: [], planets: HAVEN.system.planets.map((p) => (p === HAVEN.planet ? { ...p, land: { ...land!, derelicts: [{ ...land!.derelicts[0]!, position }] } } : p)) });
  expect(out([16_000, 60, 0]).join()).not.toContain('that far');
  expect(out([17_500, 60, 0]).join()).toContain('nobody can fly out that far');
});

describe('what is hidden on a planet', () => {
  it.each(LANDS)('on $name is off the map, on dry land, and can be picked up', ({ def }) => {
    const world = createWorld(def, S);
    world.raiders = [];
    const [stash] = world.secrets;
    expect(world.places.some((p) => p.id === stash!.def.id)).toBe(false);
    expect(world.ground!.sights.every((s) => Math.hypot(s.x - stash!.position.x, s.z - stash!.position.z) > 1000)).toBe(true);
    world.ship.position = add(stash!.position, vec(0, 120, 0));
    const before = world.pilot.credits;
    expect(run(world, 0.1).some((e) => e.type === 'secret')).toBe(true);
    expect(world.pilot.credits).toBeGreaterThanOrEqual(before + 300);
  });
});
