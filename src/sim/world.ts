import {
  type Quat, type Vec3, distance, dot, fromRotationVector, identity, length, lookRotation, normalize, scale, sub, vec,
  add, cross, mul, rotate,
} from './math';
import {
  type Arms, type Bolt, type Defences, type Target, type Torpedo, createArms, destroyPlayer, rechargeShield, stepPlayerWeapons, stepShots, updateLock,
} from './combat';
import { fly, stopForBandits, updateAutopilot } from './autopilot';
import { type Carve, carveOf } from './carved';
import { dock } from './docking';
import { type Gear, type GearRefusal, createGear, isCloaking, stepGear, stepTurret } from './gear';
import { type GoodId, type Hold, pickYield } from './goods';
import { type Freighter, createFreighters, stepFreighters } from './freighters';
import type { Gun } from './guns';
import { type Train, createTrains, stepTrains } from './trains';
import { type Ring, createRings, stepRings } from './rings';
import { COMET_GRAVITY, type Comet, type Ride, createComets, stepComets, updateRide } from './comets';
import { type Derelict, createDerelicts, lying, stepDerelicts, stow } from './derelicts';
import { isSealed, stepGates, stonework } from './gates';
import { type Storm, createStorm, stepStorm } from './storms';
import { stepHeat, stepScorch } from './heat';
import { stepSlip } from './slip';
import { BEAT, type Tap, isBeating, shineOf, sizeStar, stepTap, tapOf } from './stars';
import { type Fall, HOLE_DANGER, HOLE_REACH, stepHoles, updateFall } from './holes';
import { DERELICT, DERELICT_REACH, FORTRESS, FREIGHTER_REACH, type Hull, RING_HULL, RING_REACH, STATION_HULLS, STATION_REACH } from './hulls';
import { type Mining, createMining, oreIn, stepMining } from './mining';
import type { Glut } from './market';
import type { GearId } from './parts';
import { type Level, levelWith, ownerOf } from './factions';
import { type Pilot, createPilot } from './pilot';
import { STILL_SPEED, type Tale, stepStories, talesOf } from './stories';
import { type Mine, stepMineRack, stepMines } from './mines';
import { type Crate, type Salvage, type Tractor, createTractor, stepSalvage } from './salvage';
import { type Raider, createRaiders, sendHome, stepRaiders } from './raiders';
import { createRng } from './rng';
import { stepScanner } from './scanner';
import { type Duel, type DuelRefusal, stepDuel } from './duel';
import type { Rival } from './rivals';
import { type Secret, createSecrets, stepSecrets } from './secrets';
import type { SecretDef } from './system';
import { bubbleAt } from './bubble';
import { type Prowl, dismissBandits, stepBandits } from './bandits';
import { type Swing, beginSwing, steeringDuring, stepSwing } from './swing';
import { type Controls, type ShipEvent, type ShipState, type ShipStats, type Stream, createShip, stepShip } from './ship';
import { type Shell, doorOf, shellAround } from './shell';
import { AIR_SPEED, CEILING, GRAVITY, type Ground, HARD_LANDING, createGround, skim, stormAt, turnBack } from './ground';
import { brush } from './scenery';
import { canLand } from './surface';
import type { Beast } from './beasts';
import { type Bird, NEST_HULL, NEST_REACH, createBirds, hoard, stepBirds } from './birds';
import { type Worm, createWorms, stepWorms } from './worms';
import { dragThrough, inWater, stepSeas } from './seas';
import { type Ruin, RUIN_HULLS, RUIN_REACH, createRuins, stepRuins, treasure } from './ruins';
import { type Fortress, createFortresses, stepFortresses } from './fortress';
import { collide, softenApproach, softenBores, softenCities, softenRings } from './solids';
import { type FactionDef, type FieldDef, SHELL_THICKNESS, type SystemDef, WORMHOLE_RADIUS, heatReach, isCrossroads, toVec, reflected } from './system';

export type PlaceKind = 'star' | 'planet' | 'station' | 'field' | 'wormhole' | 'cloud' | 'sphere' | 'freighter' | 'ring' | 'comet' | 'hole' | 'derelict' | 'fortress' | 'ruin' | 'nest' | 'warren' | 'train' | 'image' | 'sight';

/** Anything with a name that a pilot can find and fly to. */
export interface Place {
  id: string;
  name: string;
  description: string;
  kind: PlaceKind;
  position: Vec3;
  radius: number;
  hidden: boolean;
  /** For wormholes: the system and wormhole at the other end. */
  leadsTo: { system: string; wormhole: string } | null;
  /** For ancient gates that need a key: how far open they are, from 0 to 1. Null for every other wormhole. */
  seal: { key: string; hint: string | null; open: number } | null;
  /** For a reflection: what it is of. */
  image: { of: string; kind: 'star' | 'planet' | 'station'; /** How far out a ship's computer expects to feel its gravity. */ pull: number } | null;
  /** A planet with a surface to fly over. */
  hasLand: boolean;
  /** A field of wreckage rather than rock. */
  debris: boolean;
  charted: boolean;
  /** Somebody has told the pilot what this is, so it goes by its name before they have been there. */
  named: boolean;
  /** Found by the scanner, so it shows as a contact even if hidden. */
  detected: boolean;
  /** The warp drive cannot run within this distance. */
  gravityRadius: number;
  /** Coming this close charts the place. */
  chartRadius: number;
  /** A ship closer than this to a star burns. Zero for everything else. */
  heatRadius: number;
  /** For a cloud that is made of water. */
  water: boolean;
  /** Id of the plasma cloud or water around it, if any. */
  cloud: string | null;
  /** Its exact shape, for places a ship can fly around closely or into. */
  hull: Hull | null;
  orientation: Quat;
  /** Only cargo ships and comets move. */
  velocity: Vec3;
  /** The wall and doors of a hollow place. */
  shell: Shell | null;
  /** The shape of something solid that is not simply round, or that has ways through it. */
  carve: Carve | null;
  /** Id of the hollow place around it, if any. Nothing in there shows from outside. */
  enclosure: string | null;
}

export interface Rock {
  position: Vec3;
  radius: number;
  orientation: Quat;
  /** Which of the rock shapes to draw. */
  variant: number;
  good: GoodId;
  /** Units left to mine. */
  ore: number;
  /** World time at which a mined-out rock can be mined again. */
  renewsAt: number;
}

export type WorldEvent =
  | { type: 'ship'; event: ShipEvent; gravitySource: Place | null }
  | { type: 'charted'; place: Place }
  /** One of the great things on a planet, seen for the first time: how many that makes, and what it was worth. */
  | { type: 'sight'; place: Place; seen: number; total: number; credits: number }
  /** The weather at the edge of the land is turning the ship back. */
  | { type: 'edge' }
  | { type: 'wormhole'; place: Place }
  | { type: 'cloud'; place: Place; inside: boolean }
  | { type: 'scan'; nearby: Place[]; ships: Raider[]; revealed: Place[]; faintNear: Place | null }
  | { type: 'shot'; weapon: 'laser' | 'torpedo'; from: 'player' | 'raider' | 'ring'; position: Vec3 }
  | { type: 'autopilot'; status: 'engaged' | 'arrived' | 'off' | 'lost' | 'stopped'; place: Place }
  | { type: 'bubble'; place: Place; inside: boolean }
  /** A shot has burnt out on the bubble round a wormhole. */
  | { type: 'fizzled'; position: Vec3 }
  | { type: 'debris'; place: Place; inside: boolean }
  | { type: 'sphere'; place: Place; inside: boolean }
  | { type: 'comet'; place: Place; inside: boolean }
  | { type: 'hole'; place: Place; inside: boolean }
  | { type: 'swallowed'; place: Place }
  | { type: 'storm'; phase: Storm['phase'] }
  | { type: 'gate'; place: Place; phase: 'sealed' | 'opening' | 'open' }
  | { type: 'fortress'; place: Place; phase: 'firing' | 'charging' | 'fired' | 'mast' | 'open' | 'breaking' | 'gone'; left: number }
  /** `log` is what the ship's log says, at the moment it is found. */
  | { type: 'derelict'; place: Place; phase: 'entered' | 'awake' | 'quiet' | 'log'; log: string | null }
  /** `awake` of its `total` stones are awake. `words` are what the wall says, once they have been found. */
  | { type: 'ruin'; place: Place; phase: 'near' | 'stone' | 'quiet' | 'opening' | 'open' | 'entered' | 'words'; awake: number; total: number; words: string | null }
  | { type: 'beast'; beast: Beast; phase: 'seen' | 'strike' | 'caught' | 'swallowed' | 'spat-out' | 'lost' | 'driven-off' }
  /** The ship is flying into the air of a planet it can land on, or back out into space. */
  | { type: 'atmosphere'; place: Place }
  | { type: 'skyward' }
  | { type: 'crashed' }
  | { type: 'rock-eaten'; field: Place; rock: Rock }
  | { type: 'collected'; good: GoodId; count: number }
  | { type: 'mined-out' }
  | { type: 'heat' }
  | { type: 'lamp'; on: boolean }
  | { type: 'docked'; place: Place }
  /** `got` lists what the pilot was given, in words. `task` is what to do next. */
  /** Somebody has pointed out where something is. */
  | { type: 'lead'; place: Place }
  /** Time for the next part of a breath, or for the pilot to open their eyes. */
  | { type: 'breath'; part: 'in' | 'hold' | 'out' | 'rest' | 'over' }
  | { type: 'story'; phase: 'begun' | 'step' | 'over' | 'given'; name: string; task: string | null; got: string[] }
  /** A faction has changed its mind about the pilot. */
  | { type: 'standing'; faction: FactionDef; level: Level; better: boolean }
  /** Two factions have changed their minds about each other. */
  | { type: 'relation'; between: [FactionDef, FactionDef]; level: Level; better: boolean }
  | { type: 'unwelcome'; faction: FactionDef; fine: number }
  | { type: 'provoked'; faction: FactionDef }
  | { type: 'dock-refused'; reason: 'speed' | 'range' | 'outside' }
  | { type: 'gear'; id: GearId; phase: 'ready' | 'engaging' | 'active' | 'cooling' }
  | { type: 'gear-refused'; id: GearId; reason: GearRefusal }
  | { type: 'turret'; on: boolean }
  | { type: 'salvaged'; contents: Salvage }
  | { type: 'mine-dropped'; from: 'player' | 'raider'; position: Vec3 }
  | { type: 'no-mines' }
  | { type: 'hold-full' }
  | { type: 'weapons-locked'; by: 'warp' | 'shield' | 'bubble' }
  | { type: 'no-torpedoes' }
  | { type: 'hit'; layer: 'shield' | 'hull'; onPlayer: boolean; position: Vec3; velocity: Vec3 }
  | { type: 'explosion'; position: Vec3; velocity: Vec3; size: number }
  | { type: 'under-attack'; raider: Raider }
  /** Bandits have come out of nowhere. */
  | { type: 'bandits'; count: number }
  /** What happens between two pilots. `mine` and `theirs` count the companions left, and `ours` says whose was shot down. */
  | { type: 'duel'; phase: 'met' | 'challenged' | 'begun' | 'down' | 'won' | 'lost' | 'retreated' | 'fled'; rival: Rival; mine: number; theirs: number; ours?: boolean }
  | { type: 'duel-refused'; reason: DuelRefusal }
  /** The loser has to leave this system, and may come back to that one. */
  | { type: 'banished' }
  | { type: 'pardoned'; system: string }
  /** Something hidden is about, and `strength` goes from 0 to 1 as the ship gets closer to it. */
  | { type: 'ping'; strength: number }
  /** The ship touched something that burns. */
  | { type: 'scorched'; place: Place }
  | { type: 'secret'; secret: SecretDef; got: string[] }
  /** The warp drive has been knocked out, or is working again. */
  | { type: 'jammed'; on: boolean }
  | { type: 'lock-broken' }
  /** `bounty` is what the pilot was paid. Null if somebody else did it. */
  | { type: 'raider-destroyed'; raider: Raider; bounty: number | null }
  | { type: 'gun-destroyed'; gun: Gun; left: number }
  /** Reflections that have been seen for what they are. */
  | { type: 'image'; places: Place[]; ships: number }
  | { type: 'shatter'; position: Vec3; velocity: Vec3 }
  | { type: 'whale-song'; position: Vec3; velocity: Vec3; first: boolean }
  /** Time is about to get away for a few seconds, or has just started to. */
  | { type: 'slip'; phase: 'soon' | 'now' }
  /** A star that is being drained has started to change size. */
  | { type: 'tap'; growing: boolean }
  /** A living star has just beaten. */
  | { type: 'heartbeat' }
  | { type: 'train'; place: Place; phase: 'noticed' | 'parcel' }
  | { type: 'freighter'; place: Place; phase: 'firing' | 'disabled' | 'open' }
  | { type: 'ring'; place: Place; phase: 'firing' | 'dark' | 'defending' }
  | { type: 'player-destroyed' }
  | { type: 'relaunched' };

export interface World {
  def: SystemDef;
  stats: ShipStats;
  ship: ShipState;
  places: Place[];
  /** Rocks by field id. Positions are relative to the centre of the field. */
  rocks: Map<string, Rock[]>;
  /** What is currently holding the warp drive down, if anything. */
  gravitySource: Place | null;
  insideWormhole: Place | null;
  /** The sealed gate the pilot has been turned away from, until they leave. */
  refusedBy: Place | null;
  /** True once a whale has been heard. */
  metWhale: boolean;
  /** The plasma cloud the player is hiding in, or the water. */
  cloud: Place | null;
  /** The wormhole whose bubble the player is safe in. */
  bubble: Place | null;
  /** The debris field the player is stuck in. */
  debris: Place | null;
  /** The hollow place the player is inside. */
  sphere: Place | null;
  /** How hard a star is burning the player, 0 to 1. */
  heat: number;
  /** Where the autopilot is heading, while it is on. */
  autopilot: Place | null;
  /** Set when the autopilot should go into a wormhole or down to a planet, rather than stop outside. */
  flyInto: boolean;
  /** The station whose protection the player is under. It also repairs and rearms the ship. */
  haven: Place | null;
  /** The station the ship is docked at. Nothing moves meanwhile. */
  docked: Place | null;
  /** The fine a station has just asked for. */
  fineOffered: { faction: string; at: number } | null;
  /** Seconds the player has spent in this system. */
  time: number;
  /** How brightly the star is burning, from 0 to 1. */
  shine: number;
  /** For a star that is being drained: how much of it is left, and what it is on its way to. */
  tap: Tap | null;
  /** For a star that is blowing up: its shape before time slips, and how much bigger it is now. */
  still: Carve | null;
  swell: number;
  tapTo: number;
  /** Time played, across all systems, when the player last left this one. */
  leftAt: number | null;
  random: () => number;
  scanCooldown: number;
  defences: Defences;
  arms: Arms;
  /** The player's money, parts and equipment. Shared by every system. */
  pilot: Pilot;
  network: SystemDef[];
  /** Every story there is to be part of. */
  tales: Tale[];
  /** Seconds the player has kept still for. */
  stillness: number;
  gear: Gear;
  glut: Glut;
  hold: Hold;
  mining: Mining;
  tractor: Tractor;
  crates: Crate[];
  mines: Mine[];
  /** What the player's weapons are tracking. */
  lock: Target | null;
  raiders: Raider[];
  /** Seconds until burning walls can hurt again. */
  scorchedFor: number;
  /** Things that nothing but their signal gives away. */
  secrets: Secret[];
  /** How strong the signal of the nearest one is, from 0 to 1. */
  signal: number;
  pingIn: number;
  /** Another pilot to meet here, and to fight. Null where there never is one. */
  duel: Duel | null;
  /** Decides when bandits strike. Null where there are none. */
  prowl: Prowl | null;
  /** Seconds left until the warp drive works again. */
  jammed: number;
  /** Factions from other systems with ships here at the moment. */
  guests: FactionDef[];
  freighters: Freighter[];
  trains: Train[];
  derelicts: Derelict[];
  fortresses: Fortress[];
  ruins: Ruin[];
  birds: Bird[];
  worms: Worm[];
  /** The land below, on the surface of a planet. */
  ground: Ground | null;
  /** Seconds until it is worth saying again that the weather is in the way. */
  turnedBack: number;
  /** The planet whose air the ship is in. */
  entering: Place | null;
  /** The worm the player is inside. */
  swallowedBy: Worm | null;
  rings: Ring[];
  comets: Comet[];
  /** The comet whose gas is carrying the player along. */
  ride: Ride | null;
  storm: Storm | null;
  /** The black hole pulling at the player. */
  fall: Fall | null;
  /** Seconds the player has been thrusting away from their course. */
  evadingFor: number;
  /** Set while the ship turns itself to face an enemy. */
  swing: Swing | null;
  /** Which way they have been going lately. */
  course: Vec3;
  bolts: Bolt[];
  torpedoes: Torpedo[];
  /** Counts down to a fresh ship after the player is destroyed. Zero while flying. */
  relaunchIn: number;
  torpedoRestock: number;
}

/** Warp ends this far short of a star's heat. */
const STAR_MARGIN = 3000;
/** However big a planet is, its gravity reaches no further than this above the surface, so leaving never drags. */
const MOST_GRAVITY = 3500;
/** Ships flying this close to a planet with a surface are on their way down to it. */
export const ENTRY_HEIGHT = 400;
const REPAIR_RATE = 10;
const RESTOCK_TIME = 1.5;
export const ROCK_VARIANTS = 4;
/** How close you must come to stumble on something hidden in a plasma cloud. */
const SIGHT_IN_CLOUD = 1000;

/** `network` is every system there is, for stories that lead from one to another. */
export const createWorld = (def: SystemDef, stats: ShipStats, pilot = createPilot(), network: SystemDef[] = [def]): World => {
  const ground = def.ground ? createGround(def.ground) : null;
  const places: Place[] = [
    ...(def.ground ? [] : [def.star.look === 'dead' || def.star.look === 'burst' ? { ...place('star', def.star, def.star.radius, 1500, 20_000), carve: carveOf(def.star) } : sun(def.star, 20_000)]),
    ...def.planets.map((p) => ({ ...place('planet', p, p.radius, Math.min(MOST_GRAVITY, 1500 + p.radius * 0.45), 10_000), hasLand: canLand(p), carve: carveOf(p) })),
    ...def.spheres.flatMap((s) => [
      {
        ...place('sphere', s, s.radius, 3000, 12_000),
        shell: { inner: s.radius - SHELL_THICKNESS, doors: s.doors.map((d) => doorOf(d.towards, d.radius)) },
      },
      ...(s.core ? [sun({ ...s.core, position: s.position }, heatReach(s.core.radius) + 1500)] : []),
    ]),
    ...def.warrens.map((w) => ({ ...place('warren', w, w.radius, 1500, 12_000), carve: carveOf(w) })),
    ...def.stations.map((s) => ({
      ...place('station', s, STATION_REACH[s.design], 1000, 2500),
      hull: STATION_HULLS[s.design],
      orientation: fromRotationVector(vec(0, (s.turned * Math.PI) / 180, 0)),
    })),
    ...def.fields.map((f) => (f.kind === 'debris'
      ? { ...place('field', f, f.radius, 0, 1000), debris: true }
      : place('field', f, f.radius, 1200, 2000))),
    ...def.wormholes.map((w) => ({ ...place('wormhole', w, WORMHOLE_RADIUS, 1200, 9000), hidden: w.hidden, charted: !w.hidden && isCrossroads(def), leadsTo: w.leadsTo ?? null, ...stonework(def, w, pilot) })),
    // The plasma itself stops the warp drive, so its reach is the cloud and no more.
    ...def.clouds.map((c) => ({ ...place('cloud', c, c.radius, 0, 1500), water: c.made === 'water' })),
    // Rings hold no gravity, so ships can pass through them in warp.
    ...def.rings.map((r) => ({
      ...place('ring', r, RING_REACH, 0, 4000), gravityRadius: 0, hull: RING_HULL, orientation: lookRotation(vec(...r.towards)),
    })),
    // Its mass holds the warp drive down well outside the reach of its guns.
    ...def.comets.map((c) => place('comet', c, c.radius, COMET_GRAVITY, 14_000)),
    ...def.holes.map((x) => ({
      ...place('hole', x, x.radius, x.radius * (HOLE_REACH - 1), 25_000), heatRadius: x.radius * HOLE_DANGER,
      orientation: lookRotation(vec(...x.tilt)),
    })),
    ...def.derelicts.map((d) => ({ ...place('derelict', d, DERELICT_REACH, 1200, 5000), hull: DERELICT, orientation: lying(d) })),
    ...def.fortresses.map((f) => ({
      ...place('fortress', f, FORTRESS.radius, 3000, 12_000), orientation: fromRotationVector(vec(0, (f.turned * Math.PI) / 180, 0)),
    })),
    ...def.ruins.map((r) => ({
      ...place('ruin', r, RUIN_REACH, 1200, 9000), hull: RUIN_HULLS[r.design].shut, orientation: fromRotationVector(vec(0, (r.turned * Math.PI) / 180, 0)),
    })),
    // Its hull faces up.
    ...def.birds.map((b) => ({ ...place('nest', b, NEST_REACH, 2000, 7000), hull: NEST_HULL, orientation: lookRotation(vec(0, 1, 0)) })),
    ...def.trains.map((t) => place('train', t, 190, 900, 6000)),
    // Nothing is there, so it has no gravity either. Those who know that need no scanner.
    ...def.images.map((i) => {
      const { kind, name, radius } = reflected(def, i)!;
      const description = `It looks just like ${name}. There is nothing there.`;
      return { ...place('image', { ...i, name: `Reflection of ${name}`, description }, radius, 0, 150), gravityRadius: 0, image: { of: i.of, kind, pull: 0 } };
    }),
    // Its middle is half way up.
    ...(ground?.sights ?? []).map((s) => ({ ...place('sight', { ...s, position: [s.x, s.floor + s.tall / 2, s.z] }, Math.max(s.radius, s.tall / 2), 0, 700), gravityRadius: 0 })),
    ...def.freighters.map((f) => place('freighter', { ...f, position: f.route[0]! }, FREIGHTER_REACH, 2400, 5000)),
  ];
  for (const { image } of places) if (image) image.pull = places.find((p) => p.id === image.of)!.gravityRadius;
  const random = createRng(def.sky.seed);
  const comets = createComets(def, places);
  const derelicts = createDerelicts(def, places);
  const ruins = createRuins(def, places, pilot.taken);
  for (const p of places) {
    if (!p.shell) p.enclosure = shellAround(places, p.position)?.id ?? null;
    const around = places.find((c) => c.kind === 'cloud' && c !== p && distance(c.position, p.position) < c.radius);
    if (!around) continue;
    p.cloud = around.id;
    if (p.hidden) p.chartRadius = p.radius + SIGHT_IN_CLOUD;
  }
  const tap = def.ground ? null : tapOf(def, pilot.stories);
  if (tap) sizeStar(places[0]!, def.star.radius * tap.left, STAR_MARGIN);
  return {
    def,
    stats,
    ship: launchShip(def, places, stats),
    places,
    rocks: new Map(def.fields.map((f) => [f.id, scatterRocks(f)])),
    gravitySource: null,
    insideWormhole: null,
    refusedBy: null,
    cloud: null,
    metWhale: false,
    bubble: null,
    debris: null,
    sphere: null,
    heat: 0,
    autopilot: null,
    flyInto: false,
    haven: null,
    docked: null,
    fineOffered: null,
    time: 0,
    shine: shineOf(def.star, 0),
    tap,
    still: def.ground ? null : carveOf(def.star),
    swell: 1,
    tapTo: tap?.left ?? 1,
    leftAt: null,
    random,
    scanCooldown: 0,
    defences: { shield: stats.shield, hull: stats.hull, sinceHit: 0 },
    arms: createArms(stats),
    pilot,
    network,
    tales: talesOf(network),
    stillness: 0,
    gear: createGear(),
    scorchedFor: 0,
    glut: new Map(),
    hold: {},
    mining: createMining(),
    tractor: createTractor(),
    crates: [...derelicts.flatMap((d) => stow(d, pilot.taken)), ...ruins.flatMap((r) => treasure(r, pilot.taken)), ...def.birds.flatMap((b) => hoard(b, places.find((p) => p.id === b.id)!, pilot.taken))],
    mines: [],
    lock: null,
    raiders: createRaiders(def),
    duel: null,
    prowl: null,
    jammed: 0,
    guests: [],
    freighters: createFreighters(def, places),
    trains: createTrains(def, places),
    derelicts,
    ruins,
    birds: createBirds(def, places),
    worms: createWorms(def, places),
    secrets: createSecrets(def, pilot.taken),
    signal: 0,
    pingIn: 0,
    ground,
    turnedBack: 0,
    entering: null,
    swallowedBy: null,
    fortresses: createFortresses(def, places, pilot.taken),
    rings: createRings(def, places),
    comets,
    ride: null,
    storm: createStorm({ def, random }),
    fall: null,
    evadingFor: 0,
    swing: null,
    course: vec(),
    bolts: [],
    torpedoes: [],
    relaunchIn: 0,
    torpedoRestock: 0,
  };
};

export const launchShip = (def: SystemDef, places: Place[], stats: ShipStats): ShipState => {
  const spawn = toVec(def.spawn.position);
  // On a planet with nothing standing on it, that is the sun, which is no place there.
  const facing = places.find((p) => p.id === def.spawn.facing)?.position ?? { ...toVec(def.star.position), y: spawn.y };
  return createShip(spawn, lookRotation(sub(facing, spawn)), stats);
};

const place = (
  kind: PlaceKind,
  source: { id: string; name: string; description: string; position: [number, number, number] },
  radius: number,
  gravityMargin: number,
  chartMargin: number,
): Place => ({
  id: source.id,
  name: source.name,
  description: source.description,
  kind,
  position: toVec(source.position),
  radius,
  hidden: false,
  leadsTo: null,
  seal: null,
  debris: false,
  charted: false,
  named: false,
  detected: false,
  cloud: null,
  hull: null,
  orientation: identity(),
  velocity: vec(),
  shell: null,
  carve: null,
  enclosure: null,
  water: false,
  image: null,
  hasLand: false,
  heatRadius: 0,
  gravityRadius: radius + gravityMargin,
  chartRadius: radius + chartMargin,
});

/** Turns the star up or down, and says so when somebody has worked the switch. */
const stepShine = (world: World, dt: number, events: WorldEvent[]): void => {
  const { look } = world.def.star;
  if (isBeating(world.def.star) && !world.ground && Math.floor(world.time / BEAT) !== Math.floor((world.time - dt) / BEAT)) events.push({ type: 'heartbeat' });
  const before = world.shine;
  stepTap(world, dt, STAR_MARGIN, events);
  stepSlip(world, dt, events);
  world.shine = shineOf(world.def.star, world.time) * (world.tap ? 0.25 + 0.75 * world.tap.left : 1);
  if (look === 'lamp' && (before > 0.5) !== (world.shine > 0.5)) events.push({ type: 'lamp', on: world.shine > 0.5 });
};

const sun = (star: Parameters<typeof place>[1] & { radius: number }, chartMargin: number): Place => ({
  ...place('star', star, star.radius, heatReach(star.radius) + STAR_MARGIN, chartMargin),
  heatRadius: star.radius + heatReach(star.radius),
});

/** Places the pilot knows about: everything except hidden places, those inside a sphere, and debris, until found. */
export const knownPlaces = (world: World): Place[] =>
  world.places.filter((p) => (p.image ? !p.charted : p.charted || p.detected || !(p.hidden || p.debris || p.enclosure)));

/** The known place whose gravity will end the warp within this many seconds on the current course, if any. */
export const gravityAhead = (world: World, seconds: number): Place | null => {
  const { ship } = world;
  const speed = length(ship.velocity);
  if (ship.drive !== 'warp' || speed === 0) return null;
  const course = scale(ship.velocity, 1 / speed);
  let nearest: Place | null = null;
  let soonest = speed * seconds;
  for (const p of knownPlaces(world)) {
    const offset = sub(p.position, ship.position);
    const along = dot(offset, course);
    const missSquared = dot(offset, offset) - along * along;
    const reachSquared = p.gravityRadius ** 2 - missSquared;
    if (reachSquared <= 0) continue;
    const entry = along - Math.sqrt(reachSquared);
    if (entry > 0 && entry < soonest) {
      soonest = entry;
      nearest = p;
    }
  }
  return nearest;
};

export const stepWorld = (world: World, controls: Controls, dt: number): WorldEvent[] => {
  const events: WorldEvent[] = [];
  if (world.docked) return events;
  world.time += dt;
  world.pilot.clock += dt;
  // Before the ship moves, so that riding along keeps exact pace.
  stepComets(world, dt);
  if (world.relaunchIn > 0) {
    world.relaunchIn -= dt;
    stepSalvage(world, null, dt, events);
    if (world.relaunchIn <= 0) relaunch(world, events);
  } else {
    stepPlayer(world, controls, dt, events);
  }
  stepTrains(world, dt, events);
  stepFreighters(world, dt, events);
  stepRings(world, dt, events);
  stepDerelicts(world, dt, events);
  stepFortresses(world, dt, events);
  stepRuins(world, dt, events);
  stepBirds(world, dt, events);
  stepSeas(world, dt, events);
  stepWorms(world, dt, events);
  stepGates(world, dt, events);
  stepRaiders(world, dt, events);
  stopForBandits(world, events);
  stepBandits(world, dt, events);
  stepDuel(world, controls, dt, events);
  stepShots(world, dt, events);
  stepMines(world, dt, events);
  stepShine(world, dt, events);
  stepHeat(world, dt, events);
  stepScorch(world, dt, events);
  stepHoles(world, dt, events);
  stepStorm(world, dt, events);
  updateLock(world, controls.nextLock);
  if (controls.nextLock) beginSwing(world);
  stepSecrets(world, dt, events);
  world.stillness = world.relaunchIn <= 0 && length(world.ship.velocity) < STILL_SPEED ? world.stillness + dt : 0;
  stepStories(world, events, dt);
  return events;
};

const streamOf = ({ ride, fall, ground }: World): Stream | undefined =>
  ground ? { velocity: vec(), grip: 0, pull: vec(0, -GRAVITY, 0) } : ride ? { velocity: scale(ride.velocity, ride.strength), grip: ride.strength } : fall ? { velocity: fall.velocity, grip: 0, pull: fall.pull } : undefined;

const stepPlayer = (world: World, pilot: Controls, dt: number, events: WorldEvent[]): void => {
  const { ship } = world;
  const within = (p: Place): boolean => distance(p.position, ship.position) < p.gravityRadius;
  world.gravitySource = world.places.find(within) ?? null;
  world.haven = world.places.find((p) => p.kind === 'station' && within(p)) ?? null;

  const cloud = world.places.find((p) => p.kind === 'cloud' && within(p)) ?? null;
  if (cloud !== world.cloud) {
    const place = (cloud ?? world.cloud)!;
    world.cloud = cloud;
    events.push({ type: 'cloud', place, inside: cloud !== null });
  }

  const bubble = bubbleAt(world, ship.position);
  if (bubble !== world.bubble) {
    const place = (bubble ?? world.bubble)!;
    world.bubble = bubble;
    events.push({ type: 'bubble', place, inside: bubble !== null });
  }

  const debris = world.places.find((p) => p.debris && within(p)) ?? null;
  if (debris !== world.debris) {
    const place = (debris ?? world.debris)!;
    world.debris = debris;
    events.push({ type: 'debris', place, inside: debris !== null });
  }

  const sphere = shellAround(world.places, ship.position);
  if (sphere !== world.sphere) {
    const place = (sphere ?? world.sphere)!;
    world.sphere = sphere;
    if (sphere) for (const p of world.places) if (p.enclosure === sphere.id && !p.hidden) p.detected = true;
    events.push({ type: 'sphere', place, inside: sphere !== null });
  }

  updateRide(world, events);
  updateFall(world, events);
  updateAutopilot(world, pilot, events);
  const controls = stepGear(world, world.autopilot ? fly(world, world.autopilot, pilot, events) : steeringDuring(world, pilot), dt, events);
  const warping = ship.drive !== 'normal';
  for (const event of stepShip(ship, controls, world.ground ? inAir(world.stats) : world.cloud?.water ? inWater(world.stats) : world.stats, (world.gravitySource !== null || world.jammed > 0) && !world.ground, dt, world.debris || world.swallowedBy ? 'debris' : isCloaking(world) ? 'adrift' : null, streamOf(world))) {
    events.push({ type: 'ship', event, gravitySource: world.gravitySource });
  }
  // Knocked out of warp with nothing in the way, there is no reason to slow right down.
  if (world.jammed > 0 && warping && ship.drive === 'normal' && !world.gravitySource) ship.throttle = 1;
  stepSwing(world, dt);
  dragThrough(world, dt);
  if (ship.drive !== 'warp') softenApproach(world, ship);
  softenRings(world, ship);
  softenBores(world, ship);
  softenCities(world, ship);
  if (world.ground) {
    turnBack(ship);
    world.turnedBack = Math.max(0, world.turnedBack - dt);
    if (stormAt(ship.position) > 0 && world.turnedBack === 0 && ship.drive !== 'warp') {
      world.turnedBack = 20;
      events.push({ type: 'edge' });
    }
    meetGround(world, world.ground, events);
  }
  if (!world.swallowedBy) collide(world, ship);
  stepPlayerWeapons(world, controls, dt, events);
  stepTurret(world, dt, events);
  stepMineRack(world, controls, dt, events);
  stepSalvage(world, controls, dt, events);
  stepMining(world, controls, dt, events);
  stepScanner(world, controls.scan, dt, events);
  rechargeShield(world.defences, world.stats, dt);
  if (world.haven) {
    const owner = ownerOf(world, world.haven.id);
    if (!owner || levelWith(world, owner) !== 'hostile') service(world, dt);
  }
  if (controls.dock) dock(world, events);

  for (const p of world.places) {
    const walled = p.enclosure !== null && p.enclosure !== world.sphere?.id;
    if (!p.charted && !walled && distance(p.position, ship.position) < p.chartRadius) {
      p.charted = true;
      events.push(p.image ? { type: 'image', places: [p], ships: 0 } : p.kind === 'sight' ? admire(world, p) : { type: 'charted', place: p });
    }
  }

  const wormhole =
    world.places.find(
      (p) => p.kind === 'wormhole' && !isSealed(p) && distance(p.position, ship.position) < p.radius,
    ) ?? null;
  if (wormhole && wormhole !== world.insideWormhole) events.push({ type: 'wormhole', place: wormhole });
  world.insideWormhole = wormhole;

  const air = world.places.find((p) => {
    const offset = sub(p.position, ship.position);
    return p.hasLand && length(offset) < p.radius + ENTRY_HEIGHT && dot(offset, ship.velocity) > 0;
  }) ?? null;
  if (air && air !== world.entering && world.relaunchIn <= 0) events.push({ type: 'atmosphere', place: air });
  world.entering = air;
};

/** What it is worth to see one of the sights of a planet, and to have seen them all. */
const [SIGHT_PRIZE, TOUR_PRIZE] = [100, 900];

/** Pays for seeing something for the first time ever, however often a pilot starts again with empty charts. */
const admire = ({ pilot, places, def }: World, place: Place): WorldEvent => {
  const mark = (p: Place): string => `sight:${def.id}/${p.id}`;
  const all = places.filter((p) => p.kind === 'sight');
  const isNew = !pilot.taken.includes(mark(place));
  if (isNew) pilot.taken.push(mark(place));
  const seen = all.filter((p) => pilot.taken.includes(mark(p))).length;
  const credits = isNew ? SIGHT_PRIZE + (seen === all.length ? TOUR_PRIZE : 0) : 0;
  pilot.credits += credits;
  return { type: 'sight', place, seen, total: all.length, credits };
};

/** The same ship, held back by air. */
const inAir = (stats: ShipStats): ShipStats => ({ ...stats, maxSpeed: stats.maxSpeed * AIR_SPEED, thrusterSpeed: stats.thrusterSpeed * AIR_SPEED });

/** Under power a ship skims over the land and slides off rocks. Falling on to them is another matter. Up high enough, or at warp, is the way out. */
const meetGround = (world: World, ground: Ground, events: WorldEvent[]): void => {
  const { ship } = world;
  const impact = Math.max(brush(ground, ship), skim(ground, ship));
  if ((ship.engineCut || isCloaking(world)) && impact > HARD_LANDING) {
    events.push({ type: 'crashed' });
    destroyPlayer(world, events);
  } else if (ship.drive === 'warp' || ship.position.y > CEILING) events.push({ type: 'skyward' });
};

/** Stations patch up and rearm any ship that stays close. */
const service = (world: World, dt: number): void => {
  const { defences, arms, stats } = world;
  defences.hull = Math.min(stats.hull, defences.hull + REPAIR_RATE * dt);
  if (arms.torpedoes >= stats.torpedo.capacity) {
    world.torpedoRestock = 0;
    return;
  }
  world.torpedoRestock += dt;
  if (world.torpedoRestock >= RESTOCK_TIME) {
    world.torpedoRestock = 0;
    arms.torpedoes += 1;
  }
};

const relaunch = (world: World, events: WorldEvent[]): void => {
  world.relaunchIn = 0;
  world.autopilot = null;
  world.ship = launchShip(world.def, world.places, world.stats);
  world.defences = { shield: world.stats.shield, hull: world.stats.hull, sinceHit: 0 };
  world.arms = createArms(world.stats);
  // Losing a duel costs the companions and nothing else.
  if (world.duel?.stage !== 'lost') world.hold = {};
  world.gear = createGear();
  world.lock = null;
  world.bolts = [];
  world.torpedoes = [];
  world.mines = [];
  world.jammed = 0;
  dismissBandits(world);
  for (const raider of world.raiders) if (raider.alive) sendHome(raider);
  events.push({ type: 'relaunched' });
};

const DEFAULT_YIELDS: Record<FieldDef['kind'], GoodId[]> = {
  rock: ['iron', 'silicates'],
  debris: ['scrap', 'scrap', 'alloys', 'relics'],
  hulks: ['scrap', 'alloys', 'electronics', 'relics'],
  teeth: ['silicates', 'crystals'],
};

/** How far apart the middles of the pieces of a hulk are, for a piece of size 1. */
export const HULK_STEP = 1.8;

/** Dead warships: bow, two lengths of hull and stern in a line, unless the battle broke them in two. */
const scatterHulks = (field: FieldDef): Rock[] => {
  const rng = createRng(field.seed);
  const [min, max] = field.rockSize;
  const ships = Math.floor(field.count / ROCK_VARIANTS);
  const taken: { at: Vec3; long: number }[] = [];
  return Array.from({ length: ships }, (): Rock[] => {
    const radius = min + (max - min) * rng() ** 2.2;
    const long = radius * HULK_STEP * 2.6;
    let at = vec();
    // Ships drift, but not through each other. The great ones came first and lie near the middle.
    for (let tries = 0; tries < 12; tries++) {
      const direction = normalize(vec(rng() - 0.5, rng() - 0.5, rng() - 0.5));
      const spread = scale(direction, (field.radius - long) * Math.cbrt(rng()));
      at = vec(spread.x, spread.y * 0.45, spread.z);
      if (taken.every((t) => distance(t.at, at) > t.long + long + 60)) break;
    }
    taken.push({ at, long });
    const orientation = fromRotationVector(vec((rng() - 0.5) * 1.1, rng() * 6, (rng() - 0.5) * 1.6));
    const broken = rng() < 0.4;
    const kink = fromRotationVector(vec((rng() - 0.5) * 0.9, (rng() - 0.5) * 0.9, (rng() - 0.5) * 0.7));
    return Array.from({ length: ROCK_VARIANTS }, (_, variant) => {
      const behind = broken && variant > 1;
      const turned = behind ? mul(orientation, kink) : orientation;
      const joint = add(at, rotate(orientation, vec(0, 0, behind ? -radius * 1.3 : 0)));
      return {
        position: add(joint, rotate(turned, vec(0, 0, (1.5 - variant) * HULK_STEP * radius))),
        radius, orientation: turned, variant,
        good: pickYield(field.yields ?? DEFAULT_YIELDS.hulks, rng()), ore: oreIn(radius), renewsAt: 0,
      };
    });
  }).flat();
};

/** The four pieces of a tooth, from the gum to the tip: how wide each is, and how far along its middle is, for a tooth of size 1. */
export const TOOTH = [{ wide: 1, at: 0 }, { wide: 0.9, at: 1.15 }, { wide: 0.68, at: 2.15 }, { wide: 0.38, at: 2.9 }] as const;

/** Two rows round an open mouth that faces the middle of the system, with room to fly between them. */
const growTeeth = (field: FieldDef): Rock[] => {
  const rng = createRng(field.seed);
  const [min, max] = field.rockSize;
  const count = Math.floor(field.count / ROCK_VARIANTS);
  const [x, , z] = field.position;
  const out = Math.hypot(x, z) < 1 ? vec(0, 0, 1) : normalize(vec(-x, 0, -z));
  const side = cross(vec(0, 1, 0), out);
  return Array.from({ length: count }, (_, i): Rock[] => {
    const upper = i % 2 === 0;
    const row = Math.ceil(count / 2);
    const along = ((Math.floor(i / 2) + 0.5) / row) * 2 - 1;
    // Wider than it is tall, with the longest teeth a little way out from the middle.
    const angle = along * 1.25;
    const fang = Math.exp(-(((Math.abs(along) - 0.36) / 0.1) ** 2));
    const radius = (min + (max - min) * (0.35 + 0.65 * fang)) * (0.92 + rng() * 0.16);
    const up = upper ? 1 : -1;
    const [across, high] = [Math.sin(angle) * field.radius * 0.86, Math.cos(angle) * field.radius * 0.62 * up];
    const root = add(add(scale(side, across), vec(0, high, 0)), scale(out, (upper ? 90 : -60) - Math.abs(along) * field.radius * 0.1));
    // Pointing at the other row, and a little inwards.
    const way = normalize(add(add(scale(side, -across * 0.3), vec(0, -high, 0)), scale(out, (rng() - 0.3) * radius * 1.4)));
    const orientation = lookRotation(way);
    return TOOTH.map(({ wide, at }, variant) => ({
      position: add(root, scale(way, at * radius)), radius: radius * wide, orientation, variant,
      good: pickYield(field.yields ?? DEFAULT_YIELDS.teeth, rng()), ore: oreIn(radius), renewsAt: 0,
    }));
  }).flat();
};

const scatterRocks = (field: FieldDef): Rock[] => {
  if (field.kind === 'hulks') return scatterHulks(field);
  if (field.kind === 'teeth') return growTeeth(field);
  const rng = createRng(field.seed);
  // A stream of its own, so changing what a field is made of never moves its rocks.
  const oreRng = createRng(field.seed + 1);
  const [min, max] = field.rockSize;
  return Array.from({ length: field.count }, () => {
    const direction = normalize(vec(rng() - 0.5, rng() - 0.5, rng() - 0.5));
    const spread = scale(direction, field.radius * Math.cbrt(rng()));
    // Cubed, so small rocks are common and huge ones are landmarks.
    const radius = min + (max - min) * rng() ** 3;
    return {
      // Flattened into a thick disc, which reads better than a ball and is easier to fly around.
      position: vec(spread.x, spread.y * 0.35, spread.z),
      radius,
      orientation: fromRotationVector(vec(rng() * 6, rng() * 6, rng() * 6)),
      variant: Math.floor(rng() * ROCK_VARIANTS),
      good: pickYield(field.yields ?? DEFAULT_YIELDS[field.kind], oreRng()),
      ore: oreIn(radius),
      renewsAt: 0,
    };
  });
};
