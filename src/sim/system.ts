import { z } from 'zod';
import { FINERY_IDS, PRIZE_IDS } from './parts';
import { GOOD_IDS } from './goods';
import { hasDirection, orbitPoint, orbitSamples } from './comets';
import { HOLE_REACH } from './holes';
import { carvingsIn, isReachable } from './carved';
import { DERELICT_REACH, FORTRESS, FREIGHTER_REACH, RING_REACH, STATION_DESIGNS, STATION_REACH } from './hulls';
import { NEST_REACH, TERRITORY } from './birds';
import { FIGURES } from './figures';
import { EDGE, type GroundDef } from './ground';
import { canLand, surfaceOf } from './surface';
import { conversation, person, readRef, story, storyProblems } from './story-file';
import { RUIN_DESIGNS, RUIN_REACH } from './ruins';
import { THEMES } from './themes';
import { WHALE_SPEED, whaleAt } from './seas';
import { type Vec3, add, distance, normalize, scale, sub, vec } from './math';

/**
 * The solar system file format. The game, the future editor, player submissions and
 * AI-written systems all go through `parseSystem`, so this is the single source of truth.
 * Positions are [x, y, z] in metres with the star normally at the centre.
 */
export const FORMAT_VERSION = 1;

/** Furthest anything may be from the centre. */
export const MAX_EXTENT = 250_000;
/** Enough for one system in the middle to lead to all of the others. */
const MOST_DOORS = 40;
/** More wormholes than this make a system a crossroads, where every door has a sign on it. */
const CROSSROADS = 12;
export const isCrossroads = ({ wormholes }: Pick<SystemDef, 'wormholes'>): boolean => wormholes.length > CROSSROADS;
const MOST_PLASMA = 9000;
const MOST_WATER = 26_000;

const coordinate = z.number().min(-MAX_EXTENT).max(MAX_EXTENT);
export const position = z.tuple([coordinate, coordinate, coordinate]);
export const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a colour like #ffcc88');
const seed = z.int().min(0).max(0xffffffff);

const common = {
  id: z.string().regex(/^[a-z0-9-]{1,40}$/, 'must be lowercase letters, digits and hyphens'),
  name: z.string().min(1).max(40),
  /** Shown when a player first charts the place. */
  description: z.string().max(280).default(''),
  position,
};

/**
 * Points are measured from the middle. Tunnels that share a point join up there, and one that ends at the surface is a
 * way in. For a room, use a wide tunnel between two points close together.
 */
const tunnels = z.array(z.strictObject({ path: z.array(position).min(2).max(8), bore: z.number().min(250).max(4000) })).max(40);

/**
 * A machine that drains the star through a stream of fire, up to one of the stations. How much is left depends on how far
 * the pilot has come with a story: the last of these steps they have reached decides. The funnel of a `siphon` faces down.
 */
const tap = z.strictObject({
  to: common.id,
  story: common.id,
  shares: z.array(z.strictObject({
    step: common.id,
    /** The share of the width of the star that is left. */
    left: z.number().min(0.2).max(1),
    /** Whether the machine is still running. */
    runs: z.boolean().default(true),
  })).min(1).max(12),
});

const star = z.strictObject({
  ...common,
  radius: z.number().min(1000).max(30_000),
  colour,
  /**
   * A dead star is a ball of cold rock. It gives no light or heat, so ships need their own lamps, and it can have tunnels.
   * A lamp switches itself off for half a minute now and then. A pulse beats like a heart, and a heart looks like one too.
   * A lotus sits in a flower of light, with a thread that runs to every wormhole.
   * A burst is caught in the middle of blowing up, with gaps between its clouds of fire. Now and then they move.
   */
  look: z.enum(['burning', 'dead', 'lamp', 'clockwork', 'pulse', 'heart', 'burst', 'lotus']).default('burning'),
  tunnels: tunnels.default([]),
  tap: tap.optional(),
  /** For a dead star, how big the part in the middle is that still glows. For a burst, how big its core is. */
  heart: z.number().min(0).max(3000).default(0),
});

/**
 * People who own stations, fly patrols and have an opinion of the pilot. A faction with the same id in another system
 * is the same faction. `starts` is what they think of someone new, from -100 to 100: below -40 they attack on sight.
 */
const faction = z.strictObject({
  id: common.id,
  name: common.name,
  description: common.description,
  colour,
  starts: z.number().min(-100).max(50).default(0),
  /** How its ships and stations look. */
  theme: z.enum(THEMES).optional(),
  /** This is where they come from. Their ships travel from here to other systems. */
  home: z.boolean().default(false),
  /** What one of their ships is called when it is travelling. */
  ships: common.name.optional(),
  /** Factions of this system they fight. It works both ways, until a pilot makes peace between them. */
  rivals: z.array(common.id).max(6).default([]),
  /** Factions of this system they get on with. */
  friends: z.array(common.id).max(6).default([]),
  /** What they think of factions from other systems, from -100 to 100. Ones that are not in the game do no harm. */
  abroad: z.array(z.strictObject({ faction: common.id, feeling: z.number().min(-100).max(100) })).max(12).default([]),
});

const station = z.strictObject({
  ...common,
  /** Who runs it. */
  faction: common.id.optional(),
  /** Ships can fly into a hangar and through a gantry. */
  design: z.enum(STATION_DESIGNS).default('wheel'),
  /** Degrees it is turned from facing +Z, for the way in. */
  turned: z.number().min(0).max(360).default(0),
  /** The people who run it cannot leave it alone: it is a different shape every time a pilot comes back. */
  rebuilt: z.boolean().default(false),
  /** Goods on sale here, at a low price. */
  sells: z.array(z.enum(GOOD_IDS)).max(8).optional(),
  /** Goods it pays extra for. */
  wants: z.array(z.enum(GOOD_IDS)).max(8).optional(),
});

/**
 * A Dyson sphere: a hollow shell that ships fly into through its doors. Stations, raiders and more can sit inside,
 * where nobody sees them until they go in.
 */
const sphere = z.strictObject({
  ...common,
  radius: z.number().min(8000).max(30_000),
  colour,
  /** Round holes in the shell. `towards` points at each from the centre; only its direction matters. */
  doors: z.array(z.strictObject({
    towards: z.tuple([z.number(), z.number(), z.number()]), radius: z.number().min(800).max(4000),
  })).min(1).max(6),
  /** The small star at its heart, which lights the inside and burns like any other. */
  core: z.strictObject({
    id: common.id, name: common.name, description: common.description, radius: z.number().min(1000).max(8000), colour,
  }).optional(),
});

const field = z.strictObject({
  ...common,
  /**
   * Debris knocks ships out of warp and chokes their engines, leaving only thrusters. It is on nobody's
   * charts: the autopilot flies straight into it, and it is not a contact until scanned or found. Hulks are dead
   * warships, each four pieces long, so `count` is best divided by four. `rockSize` is half the width of a ship.
   * Teeth are made of four pieces too, and stand in two rows round a mouth that faces the middle of the system.
   */
  kind: z.enum(['rock', 'debris', 'hulks', 'teeth']).default('rock'),
  radius: z.number().min(500).max(8000),
  count: z.int().min(10).max(800),
  rockSize: z.tuple([z.number().min(4), z.number().max(200)]),
  /** What the rocks are made of, most common first. */
  yields: z.array(z.enum(GOOD_IDS)).min(1).max(4).optional(),
  colour,
  seed,
});

/**
 * Glowing gas to hide in: raiders lose track of anyone inside, the warp drive will not run and nobody sees far.
 * Anything may sit inside one. Something hidden there can only be found by searching the cloud itself.
 */
const cloud = z.strictObject({
  ...common,
  /** Water is a sea with no planet under it. It can be far bigger than plasma, and it slows ships down. */
  made: z.enum(['plasma', 'water']).default('plasma'),
  radius: z.number().min(1000).max(MOST_WATER),
  colour,
  seed,
  /** Only in water. They harm nobody. */
  whales: z.int().min(0).max(6).default(0),
});

const wormhole = z.strictObject({
  ...common,
  /** Hidden wormholes stay off the contact list until a ship flies close. */
  hidden: z.boolean().default(false),
  /** The wormhole at the other end. Without it, or if that system is not available, the way is closed. */
  leadsTo: z.strictObject({ system: common.id, wormhole: common.id }).optional(),
  /**
   * Puts an ancient stone gate round it. With a `key`, the gate stays shut until a pilot brings that key, which has
   * to be aboard a derelict somewhere. `hint` is what the gate shows those who come without.
   */
  gate: z.strictObject({ key: common.id.optional(), hint: z.string().min(1).max(160).optional() }).optional(),
});

/**
 * A group of armed ships that circles a spot. Without a `faction`, or with a hostile one, they attack pilots who come
 * near. With a `route` they patrol round it instead of staying put.
 */
const raiders = z.strictObject({
  id: common.id,
  name: common.name,
  faction: common.id.optional(),
  position,
  route: z.array(position).min(2).max(8).optional(),
  count: z.int().min(1).max(5),
  /** Reflections that fly with them. Those do no harm, and break at the first touch or scan. */
  images: z.int().min(0).max(5).default(0),
});

/** Something that looks just like the star, a planet or a station, until somebody scans it or tries to touch it. */
const image = z.strictObject({
  id: common.id,
  /** Only for whoever made it. Pilots never see this. */
  name: common.name.optional(),
  of: common.id,
  position,
});

/** A sheet of glass that pilots can see themselves in, and fly through. */
const mirror = z.strictObject({
  id: common.id,
  name: common.name.optional(),
  position,
  towards: position,
  width: z.number().min(200).max(4000).default(1600),
  height: z.number().min(200).max(4000).default(1000),
});

/** An armed cargo ship that sails round its route for ever. Shoot its turrets away to get at the hold. */
const freighter = z.strictObject({
  /** Without one, or with a hostile one, it fires at anyone in range. */
  faction: common.id.optional(),
  id: common.id,
  name: common.name,
  description: common.description,
  route: z.array(position).min(2).max(8),
  /** What it carries, most first. */
  cargo: z.array(z.enum(GOOD_IDS)).min(1).max(6).default(['alloys', 'machinery', 'crystals']),
});

/** A robot ring to fly through. Friendly ones shoot whoever attacks the player, hostile ones shoot the player. */
const ring = z.strictObject({
  ...common,
  mood: z.enum(['friendly', 'hostile']),
  /** The way through points along this. */
  towards: z.tuple([z.number(), z.number(), z.number()]).refine((d) => d.some((n) => n !== 0), 'needs a direction'),
});

/**
 * A comet on a long orbit round the star. `position` is its closest point to the star and `towards` the way it is
 * going there; `furthest` is how far from the star the other end of the orbit is.
 */
const comet = z.strictObject({
  ...common,
  towards: z.tuple([z.number(), z.number(), z.number()]),
  furthest: z.number().max(MAX_EXTENT),
  /** Time to go round once. */
  minutes: z.number().min(3).max(120),
  /** How far round it is at the start, from 0 to 1. */
  startsAt: z.number().min(0).max(1).default(0),
  radius: z.number().min(150).max(1000),
  /** How long its tail is. */
  tail: z.number().min(4000).max(30_000).default(12_000),
  colour,
  /** What the ice holds besides the gas of its tail, most common first. */
  yields: z.array(z.enum(GOOD_IDS)).min(1).max(4).default(['water', 'crystals']),
  seed,
});

/**
 * A great ball of something with tunnels through it. Plasma burns whoever touches it. Stations, ships and wrecks can sit
 * in the tunnels, wherever there is room, and the autopilot knows the way to them.
 */
const warren = z.strictObject({
  ...common,
  radius: z.number().min(4000).max(20_000),
  made: z.enum(['plasma', 'rock', 'flesh']),
  colour,
  tunnels: tunnels.min(1),
});

/** A black hole. `radius` is the point nothing comes back from; its pull reaches nine times as far. */
const hole = z.strictObject({
  ...common,
  radius: z.number().min(600).max(3000),
  /** The colour of the hot gas circling it. */
  colour: colour.default('#ffb066'),
  /** Which way is up for that disc of gas. */
  tilt: z.tuple([z.number(), z.number(), z.number()]).refine((v) => v.some((n) => n !== 0), 'must point somewhere').default([0.35, 1, 0.1]),
});

/** A giant wreck to fly inside. Its old guns wake when somebody touches the cargo, which is there to be taken once. */
const derelict = z.strictObject({
  ...common,
  /** Degrees it is turned around, clockwise from above. At 0 its open end points along +Z. */
  turned: z.number().min(-180).max(180).default(0),
  /** Degrees it leans to one side. */
  leaning: z.number().min(-25).max(25).default(10),
  /** What it was carrying, most first. */
  cargo: z.array(z.enum(GOOD_IDS)).min(1).max(6).default(['alloys', 'electronics', 'relics']),
  /** What is left in the captain's safe, and the last thing written in the log beside it. */
  credits: z.int().min(0).max(8000).default(1500),
  log: z.string().min(1).max(240),
  /** Something that opens an ancient gate. */
  key: z.strictObject({ id: common.id, name: common.name, description: common.description }).optional(),
});

/** An enemy station the size of a small moon. Destroying it pays `bounty`, once, and spills its cargo. */
const fortress = z.strictObject({
  ...common,
  /** Degrees it is turned around. At 0 the shaft to its core points along +Z. */
  turned: z.number().min(-180).max(180).default(0),
  bounty: z.int().min(0).max(20_000).default(8000),
  cargo: z.array(z.enum(GOOD_IDS)).min(1).max(6).default(['alloys', 'electronics', 'machinery']),
});

/** Something an ancient people left. It opens for a pilot who wakes all of its standing stones before the first falls quiet. */
const ruin = z.strictObject({
  ...common,
  design: z.enum(RUIN_DESIGNS),
  /** Degrees it is turned around. At 0 its way in faces +Z. */
  turned: z.number().min(-180).max(180).default(0),
  /** What was left inside, the best last. */
  cargo: z.array(z.enum(GOOD_IDS)).min(1).max(6).default(['crystals', 'relics']),
  credits: z.int().min(1).max(10_000).default(2500),
  /** What is cut into the wall. */
  words: z.string().min(1).max(240),
  /** Something that opens an ancient gate. */
  key: z.strictObject({ id: common.id, name: common.name, description: common.description }).optional(),
});

/** A giant nest, and the bird that made it. `name` and `description` are the nest's, `bird` is what its owner is called. */
const bird = z.strictObject({
  ...common,
  bird: common.name,
  cargo: z.array(z.enum(GOOD_IDS)).min(1).max(6).default(['alloys', 'crystals', 'relics']),
  credits: z.int().min(0).max(10_000).default(3000),
});

/** A giant worm that lives in a field of rocks. `cargo` and `credits` are what it brings up when it is driven off. */
/** A toy train on a track that goes round in a circle. `position` is the middle of the circle, which can be a planet. */
const train = z.strictObject({
  ...common,
  /** How far the track is from the middle. */
  radius: z.number().min(4000).max(30_000),
  /** Degrees that the circle is tipped over. */
  tilt: z.number().min(-60).max(60).default(0),
  trucks: z.int().min(1).max(12).default(6),
  /** What the driver throws to pilots who fly along with it. */
  cargo: z.array(z.enum(GOOD_IDS)).min(1).max(6).default(['food', 'machinery']),
});

const worm = z.strictObject({
  id: common.id,
  name: common.name,
  field: common.id,
  /** A wild one is all teeth. One is made of tin, and somebody has to wind it up. An eel lives under water, and carries a light. */
  look: z.enum(['wild', 'windup', 'eel']).default('wild'),
  cargo: z.array(z.enum(GOOD_IDS)).min(1).max(6).default(['alloys', 'electronics', 'relics']),
  credits: z.int().min(0).max(10_000).default(3000),
});

/**
 * What is down on a planet that ships can land on. Positions here are metres from where ships come out of the clouds,
 * and the second number is the height above the ground.
 */
const land = z.strictObject({
  description: common.description,
  /** The share of it under the sea, and how high its mountains stand, both 0 to 1. */
  wet: z.number().min(0).max(1).default(0.4),
  rugged: z.number().min(0).max(1).default(0.5),
  /** Trees stand in straight lines. */
  rows: z.boolean().default(false),
  stations: z.array(station).max(4).default([]),
  raiders: z.array(raiders).max(4).default([]),
  derelicts: z.array(derelict).max(2).default([]),
  ruins: z.array(ruin).max(2).default([]),
});

export const planetSchema = z.strictObject({
  ...common,
  kind: z.enum(['terran', 'desert', 'ice', 'lava', 'cloud', 'gas']),
  radius: z.number().min(500).max(30_000),
  seed,
  /** For cubes and broken planets, `radius` is how far the furthest part is from the middle. Nobody can land on them. */
  shape: z.enum(['ball', 'cube', 'broken']).default('ball'),
  /** For a broken planet: how big its core is. It burns whoever touches it. */
  heart: z.number().min(0).max(5000).default(0),
  /** What it is covered in, if somebody made it. */
  skin: z.enum(['natural', 'panels', 'wood', 'flesh', 'eye', 'football', 'cat', 'knee', 'lion', 'peacock']).default('natural'),
  /** The colour of the patches on a football. */
  patches: colour.default('#1c1f24'),
  rings: z.boolean().default(false),
  /** Set for planets with a surface to fly over. Gas planets have none. */
  land: land.optional(),
});

/** Something that never shows on a map, a scan or the contact list. Pilots only pick up its signal, stronger the closer they are. */
const secret = z.strictObject({
  ...common,
  look: z.enum(['pod', 'chest', 'statue', 'buoy', 'duck']).default('pod'),
  gives: z.strictObject({
    credits: z.int().min(0).max(10_000).optional(),
    goods: z.strictObject({ good: z.enum(GOOD_IDS), count: z.int().min(1).max(20) }).optional(),
    part: z.enum(PRIZE_IDS).optional(),
    finery: z.enum(FINERY_IDS).optional(),
  }).default({}),
});

export const systemSchema = z.strictObject({
  formatVersion: z.literal(FORMAT_VERSION),
  id: common.id,
  name: common.name,
  author: z.string().min(1).max(40),
  description: common.description,
  /** How it looks, and how anything in it looks that belongs to nobody with a look of their own. */
  theme: z.enum(THEMES).optional(),
  /** `glow` is a second colour for the drifts behind the stars. */
  /** `figure` draws a constellation among the stars. */
  sky: z.strictObject({ colour, glow: colour.optional(), seed, figure: z.enum(FIGURES).optional() }),
  spawn: z.strictObject({ position, facing: common.id }),
  star,
  /** Nobody fights here: there are no bandits, no duels, and no visitors who are after a pilot. */
  peaceful: z.boolean().default(false),
  factions: z.array(faction).max(6).default([]),
  /** Storms from the star knock out shields in the open: `minutes` between them, roughly, and `seconds` they last. */
  storms: z.strictObject({ minutes: z.number().min(3).max(60), seconds: z.number().min(15).max(120) }).optional(),
  planets: z.array(planetSchema).max(16),
  stations: z.array(station).max(16),
  fields: z.array(field).max(8),
  wormholes: z.array(wormhole).max(MOST_DOORS),
  raiders: z.array(raiders).max(6).default([]),
  freighters: z.array(freighter).max(4).default([]),
  trains: z.array(train).max(2).default([]),
  rings: z.array(ring).max(6).default([]),
  clouds: z.array(cloud).max(6).default([]),
  spheres: z.array(sphere).max(2).default([]),
  comets: z.array(comet).max(3).default([]),
  holes: z.array(hole).max(2).default([]),
  warrens: z.array(warren).max(2).default([]),
  derelicts: z.array(derelict).max(3).default([]),
  fortresses: z.array(fortress).max(1).default([]),
  ruins: z.array(ruin).max(3).default([]),
  birds: z.array(bird).max(2).default([]),
  worms: z.array(worm).max(2).default([]),
  secrets: z.array(secret).max(6).default([]),
  images: z.array(image).max(12).default([]),
  mirrors: z.array(mirror).max(8).default([]),
  /** Who there is to talk to at the stations, what they say, and the stories they are part of. */
  people: z.array(person).max(24).default([]),
  conversations: z.array(conversation).max(80).default([]),
  stories: z.array(story).max(8).default([]),
});

/** A solar system, or the surface of a planet dressed as one. Only a surface has `ground`. */
export type SystemDef = z.infer<typeof systemSchema> & { ground?: GroundDef };
export type LandDef = z.infer<typeof land>;
export type FactionDef = z.infer<typeof faction>;
export type GroupDef = z.infer<typeof raiders>;
export type ImageDef = z.infer<typeof image>;
export type MirrorDef = z.infer<typeof mirror>;
export type PlanetDef = z.infer<typeof planetSchema>;
export type SphereDef = z.infer<typeof sphere>;
export type FieldDef = z.infer<typeof field>;
export type CloudDef = z.infer<typeof cloud>;
export type DerelictDef = z.infer<typeof derelict>;
export type FortressDef = z.infer<typeof fortress>;
export type RuinDef = z.infer<typeof ruin>;
export type BirdDef = z.infer<typeof bird>;
export type WarrenDef = z.infer<typeof warren>;
export type SecretDef = z.infer<typeof secret>;
export type WormDef = z.infer<typeof worm>;
export type TrainDef = z.infer<typeof train>;
export type HoleDef = z.infer<typeof hole>;
export type CometDef = z.infer<typeof comet>;
export type StarDef = z.infer<typeof star>;
export type WormholeDef = z.infer<typeof wormhole>;

/** Raiders attack anyone this close to them. */
export const RAIDER_SIGHT = 4500;
/** How thick the wall of a Dyson sphere is. */
export const SHELL_THICKNESS = 500;
export const WORMHOLE_RADIUS = 220;
/** Nobody should appear within reach of a hostile ring. */
const RING_SAFETY = 4000;
/** Nor within reach of a fortress. */
const FORTRESS_SAFETY = 14_000;

/** How far above a star's surface its heat starts to hurt ships. */
export const heatReach = (radius: number): number => Math.min(8000, Math.max(1500, radius * 0.4));

/** The same for the star of a system. A dead one has none. */
export const heatOf = (star: StarDef): number => (star.look === 'dead' || star.look === 'burst' ? 0 : heatReach(star.radius));

export const toVec = (p: readonly [number, number, number]): Vec3 => vec(p[0], p[1], p[2]);

/** How far in front of a wormhole ships come out. */
const ARRIVAL_DISTANCE = WORMHOLE_RADIUS + 400;
/** Open space needed around that point. */
const ARRIVAL_CLEARANCE = 600;

/** Where ships appear when they come out of a wormhole, facing the star. */
export const arrivalPoint = (def: SystemDef, from: WormholeDef): { point: Vec3; heading: Vec3 } => {
  const mouth = toVec(from.position);
  const heading = normalize(sub(toVec(def.star.position), mouth));
  return { point: add(mouth, scale(heading, ARRIVAL_DISTANCE)), heading };
};

/** Every problem in one error, so a player fixing a system sees the whole list at once. */
export class SystemFileError extends Error {
  constructor(readonly problems: string[]) {
    super(`This solar system file has problems:\n- ${problems.join('\n- ')}`);
    this.name = 'SystemFileError';
  }
}

/** Reads a file that has the right shape, without asking whether everything in it fits together. */
export const readSystem = (input: unknown): SystemDef => {
  const result = systemSchema.safeParse(input);
  if (!result.success) throw new SystemFileError(result.error.issues.map((i) => `${i.path.join('.') || 'file'}: ${i.message}`));
  return result.data;
};

/** Everything about a system that would not work in the game. */
export const problemsWith = (def: SystemDef): string[] => {
  const problems = findLayoutProblems(def);
  for (const planet of def.planets) {
    if (!planet.land) continue;
    if (!canLand(planet)) problems.push(`${planet.id}: nobody can land on ${planet.shape === 'ball' ? 'a gas planet' : 'a planet that is not round'}`);
    else problems.push(...findLayoutProblems(surfaceOf(def, planet)).map((problem) => `on ${planet.id}: ${problem}`));
  }
  return [...problems, ...storyProblems(def.id, def, namesIn(def))];
};

export const parseSystem = (input: unknown): SystemDef => {
  const def = readSystem(input);
  const problems = problemsWith(def);
  if (problems.length > 0) throw new SystemFileError(problems);
  return def;
};

/** Everything in a system and on its planets that a story can mention. */
const namesIn = (def: SystemDef): Parameters<typeof storyProblems>[2] => {
  const lands = def.planets.flatMap((p) => p.land ?? []);
  const ids = (list: { id: string }[]): string[] => list.map((x) => x.id);
  const stations = ids([...def.stations, ...lands.flatMap((l) => l.stations)]);
  const inSpace = ids([
    def.star, ...def.planets, ...def.fields, ...def.wormholes, ...def.clouds, ...def.spheres, ...def.rings, ...def.comets, ...def.holes,
    ...def.derelicts, ...def.fortresses, ...def.ruins, ...def.birds, ...def.freighters, ...def.trains, ...def.warrens,
  ]);
  const above = [...inSpace, ...ids(def.stations)];
  return {
    stations,
    places: [...stations, ...inSpace, ...ids(lands.flatMap((l) => [...l.derelicts, ...l.ruins]))],
    around: Object.fromEntries([
      ...def.stations.map((s) => [s.id, above]),
      ...lands.flatMap((l) => l.stations.map((s) => [s.id, ids([...l.stations, ...l.derelicts, ...l.ruins])])),
    ]),
    hidden: ids([...def.wormholes.filter((w) => w.hidden), ...def.fields.filter((f) => f.kind === 'debris')]),
    groups: ids([...def.raiders, ...lands.flatMap((l) => l.raiders)]),
    factions: ids(def.factions),
  };
};

/** What a reflection shows, and how big that is. Null if it cannot be reflected. */
export const reflected = (def: Pick<SystemDef, 'star' | 'planets' | 'stations'>, { of }: ImageDef): { kind: 'star' | 'planet' | 'station'; name: string; radius: number } | null => {
  if (of === def.star.id) return def.star.look === 'burning' && !def.star.tap ? { kind: 'star', name: def.star.name, radius: def.star.radius } : null;
  const planet = def.planets.find((p) => p.id === of);
  if (planet) return planet.shape === 'ball' && planet.skin !== 'eye' ? { kind: 'planet', name: planet.name, radius: planet.radius } : null;
  const station = def.stations.find((s) => s.id === of);
  return station && station.design !== 'city' ? { kind: 'station', name: station.name, radius: STATION_REACH[station.design] } : null;
};

/** What does not fit in one place: open space, or the surface of one planet. */
export const findLayoutProblems = (def: SystemDef): string[] => {
  const problems: string[] = [];
  for (const p of def.planets) {
    if (p.heart > 0 && p.shape !== 'broken') problems.push(`${p.id}: only a broken planet has its core showing`);
    if (p.heart > p.radius * 0.24) problems.push(`${p.id}: the core is too big for it`);
  }
  const caves = carvingsIn(def).map(({ def: { id, position }, carve }) => ({ id, position: toVec(position), carve }));
  if (def.star.look !== 'dead' && def.star.tunnels.length > 0) problems.push(`${def.star.id}: only a dead star can have tunnels`);
  if (def.star.look !== 'dead' && def.star.look !== 'burst' && def.star.heart > 0) problems.push(`${def.star.id}: only a dead star or a burst can have a heart`);
  if (def.star.look === 'burst' && (def.star.radius < 9000 || def.star.heart < 500 || def.star.heart > def.star.radius * 0.14)) problems.push(`${def.star.id}: a burst is at least 9,000 across, with a heart from 500 up to a seventh of that`);
  /** What a point is inside of, and how much room there is round it. */
  const caveAt = (at: readonly [number, number, number]) => {
    const cave = caves.find((c) => distance(c.position, toVec(at)) < c.carve.reach);
    return cave && { id: cave.id, room: cave.carve.free(sub(toVec(at), cave.position)), reachable: isReachable(cave.carve, sub(toVec(at), cave.position)) };
  };
  if (def.star.tap && !def.ground) {
    const { to } = def.star.tap;
    if (def.star.look !== 'burning') problems.push(`${def.star.id}: only a burning star can be drained`);
    if (!def.stations.some((s) => s.id === to)) problems.push(`${def.star.id}: there is no station called ${to} to take its fire`);
  }
  if (def.ground) {
    const built: { id: string; position: readonly number[] }[] = [...def.stations, ...def.derelicts, ...def.ruins, ...def.raiders, ...def.raiders.flatMap(({ id, route }) => (route ?? []).map((position) => ({ id, position })))];
    for (const id of new Set(built.filter(({ position: [x, , z] }) => Math.hypot(x!, z!) > EDGE - 1000).map((b) => b.id))) problems.push(`${id}: nobody can fly out that far. It has to be within ${(EDGE - 1000) / 1000} km of the middle`);
  }
  const solids = [
    def.star,
    ...def.planets,
    ...def.stations.map((s) => ({ ...s, radius: STATION_REACH[s.design] })),
    ...def.wormholes.map((w) => ({ ...w, radius: WORMHOLE_RADIUS })),
    ...def.rings.map((r) => ({ ...r, radius: RING_REACH })),
    ...def.derelicts.map((d) => ({ ...d, radius: DERELICT_REACH })),
    ...def.fortresses.map((f) => ({ ...f, radius: FORTRESS.radius })),
    ...def.ruins.map((r) => ({ ...r, radius: RUIN_REACH })),
    ...def.birds.map((b) => ({ ...b, radius: NEST_REACH })),
    ...def.warrens,
    ...def.images.flatMap((i) => (reflected(def, i) ? [{ ...i, radius: reflected(def, i)!.radius }] : [])),
    ...def.mirrors.map((m) => ({ ...m, radius: Math.hypot(m.width, m.height) / 2 })),
    // Everything keeps right out of the pull.
    ...def.holes.map((x) => ({ ...x, radius: x.radius * HOLE_REACH })),
  ];
  for (const i of def.images) if (!reflected(def, i)) problems.push(`${i.id}: only the star, a planet or a station that is not a whole city can be reflected, and only if it is an ordinary one`);
  for (const m of def.mirrors) if (Math.hypot(...m.towards) < 1e-6) problems.push(`${m.id}: it has to face some way`);
  for (const c of def.clouds) {
    if (c.made === 'plasma' && c.radius > MOST_PLASMA) problems.push(`${c.id}: only water can be more than ${MOST_PLASMA} m in radius`);
    if (c.made === 'plasma' && c.whales > 0) problems.push(`${c.id}: whales need water`);
    // Each whale goes round and round, so anything on its way would be hit in the end.
    const inTheWay = [...solids, ...def.fields].filter((s) => Array.from({ length: c.whales * 60 }, (_, n) => whaleAt(c, n % c.whales, (Math.floor(n / c.whales) / 60) * ((2 * Math.PI * c.radius) / WHALE_SPEED))).some((at) => distance(at, toVec(s.position)) < s.radius + 700));
    problems.push(...inTheWay.map((s) => `${s.id}: in the way of the whales in ${c.id}`));
  }
  const cores = def.spheres.flatMap((s) => (s.core ? [{ ...s.core, position: s.position }] : []));
  const all = [...solids, ...def.fields, ...def.clouds, ...def.raiders, ...def.spheres, ...cores];
  problems.push(...def.spheres.flatMap((s) => sphereProblems(def, s, solids)));

  for (const { id, radius, position } of solids.filter((x) => def.holes.some((o) => o.id === x.id))) {
    for (const other of [...def.fields, ...def.clouds, ...def.spheres, ...def.raiders.map((r) => ({ ...r, radius: 1500 }))]) {
      if (distance(toVec(other.position), toVec(position)) < radius + other.radius) problems.push(`${other.id}: within the pull of ${id}`);
    }
  }

  for (const s of def.stations) {
    if (s.design === 'port' && !def.ground) problems.push(`${s.id}: a port has to stand on a planet`);
    const both = s.sells?.find((good) => s.wants?.includes(good));
    if (both) problems.push(`${s.id}: cannot both sell and want ${both}`);
  }
  const known = new Set(def.factions.map((f) => f.id));
  for (const { id, faction } of [...def.stations, ...def.raiders, ...def.freighters]) if (faction && !known.has(faction)) problems.push(`${id}: there is no faction called ${faction}`);
  for (const f of def.factions) for (const rival of f.rivals) if (!known.has(rival) || rival === f.id) problems.push(`${f.id}: cannot be a rival of ${rival}`);
  for (const f of def.factions) for (const friend of f.friends) if (!known.has(friend) || friend === f.id || f.rivals.includes(friend)) problems.push(`${f.id}: cannot be a friend of ${friend}`);
  if (known.size < def.factions.length) problems.push('two factions share an id');
  for (const r of def.raiders) {
    if (!r.route) continue;
    const owner = def.factions.find((f) => f.id === r.faction);
    if (!owner || owner.starts < -40) problems.push(`${r.id}: only the ships of a faction that is not hostile can have a route`);
    problems.push(...routeProblems(def, { id: r.id, route: r.route }, [...solids, ...def.fields, ...def.clouds, ...def.spheres]));
  }
  problems.push(...def.freighters.flatMap((f) => routeProblems(def, f, [...solids, ...def.fields, ...def.clouds, ...def.spheres])));
  problems.push(...def.comets.flatMap((c) => orbitProblems(def, c, [...solids, ...def.fields, ...def.clouds, ...def.spheres])));
  problems.push(...def.trains.flatMap((t) => trackProblems(t, [...solids, ...def.fields, ...def.clouds, ...def.spheres])));
  const seen = new Set<string>();
  for (const { id } of [...all, ...def.freighters, ...def.trains, ...def.comets, ...def.secrets]) {
    if (seen.has(id)) problems.push(`${id}: this id is used more than once`);
    seen.add(id);
  }
  solids.forEach((a, i) => {
    for (const b of solids.slice(i + 1)) {
      const cave = caveAt(b.position)?.id === a.id ? caveAt(b.position) : caveAt(a.position)?.id === b.id ? caveAt(a.position) : null;
      if (cave && cave.room >= Math.min(a.radius, b.radius) + 100) {
        if (!cave.reachable) problems.push(`${cave.id === a.id ? b.id : a.id}: no way in to it through ${cave.id}`);
      } else if (distance(toVec(a.position), toVec(b.position)) < a.radius + b.radius) {
        problems.push(`${a.id} and ${b.id} overlap`);
      }
    }
    if (distance(toVec(a.position), toVec(def.spawn.position)) < a.radius + 100) {
      problems.push(`spawn: players would start inside ${a.id}`);
    }
  });
  for (const f of def.fields) {
    if (f.rockSize[0] > f.rockSize[1]) problems.push(`${f.id}: smallest rock is bigger than the largest`);
    if (distance(toVec(f.position), toVec(def.spawn.position)) < f.radius) {
      problems.push(`spawn: players would start inside ${f.id}`);
    }
  }
  for (const s of def.secrets) {
    const at = toVec(s.position);
    const cave = caveAt(s.position);
    if (cave && !cave.reachable) problems.push(`${s.id}: no way in to it through ${cave.id}`);
    const cover = solids.find((x) => (cave?.id !== x.id || cave.room < 200) && distance(toVec(x.position), at) < x.radius + (x === def.star ? heatOf(def.star) : 0) + 400);
    if (cover) problems.push(`${s.id}: inside ${cover.id}, or too close to it`);
  }
  for (const w of def.worms) {
    if (!def.fields.some((f) => f.id === w.field && f.kind === 'rock' && f.radius >= 3000)) problems.push(`${w.id}: ${w.field} has to be a field of rocks at least 3000 across the middle`);
  }
  for (const r of def.raiders) {
    const cave = caveAt(r.position);
    if (cave && cave.room < 700) problems.push(`${r.id}: too close to the walls of ${cave.id}`);
    if (distance(toVec(r.position), toVec(def.spawn.position)) < RAIDER_SIGHT * 1.5) {
      problems.push(`${r.id}: raiders are too close to where players start`);
    }
  }
  const cool = [
    ...def.stations, ...def.raiders, ...def.rings, { id: 'spawn', position: def.spawn.position },
    ...def.wormholes.map((w) => ({ id: w.id, position: w.position })),
  ];
  for (const { id, position } of cool) {
    for (const sun of [...(heatOf(def.star) > 0 ? [def.star] : []), ...cores]) {
      if (distance(toVec(sun.position), toVec(position)) < sun.radius + heatReach(sun.radius) + 1500) {
        problems.push(`${id}: too close to the heat of ${sun.id}`);
      }
    }
  }
  for (const f of [...def.fortresses, ...def.birds]) {
    const [safety, why] = 'bird' in f ? [TERRITORY + 1500, `too close to the nest of ${f.bird}`] : [FORTRESS_SAFETY, `within reach of the guns of ${f.id}`];
    const peaceful = [
      { id: 'spawn', position: def.spawn.position }, ...def.stations,
      ...def.wormholes.map((w) => ({ id: `${w.id} arrivals`, position: [...Object.values(arrivalPoint(def, w).point)] as [number, number, number] })),
    ];
    for (const { id, position } of peaceful) {
      if (distance(toVec(position), toVec(f.position)) < safety) problems.push(`${id}: ${why}`);
    }
  }
  const hostile = def.rings.filter((r) => r.mood === 'hostile');
  for (const r of hostile) {
    if (distance(toVec(r.position), toVec(def.spawn.position)) < RING_SAFETY) problems.push(`${r.id}: a hostile ring is too close to where players start`);
  }
  for (const w of def.wormholes) {
    const { point } = arrivalPoint(def, w);
    for (const r of hostile) {
      if (distance(toVec(r.position), point) < RING_SAFETY) problems.push(`${r.id}: a hostile ring is too close to where ships arrive from ${w.id}`);
    }
    const cave = caveAt([point.x, point.y, point.z]);
    // There is room to come out in a wide enough tunnel, and between two rows of teeth.
    const blocked = [...solids, ...def.fields].find((s) => s.id !== w.id && !(cave?.id === s.id && cave.room > ARRIVAL_CLEARANCE)
      && !('kind' in s && s.kind === 'teeth') && distance(toVec(s.position), point) < s.radius + ARRIVAL_CLEARANCE);
    if (blocked) problems.push(`${w.id}: ships would arrive too close to ${blocked.id}`);
    for (const r of def.raiders) {
      if (distance(toVec(r.position), point) < RAIDER_SIGHT * 1.5) {
        problems.push(`${r.id}: raiders are too close to where ships arrive from ${w.id}`);
      }
    }
  }
  if (![...solids, ...def.fields, ...def.clouds, ...def.spheres].some((place) => place.id === def.spawn.facing)) problems.push(`spawn.facing: nothing here has the id ${def.spawn.facing}`);
  return problems;
};

/** Room a cargo ship needs on both sides of its route, for wide turns. */
const ROUTE_CLEARANCE = 3000;

/** A track goes round some things and stays clear of the rest. */
const trackProblems = ({ id, position, radius, tilt }: TrainDef, solids: { id: string; position: [number, number, number]; radius: number }[]): string[] => {
  const lean = (tilt * Math.PI) / 180;
  const up = vec(0, Math.cos(lean), Math.sin(lean));
  return solids.filter((other) => {
    const offset = sub(toVec(other.position), toVec(position));
    const above = offset.x * up.x + offset.y * up.y + offset.z * up.z;
    const across = distance(offset, scale(up, above));
    return Math.hypot(across - radius, above) < other.radius + 700;
  }).map((other) => `${id}: its track passes too close to ${other.id}`);
};

const routeProblems = (
  def: SystemDef, { id, route }: { id: string; route: [number, number, number][] }, solids: { id: string; position: [number, number, number]; radius: number }[],
): string[] => {
  const problems = new Set<string>();
  const others = [
    ...solids.map((s) => (s.id === def.star.id ? { ...s, radius: s.radius + heatOf(def.star) } : s)),
    { id: 'spawn', position: def.spawn.position, radius: 3000 },
  ];
  route.forEach((point, i) => {
    const from = toVec(point);
    const leg = sub(toVec(route[(i + 1) % route.length]!), from);
    const long = distance(leg, vec());
    if (long < 6000) problems.add(`${id}: points on its route are too close together`);
    for (const other of others) {
      const to = sub(toVec(other.position), from);
      const along = Math.min(1, Math.max(0, (to.x * leg.x + to.y * leg.y + to.z * leg.z) / Math.max(1, long * long)));
      if (distance(to, scale(leg, along)) < other.radius + FREIGHTER_REACH + ROUTE_CLEARANCE) problems.add(`${id}: its route passes too close to ${other.id}`);
    }
  });
  return [...problems];
};

/** Room a comet needs on every side, so its gas sweeps over nobody who is not looking for it. */
const ORBIT_CLEARANCE = 3500;
const FASTEST_COMET = 1200;

const orbitProblems = (def: SystemDef, comet: CometDef, solids: { id: string; position: [number, number, number]; radius: number }[]): string[] => {
  const star = toVec(def.star.position);
  if (!hasDirection(comet, star)) return [`${comet.id}: towards must point across the line to the star`];
  if (comet.furthest < distance(toVec(comet.position), star)) return [`${comet.id}: furthest is closer to the star than its closest point`];
  const problems = new Set<string>();
  const path = orbitSamples(comet, star);
  const lap = comet.minutes * 60;
  // It is at its quickest closest to the star.
  if (distance(orbitPoint({ ...comet, startsAt: 0 }, star, 0), orbitPoint({ ...comet, startsAt: 0 }, star, lap / 2000)) / (lap / 2000) > FASTEST_COMET) {
    problems.add(`${comet.id}: too fast to catch, so give it more minutes`);
  }
  const others = [
    ...solids.map((s) => (s.id === def.star.id ? { ...s, radius: s.radius + heatOf(def.star) } : s)),
    { id: 'spawn', position: def.spawn.position, radius: 0 },
    ...def.wormholes.map((w) => ({ id: `${w.id} arrivals`, position: [...Object.values(arrivalPoint(def, w).point)] as [number, number, number], radius: 0 })),
  ];
  path.forEach((from, i) => {
    const leg = sub(path[(i + 1) % path.length]!, from);
    const long = distance(leg, vec());
    for (const other of others) {
      const to = sub(toVec(other.position), from);
      const along = Math.min(1, Math.max(0, (to.x * leg.x + to.y * leg.y + to.z * leg.z) / (long * long)));
      if (distance(to, scale(leg, along)) < other.radius + comet.radius + ORBIT_CLEARANCE) problems.add(`${comet.id}: its orbit passes too close to ${other.id}`);
    }
  });
  return [...problems];
};

/** Everything must be clear of the shell, inside or out, and leave its doors open. */
const sphereProblems = (def: SystemDef, sphere: SphereDef, solids: { id: string; position: [number, number, number]; radius: number }[]): string[] => {
  const problems: string[] = [];
  const centre = toVec(sphere.position);
  const inner = sphere.radius - SHELL_THICKNESS;
  const others = [
    ...solids, ...def.fields, ...def.clouds,
    ...def.raiders.map((r) => ({ ...r, radius: 1000 })),
    { id: 'spawn', position: def.spawn.position, radius: 100 },
    ...def.wormholes.map((w) => ({ id: `${w.id} arrivals`, position: [...Object.values(arrivalPoint(def, w).point)] as [number, number, number], radius: ARRIVAL_CLEARANCE })),
    ...def.spheres.filter((s) => s !== sphere),
  ];
  const doors = sphere.doors.map((d) => ({ axis: normalize(vec(...d.towards)), radius: d.radius }));
  for (const other of others) {
    const offset = sub(toVec(other.position), centre);
    const range = distance(offset, vec());
    if (range + other.radius > inner && range - other.radius < sphere.radius) problems.push(`${other.id}: touches the shell of ${sphere.id}`);
    else if (other.id !== 'spawn' && !def.raiders.some((r) => r.id === other.id)) {
      const blocking = doors.some(({ axis, radius }) => {
        const along = offset.x * axis.x + offset.y * axis.y + offset.z * axis.z;
        const off = distance(offset, scale(axis, along));
        return off < radius + other.radius && along > inner - 3000 - other.radius && along < sphere.radius + 3000 + other.radius;
      });
      if (blocking) problems.push(`${other.id}: blocks a door of ${sphere.id}`);
    }
  }
  if (sphere.doors.some((d) => d.towards.every((n) => n === 0))) problems.push(`${sphere.id}: a door needs a direction`);
  if (sphere.doors.some((d) => d.radius > sphere.radius * 0.35)) problems.push(`${sphere.id}: a door is too big for the shell`);
  doors.forEach((a, i) => {
    for (const b of doors.slice(i + 1)) {
      if (distance(scale(a.axis, inner), scale(b.axis, inner)) < (a.radius + b.radius) * 1.3) problems.push(`${sphere.id}: two doors are too close together`);
    }
  });
  if (sphere.core && sphere.core.radius + heatReach(sphere.core.radius) + 3500 > inner) problems.push(`${sphere.core.id}: too big for ${sphere.id}`);
  return problems;
};

/** Checks that systems fit together: every link must reach a real wormhole that leads straight back. */
export const networkProblems = (systems: SystemDef[]): string[] => {
  const problems: string[] = [];
  const byId = new Map<string, SystemDef>();
  for (const def of systems) {
    if (byId.has(def.id)) problems.push(`${def.id}: two systems share this id`);
    byId.set(def.id, def);
  }
  const factions = new Map<string, FactionDef>();
  for (const def of systems) {
    for (const f of def.factions) {
      const known = factions.get(f.id);
      if (known && (known.name !== f.name || known.colour !== f.colour || known.starts !== f.starts)) problems.push(`${def.id}: ${f.id} is not the same there as in another system`);
      factions.set(f.id, f);
    }
  }
  for (const def of systems) {
    const { tap } = def.star;
    if (tap) {
      const tale = def.stories.find((s) => s.id === tap.story);
      for (const { step } of tap.shares) if (!tale?.steps.some((s) => s.id === step)) problems.push(`${def.id}, ${def.star.id}: there is no step called ${step} in a story called ${tap.story}`);
    }
    for (const tale of def.stories) {
      const check = (text: string | undefined, what: string, list: (other: SystemDef) => string[]): void => {
        if (!text) return;
        const at = readRef(text, def.id);
        const other = byId.get(at.system);
        if (!other) problems.push(`${def.id}, ${tale.id}: there is no system called ${at.system}`);
        else if (!list(other).includes(at.id)) problems.push(`${def.id}, ${tale.id}: ${at.system} has no ${what} called ${at.id}`);
      };
      check(tale.needs?.after, 'story', (x) => x.stories.map((t) => t.id));
      for (const at of tale.steps) {
        if (at.do === 'talk' || at.do === 'bring') check(at.who, 'person', (x) => x.people.map((p) => p.id));
        if (at.do === 'go' || at.do === 'ping' || at.do === 'zip' || at.do === 'still') check(at.to, 'place', (x) => namesIn(x).places);
        if (at.do === 'defeat') check(at.group, 'group of ships', (x) => namesIn(x).groups);
      }
    }
  }
  const keys = new Set(systems.flatMap((def) => [def, ...def.planets.flatMap((p) => p.land ?? [])].flatMap((x) => [...x.derelicts, ...x.ruins]).map((d) => d.key?.id)));
  for (const def of systems) {
    for (const { id, leadsTo, gate } of def.wormholes) {
      if (gate?.key && !keys.has(gate.key)) problems.push(`${def.id}, ${id}: no derelict or ruin anywhere has the key ${gate.key}`);
      if (!leadsTo) continue;
      const here = `${def.id}, ${id}`;
      const other = byId.get(leadsTo.system)?.wormholes.find((w) => w.id === leadsTo.wormhole);
      if (!byId.has(leadsTo.system)) problems.push(`${here}: there is no system called ${leadsTo.system}`);
      else if (!other) problems.push(`${here}: ${leadsTo.system} has no wormhole called ${leadsTo.wormhole}`);
      else if (other.leadsTo?.system !== def.id || other.leadsTo.wormhole !== id) {
        problems.push(`${here}: ${leadsTo.wormhole} in ${leadsTo.system} does not lead back here`);
      }
    }
  }
  return problems;
};
