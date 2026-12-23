import { bubbleAt } from './bubble';
import { damagePlayer, damageTarget, strikes } from './combat';
import { weaponsBlocked } from './gear';
import { isAgainst } from './factions';
import { type Vec3, add, angleBetween, distance, length, normalize, rotate, scale, sub, vec } from './math';
import { type Controls, forwardOf } from './ship';
import { drift } from './salvage';
import type { World, WorldEvent } from './world';

/** A charge left floating. It goes off when an enemy of whoever dropped it comes close. */
export interface Mine {
  from: 'player' | 'raider';
  position: Vec3;
  previousPosition: Vec3;
  /** Speed shared with the ship that dropped it, which slows as a coasting ship does. */
  carry: Vec3;
  /** How it moves away from that ship. */
  own: Vec3;
  /** Seconds until it is live. */
  arming: number;
  life: number;
}

const ARMING_TIME = 0.7;
const MINE_LIFE = 90;
const TRIGGER_RANGE = 90;
const BLAST_RANGE = 170;
const DAMAGE = { player: 120, raider: 40 };
const EJECT_SPEED = 70;
const COOLDOWN = 0.6;
/** Raiders drop a mine when the player is this close behind them. */
const TAILED_RANGE = 550;
const RAIDER_COOLDOWN = 7;

const dropMine = (world: World, from: Mine['from'], position: Vec3, velocity: Vec3, forward: Vec3, events: WorldEvent[]): void => {
  const behind = add(position, scale(forward, -14));
  world.mines.push({
    from,
    position: behind,
    previousPosition: behind,
    carry: velocity,
    own: scale(forward, -EJECT_SPEED),
    arming: ARMING_TIME,
    life: MINE_LIFE,
  });
  events.push({ type: 'mine-dropped', from, position: behind });
};

/** Lets the player drop mines. */
export const stepMineRack = (world: World, controls: Controls, dt: number, events: WorldEvent[]): void => {
  const { arms, ship } = world;
  arms.mineCooldown = Math.max(0, arms.mineCooldown - dt);
  if (!controls.dropMine || arms.mineCooldown > 0) return;
  const blocked = weaponsBlocked(world);
  if (blocked) events.push({ type: 'weapons-locked', by: blocked });
  else if (arms.mines <= 0) events.push({ type: 'no-mines' });
  else {
    arms.mines -= 1;
    arms.mineCooldown = COOLDOWN;
    dropMine(world, 'player', ship.position, ship.velocity, forwardOf(ship), events);
  }
};

export const stepMines = (world: World, dt: number, events: WorldEvent[]): void => {
  const { ship } = world;
  for (const raider of world.raiders) {
    raider.mineCooldown -= dt;
    if (!raider.alive || raider.mines <= 0 || raider.mineCooldown > 0 || raider.stunnedFor > 0 || raider.lostFor > 0 || raider.mode !== 'attack' || world.relaunchIn > 0 || bubbleAt(world, raider.position)) continue;
    const forward = rotate(raider.orientation, vec(0, 0, 1));
    const back = sub(ship.position, raider.position);
    const tailed = distance(ship.position, raider.position) < TAILED_RANGE && angleBetween(normalize(back), scale(forward, -1)) < 0.6;
    if (!tailed) continue;
    raider.mines -= 1;
    raider.mineCooldown = RAIDER_COOLDOWN;
    dropMine(world, 'raider', raider.position, raider.velocity, forward, events);
  }

  world.mines = world.mines.filter((mine) => {
    mine.previousPosition = mine.position;
    // At speed it keeps falling back into whoever is chasing. Otherwise it settles where it was dropped.
    if (length(mine.carry) <= world.stats.thrusterSpeed) mine.own = drift(world, mine.own, dt);
    mine.carry = drift(world, mine.carry, dt);
    const velocity = add(mine.carry, mine.own);
    mine.position = add(mine.position, scale(velocity, dt));
    mine.arming -= dt;
    mine.life -= dt;
    if (mine.life <= 0) return false;
    if (bubbleAt(world, mine.position)) {
      events.push({ type: 'fizzled', position: mine.position });
      return false;
    }
    // The player can shoot them. Raiders cannot, or their fire at the player would clear every mine between them.
    const shot = mine.from === 'raider' && world.bolts.find((b) => b.from === 'player' && strikes(b, mine, 12));
    if (shot) shot.life = 0;
    if (!shot && (mine.arming > 0 || !triggered(world, mine))) return true;

    events.push({ type: 'explosion', position: mine.position, velocity, size: 65 });
    if (mine.from === 'raider') {
      if (world.relaunchIn <= 0 && distance(ship.position, mine.position) < BLAST_RANGE) damagePlayer(world, DAMAGE.raider, events);
      return false;
    }
    for (const raider of world.raiders) {
      if (raider.alive && isAgainst(world, raider) && distance(raider.position, mine.position) < BLAST_RANGE && !bubbleAt(world, raider.position)) damageTarget(world, raider, DAMAGE.player, events);
    }
    return false;
  });
};

const triggered = (world: World, mine: Mine): boolean => {
  if (mine.from === 'raider') return world.relaunchIn <= 0 && strikes(mine, world.ship, TRIGGER_RANGE);
  return world.raiders.some((r) => r.alive && isAgainst(world, r) && strikes(mine, r, TRIGGER_RANGE));
};
