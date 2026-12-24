import { type Vec3, add, angleBetween, clamp, cross, distance, dot, length, normalize, rotate, scale, sub, vec } from './math';
import { type Controls, forwardOf } from './ship';
import { carriedBy, tailSpot } from './comets';
import { COMPANY } from './trains';
import { FORTRESS_REACH } from './fortress';
import { watchingPoint } from './birds';
import { flyover } from './ground';
import { GUN } from './guns';
import { fromHull, toHull } from './hulls';
import { isCarved, isOpenBetween, tunnelsAround, wayThroughTunnels } from './carved';
import { isHollow, isInside, nearestDoorstep, wayThrough } from './shell';
import { type Place, type World, type WorldEvent, knownPlaces } from './world';

/** Room to leave when passing something: enough for its gravity to miss us in warp, or its surface otherwise. */
const GRAVITY_CLEARANCE = 300;
const SURFACE_CLEARANCE = 200;
const ROCK_CLEARANCE = 60;
/** Rocks further away than this can wait. */
const ROCK_SIGHT = 1500;
/** Typical average speeds, for judging whether a warp is worth the time it takes to charge. */
const CRUISE_ESTIMATE = 700;
const WARP_ESTIMATE = 4500;
const WARP_OVERHEAD = 5;
/** Start charging once pointing roughly the right way; the turn finishes before the warp begins. */
const CHARGE_ANGLE = 1.2;
/** Leave warp rather than swing round further than this. */
const WARP_ANGLE = 0.6;
const STOPPED = 15;
const TUNNEL_SPEED = 260;
const TUNNEL_CLEARANCE = 60;
/** Where to leave warp when heading for a ring. */
const RING_BRAKING = 2500;
/** Comets further away than this are worth warping to. */
const WARP_FROM = 6000;

interface Obstacle {
  centre: Vec3;
  radius: number;
}

/** Where its gravity should begin. A ship's computer cannot tell a reflection from the real thing. */
const pullOf = (p: Place): number => p.image?.pull ?? p.gravityRadius;

/** How far from the centre of a place to stop. */
const stopDistance = (p: Place): number => {
  switch (p.image?.kind ?? p.kind) {
    case 'station': return p.radius + 350;
    case 'wormhole': return p.radius + 400;
    case 'field': return p.radius + 700;
    // Far enough back to see the whole of it.
    case 'sight': return p.radius + 420;
    // A point outside a door, rather than the sphere itself.
    case 'sphere': return p.radius + 250;
    // Well inside, where it hides you and a scan can search it.
    case 'cloud': return p.radius * 0.6;
    // Nothing to do at the surface, and warp is close at hand again from here.
    default: return pullOf(p) - 300;
  }
};

/** A point in space to steer for, dressed as a place. */
const waypoint = (place: Place, position: Vec3): Place => ({
  ...place, kind: 'sphere', position, radius: 0, heatRadius: 0, gravityRadius: 2500, cloud: null, shell: null, hull: null, enclosure: null,
});

/** In line with the hole of a ring, on the near side, and out of reach if it is hostile. */
const inFront = (world: World, ring: Place): Vec3 => {
  const hostile = world.rings.some((r) => r.place === ring && !r.friendly);
  const side = toHull(ring, world.ship.position).z < 0 ? -1 : 1;
  return fromHull(ring, vec(0, 0, side * (ring.radius + (hostile ? GUN.range + 500 : 900))));
};

/** Just out of reach of a black hole, on the near side. Any closer and there is no keeping still. */
const offshore = (world: World, hole: Place): Vec3 =>
  add(hole.position, scale(normalize(sub(world.ship.position, hole.position)), hole.gravityRadius + 900));

/** Beyond the reach of the great gun, on the side with the way in. Once it has gone, there is nothing to fear. */
const outOfRange = (world: World, fortress: Place): Vec3 => {
  const gone = world.fortresses.some((f) => f.place === fortress && f.stage === 'gone');
  return fromHull(fortress, vec(0, 0, gone ? fortress.radius + 1500 : FORTRESS_REACH + 800));
};

/** Above a train, on whichever side of its track the ship is, and a little way ahead. */
const alongside = (world: World, place: Place): Vec3 => {
  const { up } = world.trains.find((t) => t.place === place)!;
  const side = dot(sub(world.ship.position, place.position), up) < 0 ? -1 : 1;
  return add(place.position, add(scale(up, side * 640), scale(place.velocity, 2)));
};

/** Where a comet will be by the time the ship gets there. Once in its gas, the ship keeps pace by itself. */
const ahead = (world: World, place: Place): Vec3 => {
  const { ship, ride } = world;
  const comet = world.comets.find((c) => c.place === place)!;
  const range = distance(tailSpot(world, comet, 0), ship.position);
  const warping = ship.drive !== 'normal' || range > WARP_FROM;
  const wait = warping && ship.drive !== 'warp' ? 1 + (1 - ship.warpCharge) * world.stats.warpChargeTime : 0;
  const away = range / (warping ? WARP_ESTIMATE : world.stats.thrusterSpeed) + wait;
  return tailSpot(world, comet, away * (1 - (ride?.comet === comet ? ride.strength : 0)));
};

/** Turns the autopilot on, off or towards somewhere new, as the pilot asks. */
export const updateAutopilot = (world: World, controls: Controls, events: WorldEvent[]): void => {
  const { autopilot } = world;
  if (world.debris) {
    // It never saw the debris coming, and cannot find a way through.
    const place = autopilot ?? knownPlaces(world).find((p) => p.id === controls.autopilot);
    world.autopilot = null;
    if (place) events.push({ type: 'autopilot', status: 'lost', place });
    return;
  }
  if (controls.autopilot && !controls.manual) {
    const place = knownPlaces(world).find((p) => p.id === controls.autopilot);
    if (!place) return;
    world.autopilot = place === autopilot ? null : place;
    world.flyInto = Boolean(controls.flyInto) && (place.kind === 'wormhole' || place.hasLand);
    events.push({ type: 'autopilot', status: world.autopilot ? 'engaged' : 'off', place });
  } else if (autopilot && controls.manual) {
    world.autopilot = null;
    events.push({ type: 'autopilot', status: 'off', place: autopilot });
  }
};

/** Hands over the controls when somebody attacks in a tunnel, where the autopilot would be a sitting duck. */
export const stopForBandits = (world: World, events: WorldEvent[]): void => {
  const place = world.autopilot;
  if (!place || !events.some((e) => e.type === 'under-attack') || !tunnelsAround(world.places, world.ship.position)) return;
  world.autopilot = null;
  events.push({ type: 'autopilot', status: 'stopped', place });
};

/** Flies towards the chosen place using the ship's own controls. The pilot keeps the weapons and scanner. */
export const fly = (world: World, destination: Place, pilot: Controls, events: WorldEvent[]): Controls => {
  const { ship, stats } = world;
  const shellWay = wayThrough(world, destination);
  const tunnel = shellWay ? null : wayThroughTunnels(world, destination);
  const passage = shellWay ?? (tunnel && { aim: tunnel.aim, inDoorway: tunnel.inside });
  // Spheres are reached at a door. Inside one already is close enough.
  const place = passage ? waypoint(destination, passage.aim)
    : isHollow(destination) ? waypoint(destination, isInside(destination, ship.position) ? ship.position : nearestDoorstep(destination, ship.position))
    // Stop in front of the way in, not behind it.
    : destination.hull?.berth ? waypoint(destination, fromHull(destination, vec(0, 0, destination.radius + 450)))
    : destination.kind === 'comet' ? waypoint(destination, ahead(world, destination))
    : destination.kind === 'train' ? waypoint(destination, alongside(world, destination))
    : destination.kind === 'nest' ? waypoint(destination, watchingPoint(world, destination))
    : destination.kind === 'hole' ? waypoint(destination, offshore(world, destination))
    : destination.kind === 'fortress' ? waypoint(destination, outOfRange(world, destination))
    : destination.kind === 'ring' ? waypoint(destination, inFront(world, destination))
    : destination;
  const controls: Controls = {
    ...pilot, yaw: 0, pitch: 0, roll: 0, strafeX: 0, strafeY: 0, throttleChange: 0, throttleTo: null,
    thruster: false, brake: false, toggleEngineCut: false, toggleWarp: false,
  };
  const offset = sub(place.position, ship.position);
  const range = length(offset);
  // Never slow down for a point on the way, or for the mouth of a wormhole.
  const remaining = passage || world.flyInto ? range + 3000 : range - stopDistance(place);
  // In the gas of a comet, only what the ship does on top of being carried counts.
  const velocity = sub(ship.velocity, carriedBy(world));
  const speed = length(velocity);

  if (remaining <= 0 && ship.drive === 'normal') {
    // Finish facing the ice, or there is nothing to see but gas.
    const ice = normalize(sub(destination.position, ship.position));
    if (destination.kind === 'comet' && speed < STOPPED && !ship.engineCut && angleBetween(forwardOf(ship), ice) > 0.15) {
      ship.throttle = 0;
      return steer(world, controls, ice, 2);
    }
    // A cargo ship sails on, so there is no standing still beside it.
    if (destination.kind === 'train' && length(sub(ship.velocity, destination.velocity)) > COMPANY.drift * 0.7) {
      // Turn to go along with it, at the same speed.
      const pace = length(destination.velocity);
      ship.throttle = pace / stats.maxSpeed;
      return { ...steer(world, controls, normalize(destination.velocity), 3), toggleEngineCut: ship.engineCut, brake: !ship.engineCut && speed > pace * 1.4 };
    }
    if (speed < STOPPED || destination.kind === 'freighter' || destination.kind === 'train') {
      world.autopilot = null;
      // As fast as a train, so that it only takes a turn to go along with it.
      ship.throttle = destination.kind === 'train' ? length(destination.velocity) / stats.maxSpeed : 0;
      events.push({ type: 'autopilot', status: 'arrived', place: destination });
      return controls;
    }
    return { ...controls, toggleEngineCut: ship.engineCut, brake: !ship.engineCut };
  }

  const direct = world.ground ? normalize(sub(flyover(world.ground, ship.position, place.position), ship.position))
    : range > 0 ? scale(offset, 1 / range) : forwardOf(ship);
  const zones = world.places.filter((p) => p !== place && distance(p.position, ship.position) < p.gravityRadius);
  const wayOut = Math.max(0, ...zones.map((p) => p.gravityRadius - distance(p.position, ship.position)));
  // Leaving a cloud to warp makes no sense when the plasma around the target would end the warp again.
  const sharedCloud = zones.some((p) => p.kind === 'cloud' && p.id === destination.cloud);
  // Chasing something that is running away takes longer.
  const cruise = Math.max(CRUISE_ESTIMATE / 4, CRUISE_ESTIMATE - dot(sub(destination.velocity, carriedBy(world)), direct));
  // At the mouth of a gap with the target further in, turning back to warp round would never end.
  const walls = tunnelsAround(world.places, destination.position);
  const atTheMouth = walls !== null && distance(walls.position, ship.position) < walls.carve.reach + MOUTH;
  const worthWarping =
    range > pullOf(place) &&
    !sharedCloud &&
    // The gravity of a sphere fills its inside.
    !world.sphere && !passage?.inDoorway && !atTheMouth &&
    // Warp leads away from a planet altogether.
    !world.ground &&
    remaining / cruise > (wayOut + pullOf(place) - stopDistance(place)) / CRUISE_ESTIMATE + WARP_OVERHEAD + remaining / WARP_ESTIMATE;

  const course = worthWarping && zones.length === 0
    ? around(ship.position, direct, range, warpObstacles(world, place))
    : around(ship.position, worthWarping ? escape(ship.position, direct, zones) : direct, range, tunnel?.inside ? solidObstacles(world, place, TUNNEL_CLEARANCE) : passage?.inDoorway ? [] : solidObstacles(world, place));
  const angle = angleBetween(forwardOf(ship), course);

  if (ship.drive === 'warp') {
    // Warp turns so wide that a place too far to one side could be circled for ever.
    const turningCircle = (2 * speed) / (stats.yawRate * stats.warpTurnFactor);
    // Nothing else ends the warp in front of a ring, or outside the pull of a black hole.
    controls.toggleWarp = ((destination.kind === 'ring' || destination.kind === 'hole' || destination.kind === 'fortress' || destination.kind === 'nest' || destination.hull?.vast) && range < RING_BRAKING) || (destination.image !== null && range < pullOf(destination)) || angle > WARP_ANGLE || (angle > 0.1 && turningCircle * Math.sin(angle) > range);
    return steer(world, controls, course, 5);
  }

  steer(world, controls, course, 2);
  controls.thruster = angle < 0.3 && remaining > 1500 && !tunnel?.inside;
  if (ship.drive === 'charging') return controls;
  if (worthWarping && !world.gravitySource && world.jammed <= 0 && angle < CHARGE_ANGLE) return { ...controls, toggleWarp: true };

  // Leftover warp speed in the right direction is faster than the engine, so ride it while it lasts.
  const coasting =
    speed > stats.thrusterSpeed && remaining > speed * 0.6 && dot(velocity, course) > speed * 0.95;
  controls.toggleEngineCut = ship.engineCut && !coasting;
  // Between walls it takes its time, and nearly stops for a sharp bend.
  if (tunnel?.inside) ship.throttle = (angle > 0.6 ? 40 : angle > 0.25 ? 130 : TUNNEL_SPEED) / stats.maxSpeed;
  else ship.throttle = angle > 1 ? 0.25 : clamp((remaining + (destination.kind === 'train' ? length(destination.velocity) * 1.4 : 0)) / stats.maxSpeed, 0.15, 1);
  return controls;
};

/** The quickest way out of gravity that still makes some progress. */
const escape = (from: Vec3, direct: Vec3, zones: Place[]): Vec3 => {
  if (zones.length === 0) return direct;
  const outward = normalize(zones.map((p) => normalize(sub(from, p.position))).reduce(add));
  return dot(outward, direct) > 0.3 ? direct : normalize(add(outward, scale(direct, 0.5)));
};

/** Where a place becomes dangerous: its surface, or the reach of its heat. */
const edgeOf = (p: Place): number => Math.max(p.radius, p.heatRadius);

const warpObstacles = (world: World, target: Place): Obstacle[] =>
  knownPlaces(world)
    .filter((p) => p !== target && !p.debris)
    .map((p) => ({
      centre: p.position,
      // Something can sit inside its neighbour's gravity. Then pass as wide as the target allows.
      radius: Math.max(
        p.kind === 'cloud' ? 0 : edgeOf(p) + SURFACE_CLEARANCE,
        Math.min(p.gravityRadius + GRAVITY_CLEARANCE, distance(p.position, target.position) * 0.97),
      ),
    }));

const solidObstacles = (world: World, target: Place, clearance = SURFACE_CLEARANCE): Obstacle[] => {
  const from = world.ship.position;
  const obstacles: Obstacle[] = [];
  for (const p of knownPlaces(world)) {
    // The sphere the ship is in surrounds it, and the way out is found elsewhere.
    if (p.kind === 'cloud' || p.debris || p === world.sphere) continue;
    // Among tunnels or broken pieces the walls themselves are what matters.
    if (isCarved(p) && (distance(p.position, from) < p.carve.reach || clearance === TUNNEL_CLEARANCE)) continue;
    // Nor is the whole of it in the way of something in a gap that can be seen from here.
    if (isCarved(p) && distance(p.position, target.position) < p.carve.reach && isOpenBetween(p, from, target.position, OPENING)) continue;
    const inside = distance(p.position, from) < p.radius * 1.1;
    if (p.kind === 'field' && inside) {
      for (const rock of world.rocks.get(p.id) ?? []) {
        const centre = add(p.position, rock.position);
        if (distance(centre, from) < ROCK_SIGHT) obstacles.push({ centre, radius: rock.radius + ROCK_CLEARANCE });
      }
    } else if (p !== target) {
      obstacles.push({ centre: p.position, radius: edgeOf(p) + clearance });
    }
  }
  return obstacles;
};

/** Bends a course just enough to skim past whatever blocks it within `reach` metres. */
const around = (from: Vec3, wanted: Vec3, reach: number, obstacles: Obstacle[]): Vec3 => {
  let course = wanted;
  for (let attempt = 0; attempt < 4; attempt++) {
    let blocker: Obstacle | null = null;
    let nearest = reach;
    for (const o of obstacles) {
      const offset = sub(o.centre, from);
      const along = dot(offset, course);
      const spare = o.radius ** 2 - (dot(offset, offset) - along * along);
      if (along <= 0 || spare <= 0) continue;
      const entry = along - Math.sqrt(spare);
      if (entry < nearest) {
        nearest = entry;
        blocker = o;
      }
    }
    if (!blocker) return course;
    const offset = sub(blocker.centre, from);
    const range = length(offset);
    const towards = scale(offset, 1 / range);
    let aside = sub(course, scale(towards, dot(course, towards)));
    if (length(aside) < 1e-3) aside = cross(towards, Math.abs(towards.y) < 0.9 ? vec(0, 1, 0) : vec(1, 0, 0));
    // The edge of the obstacle as seen from here. Too close already: head slightly away from it.
    const edge = range > blocker.radius ? Math.asin(blocker.radius / range) + 0.01 : 1.75;
    course = add(scale(towards, Math.cos(edge)), scale(normalize(aside), Math.sin(edge)));
  }
  return course;
};

/** Room to leave on each side when flying straight at something between walls. */
const OPENING = 70;
/** How close to broken pieces or tunnels a ship is on its way in. */
const MOUTH = 700;

const steer = (world: World, controls: Controls, course: Vec3, gain: number): Controls => {
  const { x, y, z, w } = world.ship.orientation;
  const local = rotate({ x: -x, y: -y, z: -z, w }, course);
  controls.yaw = clamp(Math.atan2(local.x, local.z) * gain, -1, 1);
  controls.pitch = clamp(Math.asin(clamp(local.y, -1, 1)) * gain, -1, 1);
  return controls;
};
