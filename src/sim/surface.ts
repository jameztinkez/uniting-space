import { type GroundDef, type GroundKind, createGround, createLie } from './ground';
import { DERELICT_REACH, STATION_REACH } from './hulls';
import { RUIN_REACH } from './ruins';
import { SIGHT_ROOM, placeSights } from './sights';
import type { PlanetDef, SystemDef } from './system';
import type { GoodId } from './goods';
import { createRng } from './rng';
import type { Theme } from './themes';

type Spot = [number, number, number];

/** Where ships come out of the clouds, and how high. */
const ARRIVAL: Spot = [0, 1700, -8500];
/** The sun is far enough off that flying never changes where it is. */
const SUN_RANGE = 400_000;

/** How high the sun stands, for people who look their best early or late in the day. */
const HOUR: Partial<Record<Theme, number>> = { gothic: 0.24, neon: 0.22, hindu: 0.3, lions: 0.28, egyptian: 0.32, buddhist: 0.3, fire: 0.3, frontier: 0.36, safari: 0.32, ice: 0.3, maya: 0.6, harbour: 0.5, toy: 0.62, football: 0.55 };

/** The way round a list of places, always on to whichever is closest. */
const trailFrom = (start: [number, number], spots: [number, number][]): [number, number][] => {
  const [trail, left] = [[start], [...spots]];
  while (left.length > 0) {
    const [x, z] = trail.at(-1)!;
    const range = ([a, b]: [number, number]): number => Math.hypot(a - x, b - z);
    const next = left.reduce((best, p) => (range(p) < range(best) ? p : best));
    trail.push(next);
    left.splice(left.indexOf(next), 1);
  }
  return trail;
};

const STASHES: { name: string; description: string; look: 'chest' | 'pod' | 'buoy' }[] = [
  { name: 'Somebody’s savings', description: 'Buried under a rock marked “not here”.', look: 'chest' },
  { name: 'A lost parcel', description: 'The label says “keep dry”. It is addressed to nobody you know.', look: 'pod' },
  { name: 'A smuggler’s box', description: 'They will be back for it. You had better be quick.', look: 'chest' },
  { name: 'An old survey buoy', description: 'It has been saying “hello” into the wind for forty years. You say hello back.', look: 'buoy' },
  { name: 'A picnic that got out of hand', description: 'The sandwiches have gone. The silver is still here.', look: 'chest' },
];
const LOOT: Record<GroundKind, GoodId> = { terran: 'medicine', desert: 'relics', ice: 'crystals', lava: 'alloys', cloud: 'helium' };

/** Something hidden on every planet, away from everything on the map. */
const stashOn = ({ seed, kind, pads }: GroundDef): SystemDef['secrets'][number] => {
  const roll = createRng(seed ^ 0x0d_16_0d);
  let position: Spot = [0, 26, 9000];
  for (let n = 0; n < 60; n++) {
    const [a, r] = [roll() * Math.PI * 2, 5000 + roll() * 10_500];
    position = [Math.round(Math.sin(a) * r), 26, Math.round(Math.cos(a) * r)];
    if (pads.every((p) => Math.hypot(p.x - position[0], p.z - position[2]) > 1800)) break;
  }
  return { id: 'stash', ...STASHES[Math.floor(roll() * STASHES.length)]!, position, gives: { credits: 300 + Math.floor(roll() * 6) * 100, goods: { good: LOOT[kind], count: 3 } } };
};

/** True for planets with a surface to fly over. */
export const canLand = (planet: PlanetDef): planet is PlanetDef & { land: NonNullable<PlanetDef['land']>; kind: GroundKind } =>
  planet.shape === 'ball' &&   Boolean(planet.land) && planet.kind !== 'gas';

export const surfaceId = (system: string, planet: string): string => `${system}/${planet}`;

/**
 * The surface of a planet, dressed as a small system of its own, so that everything that works in space works there
 * too. In a system file the second number of a position on a planet is the height above the ground.
 */
export const surfaceOf = (system: Pick<SystemDef, 'id' | 'theme' | 'star' | 'sky' | 'factions' | 'people' | 'conversations' | 'planets'>, planet: PlanetDef): SystemDef => {
  if (!canLand(planet)) throw new Error(`Nobody can land on ${planet.id}`);
  const { land } = planet;
  const flat = (radius: number) => ({ position: [x, y, z] }: { position: Spot }) => (y < 300 ? [{ x, z, radius }] : []);
  const turn = (planet.seed % 360) * (Math.PI / 180);
  const sun: Spot = [Math.sin(turn) * 0.82, (system.theme && HOUR[system.theme]) ?? 0.46, Math.cos(turn) * 0.82];
  const before = {
    system: system.id, planet: planet.id, kind: planet.kind, seed: planet.seed, theme: system.theme, wet: land.wet, rugged: land.rugged, rows: land.rows, sun,
    pads: [
      ...land.stations.flatMap((s) => flat(STATION_REACH[s.design] + 60)(s)), ...land.derelicts.flatMap(flat(DERELICT_REACH)),
      // Ruins are placed by their middles, which are a long way up.
      ...land.ruins.map(({ position: [x, , z] }) => ({ x, z, radius: RUIN_REACH * 0.8 })),
    ],
  };
  const lie = createLie(before);
  const sights = placeSights(before, Math.max(0, system.planets.filter(canLand).findIndex((p) => p.id === planet.id)), lie);
  const home = land.stations[0]?.position ?? ARRIVAL;
  const def: GroundDef = {
    ...before, sights, trail: trailFrom([home[0], home[2]], sights.map(({ x, z }) => [x, z])),
    pads: [...before.pads, ...sights.map(({ x, z }) => ({ x, z, radius: SIGHT_ROOM }))],
  };
  const ground = createGround(def, lie);
  const raise = <T extends { position: Spot }>(place: T): T => {
    const [x, y, z] = place.position;
    return { ...place, position: [x, y + ground.surface(x, z), z] };
  };
  const stash = stashOn(def);
  const things = [...land.stations, ...land.ruins, ...land.derelicts];
  return {
    formatVersion: 1,
    peaceful: false,
    author: 'Uniting Space',
    id: surfaceId(system.id, planet.id),
    name: planet.name,
    description: land.description || planet.description,
    star: { ...system.star, position: [sun[0] * SUN_RANGE, sun[1] * SUN_RANGE, sun[2] * SUN_RANGE] },
    theme: system.theme,
    sky: system.sky,
    factions: system.factions,
    people: system.people,
    conversations: system.conversations,
    // Those belong to the system as a whole.
    stories: [],
    spawn: { position: raise({ position: ARRIVAL }).position, facing: things[0]?.id ?? system.star.id },
    planets: [], spheres: [], fields: [], wormholes: [], clouds: [], rings: [], comets: [], holes: [], freighters: [], trains: [], fortresses: [], birds: [], worms: [], secrets: [raise(stash)], warrens: [], images: [], mirrors: [],
    stations: land.stations.map(raise),
    raiders: land.raiders.map((r) => ({ ...raise(r), ...(r.route && { route: r.route.map((position) => raise({ position }).position) }) })),
    derelicts: land.derelicts.map(raise),
    ruins: land.ruins.map(raise),
    ground: def,
  };
};
