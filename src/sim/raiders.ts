import { type Defences, leadPoint, rechargeShield } from './combat';
import {
  type Quat, type Vec3, add, angleBetween, approachVec, clamp, cross, distance, identity, length, lookRotation, normalize,
  rotate, scale, slerp, sub, vec,
} from './math';
import { collide } from './solids';
import { RAIDER_SIGHT, type SystemDef, toVec } from './system';
import type { World, WorldEvent } from './world';

export interface Raider {
  id: string;
  groupId: string;
  name: string;
  home: Vec3;
  position: Vec3;
  previousPosition: Vec3;
  orientation: Quat;
  previousOrientation: Quat;
  velocity: Vec3;
  /** Speed matched to a fast-moving player. The raider's own manoeuvres (`drift`) are added on top. */
  matched: Vec3;
  drift: Vec3;
  defences: Defences;
  mode: 'patrol' | 'attack';
  alive: boolean;
  /** Seconds since it was destroyed. */
  deadFor: number;
  /** Different for each raider, so a group does not move as one. */
  phase: number;
  breakFor: number;
  breakHeading: Vec3;
  shotsLeft: number;
  cooldown: number;
}

export const RAIDER = {
  shield: 40,
  shieldRecharge: 8,
  shieldDelay: 5,
  hull: 55,
  turnRate: 1.15,
  attackSpeed: 135,
  approachSpeed: 240,
  laserSpeed: 900,
  laserRange: 950,
  laserDamage: 5,
  burst: 6,
  burstInterval: 0.17,
  burstPause: 1.5,
} as const;

const GIVE_UP_RANGE = 12_000;
/** Above this speed a dogfight makes no sense, so raiders sit on your tail instead. */
const CHASE_SPEED = 300;
const TRAIL_DISTANCE = 450;
const RETURN_AFTER = 120;
const RETURN_RANGE = 15_000;

export const createRaiders = (def: SystemDef): Raider[] =>
  def.raiders.flatMap((group) =>
    Array.from({ length: group.count }, (_, i) => {
      const raider: Raider = {
        id: `${group.id}-${i + 1}`,
        groupId: group.id,
        name: group.name,
        home: toVec(group.position),
        position: vec(),
        previousPosition: vec(),
        orientation: identity(),
        previousOrientation: identity(),
        velocity: vec(),
        matched: vec(),
        drift: vec(),
        defences: { shield: 0, hull: 0, sinceHit: 0 },
        mode: 'patrol',
        alive: true,
        deadFor: 0,
        phase: i * 2.1,
        breakFor: 0,
        breakHeading: vec(0, 0, 1),
        shotsLeft: RAIDER.burst,
        cooldown: 1,
      };
      sendHome(raider);
      return raider;
    }),
  );

/** Puts a raider back on patrol as new. Only do this out of the player's sight. */
export const sendHome = (raider: Raider): void => {
  raider.position = raider.previousPosition = patrolPoint(raider, 0);
  raider.velocity = raider.matched = raider.drift = vec();
  raider.defences = { shield: RAIDER.shield, hull: RAIDER.hull, sinceHit: 99 };
  raider.mode = 'patrol';
  raider.alive = true;
  raider.deadFor = 0;
  raider.breakFor = 0;
};

const patrolPoint = (raider: Raider, time: number): Vec3 => {
  const angle = raider.phase + time * 0.1;
  return add(raider.home, vec(Math.cos(angle) * 600, Math.sin(angle * 2) * 90, Math.sin(angle) * 600));
};

export const stepRaiders = (world: World, dt: number, events: WorldEvent[]): void => {
  const { ship } = world;
  // Stations are safe ground: raiders will not follow you there.
  const untouchable = world.haven !== null || world.relaunchIn > 0;
  for (const raider of world.raiders) {
    const range = distance(raider.position, ship.position);
    if (!raider.alive) {
      raider.deadFor += dt;
      if (raider.deadFor > RETURN_AFTER && distance(raider.home, ship.position) > RETURN_RANGE) sendHome(raider);
      continue;
    }
    if (raider.mode === 'patrol' && !untouchable && range < RAIDER_SIGHT) {
      const first = !world.raiders.some((r) => r.groupId === raider.groupId && r.alive && r.mode === 'attack');
      raider.mode = 'attack';
      if (first) events.push({ type: 'under-attack', raider });
    }
    if (raider.mode === 'attack' && (untouchable || range > GIVE_UP_RANGE)) raider.mode = 'patrol';
    if (raider.mode === 'patrol' && range > GIVE_UP_RANGE && distance(raider.position, raider.home) > 3000) {
      sendHome(raider);
    }
    fly(world, raider, dt);
    if (raider.mode === 'attack') shoot(world, raider, dt, events);
    rechargeShield(raider.defences, RAIDER, dt);
  }
};

const fly = (world: World, raider: Raider, dt: number): void => {
  const { ship } = world;
  raider.previousPosition = raider.position;
  raider.previousOrientation = raider.orientation;

  const attacking = raider.mode === 'attack';
  const chasing = attacking && length(ship.velocity) > CHASE_SPEED;
  const offset = sub(ship.position, raider.position);
  const range = length(offset);
  const forward = rotate(raider.orientation, vec(0, 0, 1));

  // Slower to speed up than to slow down: warp gives you a head start, but not an escape.
  const match = chasing ? ship.velocity : vec();
  raider.matched = approachVec(raider.matched, match, length(match) > length(raider.matched) ? 0.5 : 0.12, dt);

  let heading: Vec3;
  let drift: Vec3;
  if (!attacking) {
    const to = sub(patrolPoint(raider, world.time), raider.position);
    heading = normalize(to);
    drift = scale(heading, clamp(length(to) * 0.5, 0, RAIDER.approachSpeed));
  } else if (chasing) {
    heading = normalize(offset);
    const weave = scale(
      normalize(cross(heading, vec(Math.sin(raider.phase), Math.cos(raider.phase), 0.3))),
      Math.sin(world.time * 0.9 + raider.phase * 3) * 45,
    );
    drift = add(scale(heading, clamp((range - TRAIL_DISTANCE) * 0.9, -150, 1500)), weave);
  } else {
    raider.breakFor -= dt;
    if (raider.breakFor <= 0 && range < 150) {
      const side = vec(world.random() - 0.5, world.random() - 0.5, world.random() - 0.5);
      raider.breakFor = 1.3 + world.random() * 1.0;
      raider.breakHeading = normalize(add(forward, scale(normalize(side), 1.6)));
    }
    const breaking = raider.breakFor > 0;
    heading = breaking ? raider.breakHeading : normalize(aimAtPlayer(world, raider));
    const speed = breaking ? 190 : range > 1200 ? RAIDER.approachSpeed : RAIDER.attackSpeed;
    drift = scale(forward, speed);
  }

  const angle = angleBetween(forward, heading);
  if (angle > 1e-4) {
    raider.orientation = slerp(raider.orientation, lookRotation(heading), Math.min(1, (RAIDER.turnRate * dt) / angle));
  }
  raider.drift = approachVec(raider.drift, drift, 0.6, dt);
  raider.velocity = add(raider.matched, raider.drift);
  raider.position = add(raider.position, scale(raider.velocity, dt));
  if (collide(world, raider)) raider.drift = sub(raider.velocity, raider.matched);
};

const aimAtPlayer = (world: World, raider: Raider): Vec3 =>
  leadPoint(sub(world.ship.position, raider.position), sub(world.ship.velocity, raider.velocity), RAIDER.laserSpeed);

const shoot = (world: World, raider: Raider, dt: number, events: WorldEvent[]): void => {
  raider.cooldown -= dt;
  // The same rule as the player: no weapons during warp.
  if (raider.cooldown > 0 || world.ship.drive === 'warp') return;
  const aim = aimAtPlayer(world, raider);
  const forward = rotate(raider.orientation, vec(0, 0, 1));
  if (length(aim) > RAIDER.laserRange || angleBetween(forward, normalize(aim)) > 0.09) return;

  const spread = (): number => (world.random() - 0.5) * 0.06;
  const position = add(raider.position, scale(forward, 8));
  world.bolts.push({
    from: 'raider',
    position,
    previousPosition: position,
    carry: raider.velocity,
    own: scale(normalize(add(normalize(aim), vec(spread(), spread(), spread()))), RAIDER.laserSpeed),
    life: (RAIDER.laserRange * 1.2) / RAIDER.laserSpeed,
    damage: RAIDER.laserDamage,
  });
  events.push({ type: 'shot', weapon: 'laser', from: 'raider', position });
  raider.shotsLeft -= 1;
  raider.cooldown = RAIDER.burstInterval;
  if (raider.shotsLeft <= 0) {
    raider.shotsLeft = RAIDER.burst;
    raider.cooldown = RAIDER.burstPause * (0.8 + world.random() * 0.5);
  }
};
