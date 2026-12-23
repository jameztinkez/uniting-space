import { fromHull } from './hulls';
import { distance, length, lookRotation, rotate, sub, vec } from './math';
import { notePrices } from './prices';
import { sendHome } from './raiders';
import { fineFor, levelWith, ownerOf, payFine } from './factions';
import type { World, WorldEvent } from './world';

/** Ships must be slower than this to dock. */
export const DOCKING_SPEED = 550;

/** True near a station so large that ships must fly into it before they can dock. */
export const mustFlyIn = ({ haven, ship }: World): boolean =>
  Boolean(haven?.hull?.harbour && distance(fromHull(haven, haven.hull.berth!), ship.position) > haven.hull.harbour);

export const canDock = (world: World): boolean =>
  world.haven !== null && !mustFlyIn(world) && world.relaunchIn <= 0 && world.ship.drive !== 'warp' && length(world.ship.velocity) < DOCKING_SPEED;

/** Seconds a pilot has to accept a fine, by asking to dock again. */
const FINE_OFFER = 12;

/** A faction that hates the pilot will not have them aboard until they pay for it. True once they may come in. */
const settle = (world: World, station: string, events: WorldEvent[]): boolean => {
  const owner = ownerOf(world, station);
  if (!owner || levelWith(world, owner) !== 'hostile') return true;
  const offered = world.fineOffered?.faction === owner.id && world.time - world.fineOffered.at < FINE_OFFER;
  if (offered && payFine(world, owner, events)) return true;
  world.fineOffered = { faction: owner.id, at: world.time };
  events.push({ type: 'unwelcome', faction: owner, fine: fineFor(world, owner) });
  return false;
};

/** Brings the ship in, repairs and rearms it. Time stands still in this system until it leaves. */
export const dock = (world: World, events: WorldEvent[]): void => {
  const { ship, stats, defences, arms, haven } = world;
  if (!canDock(world)) {
    events.push({ type: 'dock-refused', reason: !haven ? 'range' : mustFlyIn(world) ? 'outside' : 'speed' });
    return;
  }
  if (!settle(world, haven!.id, events)) return;
  world.fineOffered = null;
  world.docked = haven!;
  world.autopilot = null;
  ship.velocity = ship.angularVelocity = vec();
  // Where there is a bay, the ship is brought into it and leaves from there.
  if (haven!.hull?.berth) ship.position = fromHull(haven!, haven!.hull.berth);
  ship.previousPosition = ship.position;
  ship.previousOrientation = ship.orientation;
  ship.throttle = 0;
  ship.engineCut = false;
  ship.drive = 'normal';
  ship.warpCharge = 0;
  ship.thrusterEnergy = stats.thrusterCapacity;
  ship.thrusterLockout = false;
  defences.hull = stats.hull;
  defences.shield = stats.shield;
  arms.power = stats.weaponPower;
  arms.torpedoes = stats.torpedo.capacity;
  world.bolts = [];
  world.torpedoes = [];
  world.lock = null;
  for (const raider of world.raiders) if (raider.alive && raider.mode === 'attack') sendHome(raider);
  notePrices(world);
  events.push({ type: 'docked', place: haven! });
};

/** Lets the ship go, pointing away from the station. */
export const undock = (world: World): void => {
  const { ship, docked } = world;
  if (!docked) return;
  // Trading will have moved them.
  notePrices(world);
  const out = docked.hull?.berth ? rotate(docked.orientation, vec(0, 0, 1)) : sub(ship.position, docked.position);
  ship.orientation = ship.previousOrientation = lookRotation(out);
  world.docked = null;
};
