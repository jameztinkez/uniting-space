import { bubbleAt } from './bubble';
import { type Target, enemies, isAttacking, leadPoint, targets } from './combat';
import { type Vec3, add, distance, normalize, rotate, scale, sub, vec } from './math';
import { type GearId, SINGLE_USE } from './parts';
import { type Controls, forwardOf } from './ship';
import type { World, WorldEvent } from './world';

/** Equipment that runs down and recovers. `left` counts the seconds to the end of the phase. */
export interface Timer {
  phase: 'ready' | 'engaging' | 'active' | 'cooling';
  left: number;
}
export type TimedGear = Exclude<GearId, 'turret'>;

export interface Gear {
  timers: Record<TimedGear, Timer>;
  turretOn: boolean;
  turretCooldown: number;
}

/** Seconds spent in each phase. */
export const GEAR_TIMES: Record<TimedGear, { engaging: number; active: number; cooling: number }> = {
  emp: { engaging: 0, active: 0, cooling: 45 },
  aegis: { engaging: 0, active: 60, cooling: 300 },
  aegisOnce: { engaging: 0, active: 60, cooling: 0 },
  slingshot: { engaging: 0, active: 0, cooling: 60 },
  cloak: { engaging: 5, active: 180, cooling: 30 },
};
const TIMED = Object.keys(GEAR_TIMES) as TimedGear[];

export const EMP_RANGE = 1600;
const EMP_STUN = 6;
const SLINGSHOT_SPEED = 3500;
const TURRET = {
  range: 1200,
  accuracy: 0.9,
  /** Fires this many times slower than the ship's lasers. */
  slower: 4,
};

export const createGear = (): Gear => ({
  timers: Object.fromEntries(TIMED.map((id) => [id, { phase: 'ready', left: 0 }])) as Record<TimedGear, Timer>,
  turretOn: false,
  turretCooldown: 0,
});

export const isCloaked = (world: World): boolean => world.gear.timers.cloak.phase === 'active';
export const isCloaking = (world: World): boolean => world.gear.timers.cloak.phase === 'engaging';
const SHIELDS = ['aegis', 'aegisOnce'] as const;
/** The battleship shield that is up, if any. Weapons do not pass through it, either way. */
export const raisedShield = ({ gear }: World): (typeof SHIELDS)[number] | null => SHIELDS.find((id) => gear.timers[id].phase === 'active') ?? null;
/** Why nothing aboard can fire. */
export const weaponsBlocked = (world: World): 'warp' | 'shield' | 'bubble' | null =>
  world.ship.drive === 'warp' ? 'warp' : world.bubble ? 'bubble' : raisedShield(world) ? 'shield' : null;

const enter = (world: World, id: TimedGear, phase: Timer['phase'], events: WorldEvent[]): void => {
  world.gear.timers[id] = { phase, left: phase === 'ready' ? 0 : GEAR_TIMES[id][phase] };
  events.push({ type: 'gear', id, phase });
};

/** Drops the cloak, or stops it engaging. It then has to recover before it can be used again. */
export const breakCloak = (world: World, events: WorldEvent[]): void => {
  if (isCloaked(world) || isCloaking(world)) enter(world, 'cloak', 'cooling', events);
};

const advance = (world: World, dt: number, events: WorldEvent[]): void => {
  for (const id of TIMED) {
    const timer = world.gear.timers[id];
    if (timer.phase === 'ready') continue;
    timer.left -= dt;
    if (timer.left > 0) continue;
    enter(world, id, timer.phase === 'engaging' ? 'active' : timer.phase === 'active' ? 'cooling' : 'ready', events);
  }
};

/**
 * Runs the ship's equipment and returns the controls it leaves the pilot with: a cloak that is
 * still engaging allows no thrust and no weapons.
 */
export const stepGear = (world: World, controls: Controls, dt: number, events: WorldEvent[]): Controls => {
  advance(world, dt, events);
  if (controls.useGear) use(world, controls.useGear, events);
  if (isCloaking(world)) {
    return {
      ...controls, thruster: false, strafeX: 0, strafeY: 0, brake: false, toggleWarp: false,
      fireLaser: false, fireTorpedo: false, dropMine: false,
    };
  }
  if ((controls.fireLaser || controls.fireTorpedo || controls.dropMine) && !weaponsBlocked(world)) breakCloak(world, events);
  return controls;
};

export type GearRefusal = 'missing' | 'recharging' | 'warp' | 'debris' | 'shield' | 'bubble';

const consume = ({ pilot }: World, id: GearId): void => {
  pilot.gear = pilot.gear.filter((g) => g !== id);
  pilot.loadout = { ...pilot.loadout, gear: pilot.loadout.gear.filter((g) => g !== id) };
};

const use = (world: World, id: GearId, events: WorldEvent[]): void => {
  const { ship, gear } = world;
  const refuse = (reason: GearRefusal): void => {
    events.push({ type: 'gear-refused', id, reason });
  };
  // The pilot can lower a shield early, to fire again.
  if (id === raisedShield(world)) return enter(world, id, 'cooling', events);
  if (!world.pilot.loadout.gear.includes(id)) return refuse('missing');
  if (id === 'turret') {
    gear.turretOn = !gear.turretOn;
    events.push({ type: 'turret', on: gear.turretOn });
    return;
  }
  const { phase } = gear.timers[id];
  if (id === 'cloak' && (phase === 'active' || phase === 'engaging')) return breakCloak(world, events);
  if (phase !== 'ready') return refuse('recharging');
  if (id === 'aegis' || id === 'aegisOnce') {
    if (raisedShield(world)) return refuse('shield');
    if (SINGLE_USE.includes(id)) consume(world, id);
    return enter(world, id, 'active', events);
  }
  if (ship.drive === 'warp') return refuse('warp');

  switch (id) {
    case 'cloak':
      // Coasting through the change keeps whatever speed the ship has.
      ship.drive = 'normal';
      ship.warpCharge = 0;
      return enter(world, id, 'engaging', events);
    case 'slingshot':
      if (world.debris) return refuse('debris');
      ship.drive = 'normal';
      ship.warpCharge = 0;
      ship.engineCut = true;
      ship.velocity = scale(forwardOf(ship), SLINGSHOT_SPEED);
      world.autopilot = null;
      return enter(world, id, 'cooling', events);
    case 'emp':
      if (world.bubble) return refuse('bubble');
      if (raisedShield(world)) return refuse('shield');
      breakCloak(world, events);
      for (const target of enemies(world)) {
        if (target.alive && distance(target.position, ship.position) < EMP_RANGE && !bubbleAt(world, target.position)) target.stunnedFor = EMP_STUN;
      }
      world.mines = world.mines.filter((m) => m.from === 'player' || distance(m.position, ship.position) > EMP_RANGE);
      return enter(world, id, 'cooling', events);
  }
};

/** The turret picks off whatever is closest, in any direction, without the pilot aiming. */
export const stepTurret = (world: World, dt: number, events: WorldEvent[]): void => {
  const { gear, ship, stats, lock } = world;
  gear.turretCooldown = Math.max(0, gear.turretCooldown - dt);
  if (!gear.turretOn || !world.pilot.loadout.gear.includes('turret')) return;
  if (gear.turretCooldown > 0 || weaponsBlocked(world) || isCloaked(world) || isCloaking(world)) return;
  const range = (t: Target): number => distance(t.position, ship.position);
  const target = lock && range(lock) < TURRET.range
    ? lock
    : targets(world).filter((t) => t.alive && isAttacking(world, t) && range(t) < TURRET.range).sort((a, b) => range(a) - range(b))[0];
  if (!target) return;
  gear.turretCooldown = stats.laser.interval * TURRET.slower;

  const position = add(ship.position, rotate(ship.orientation, vec(0, 2.6, -1.5)));
  const hits = world.random() < TURRET.accuracy;
  let aim: Vec3 = normalize(leadPoint(sub(target.position, position), sub(target.velocity, ship.velocity), stats.laser.speed));
  if (!hits) {
    // Wide enough to miss at any range.
    const wide = 40 / Math.max(100, range(target)) + 0.05;
    aim = normalize(add(aim, scale(normalize(vec(world.random() - 0.5, world.random() - 0.5, world.random() - 0.5)), wide)));
  }
  world.bolts.push({
    from: 'player',
    position,
    previousPosition: position,
    carry: ship.velocity,
    own: scale(aim, stats.laser.speed),
    life: (TURRET.range * 1.4) / stats.laser.speed,
    damage: stats.laser.damage,
    // A shot meant to hit follows its target, so dodging does not spoil the turret's accuracy.
    homing: hits ? target : null,
  });
  events.push({ type: 'shot', weapon: 'laser', from: 'player', position });
};
