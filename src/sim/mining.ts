import { type GoodId, GOODS, adjustHold, holdSpace, pickYield } from './goods';
import { type Vec3, add, distance, dot, normalize, scale, sub, turnTowards } from './math';
import { type Controls, forwardOf } from './ship';
import { type Ride, TAIL_YIELDS, tailRichness } from './comets';
import type { PlanetDef } from './system';
import type { Rock, World, WorldEvent } from './world';

export const ROCK_RANGE = 600;
/** Planets are mined from low altitude. */
export const PLANET_RANGE = 900;
const ROCK_TIME = 0.8;
const PLANET_TIME = 1.5;
/** Quicker than a planet, since getting near a comet is half the work. */
const ICE_TIME = 0.7;
const GAS_TIME = { thick: 0.5, thin: 2 };
const GAS_REACH = 160;
/** The beam swivels as far as the guns do. */
const BEAM_CONE = 0.5;
/** Metres by which the beam may miss a rock and still catch it. */
const SLACK = 12;
/** Seconds before a mined-out rock is worth another visit. */
const RENEW_AFTER = 900;

const PLANET_YIELDS: Record<PlanetDef['kind'], readonly GoodId[]> = {
  terran: ['water', 'silicates'],
  desert: ['iron', 'silicates', 'titanium'],
  ice: ['water', 'helium'],
  lava: ['titanium', 'crystals'],
  cloud: ['water', 'hydrogen', 'helium'],
  gas: ['hydrogen', 'helium'],
};

export interface MiningTarget {
  /** Where the beam lands. */
  point: Vec3;
  yields: readonly GoodId[];
  rock: Rock | null;
  /** Seconds it takes to get one unit. */
  seconds: number;
  /** Gas rather than anything solid. */
  gas: boolean;
}

export interface Mining {
  target: MiningTarget | null;
  active: boolean;
  /** Seconds spent on the next unit. */
  progress: number;
  /** True once the pilot has been told the hold is full, until they let go. */
  warned: boolean;
}

export const createMining = (): Mining => ({ target: null, active: false, progress: 0, warned: false });

/** Units a rock holds. Bigger rocks last longer. */
export const oreIn = (radius: number): number => Math.round(3 + radius / 8);

export const stepMining = (world: World, controls: Controls, dt: number, events: WorldEvent[]): void => {
  const { mining, ship, stats, hold } = world;
  // Wreckage comes first: it drifts away, and rocks do not.
  mining.target = ship.drive === 'warp' || world.tractor.target ? null : findTarget(world, controls.aim);
  mining.active = false;
  if (!controls.useBeam) {
    mining.progress = 0;
    mining.warned = false;
    return;
  }
  const { target } = mining;
  if (!target) return;
  if (holdSpace(hold, stats) < 1) {
    if (!mining.warned) events.push({ type: 'hold-full' });
    mining.warned = true;
    return;
  }
  mining.active = true;
  mining.progress += dt;
  if (mining.progress < target.seconds) return;
  mining.progress = 0;
  const good = pickYield(target.yields, world.random());
  adjustHold(hold, good, 1);
  events.push({ type: 'collected', good, count: 1 });
  if (!target.rock) return;
  target.rock.ore -= 1;
  if (target.rock.ore <= 0) {
    target.rock.renewsAt = world.time + RENEW_AFTER;
    events.push({ type: 'mined-out' });
  }
};

/** What the beam would hit: the first rock or planet near where the pilot is pointing. */
const findTarget = (world: World, aim: Vec3 | null): MiningTarget | null => {
  const { ship } = world;
  const forward = forwardOf(ship);
  const ray = aim ? turnTowards(forward, normalize(aim), BEAM_CONE) : forward;
  let best: MiningTarget | null = null;
  let nearest = Infinity;
  const consider = (centre: Vec3, radius: number, slack: number, range: number, make: (point: Vec3) => MiningTarget): void => {
    const offset = sub(centre, ship.position);
    const along = dot(offset, ray);
    const miss = Math.sqrt(Math.max(0, dot(offset, offset) - along * along));
    if (along <= 0 || miss > radius + slack) return;
    const reach = along - Math.sqrt(Math.max(0, radius * radius - miss * miss));
    if (reach > range || reach >= nearest) return;
    nearest = reach;
    best = make(add(ship.position, scale(ray, Math.max(0, reach))));
  };

  for (const p of world.places) {
    const range = distance(p.position, ship.position) - p.radius;
    if (p.kind === 'planet' && range < PLANET_RANGE) {
      const kind = world.def.planets.find((d) => d.id === p.id)!.kind;
      consider(p.position, p.radius, 0, PLANET_RANGE, (point) => ({ point, yields: PLANET_YIELDS[kind], rock: null, seconds: PLANET_TIME, gas: false }));
    }
    if (p.kind === 'comet' && range < PLANET_RANGE) {
      const { yields } = world.def.comets.find((c) => c.id === p.id)!;
      consider(p.position, p.radius, SLACK, PLANET_RANGE, (point) => ({ point, yields, rock: null, seconds: ICE_TIME, gas: false }));
    }
    if (p.kind !== 'field' || range > ROCK_RANGE) continue;
    for (const rock of world.rocks.get(p.id) ?? []) {
      if (rock.ore <= 0) {
        if (world.time < rock.renewsAt) continue;
        rock.ore = oreIn(rock.radius);
      }
      const centre = add(p.position, rock.position);
      consider(centre, rock.radius, SLACK, ROCK_RANGE, (point) => ({ point, yields: [rock.good], rock, seconds: ROCK_TIME, gas: false }));
    }
  }
  return best ?? (world.ride ? gasTarget(world, world.ride, ray) : null);
};

/** In the tail of a comet the beam gathers gas wherever it points, and more of it close to the ice. */
const gasTarget = (world: World, { comet }: Ride, ray: Vec3): MiningTarget | null => {
  const point = add(world.ship.position, scale(ray, GAS_REACH));
  const richness = tailRichness(comet, world.ship.position);
  if (richness < 0.05) return null;
  return { point, yields: TAIL_YIELDS, rock: null, seconds: GAS_TIME.thin + (GAS_TIME.thick - GAS_TIME.thin) * richness, gas: true };
};

export const describeYields = (yields: readonly GoodId[]): string =>
  yields.map((id) => GOODS[id].name.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1');
