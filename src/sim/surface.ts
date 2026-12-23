import { type GroundDef, type GroundKind, createGround } from './ground';
import { DERELICT_REACH, STATION_REACH } from './hulls';
import { RUIN_REACH } from './ruins';
import type { PlanetDef, SystemDef } from './system';

type Spot = [number, number, number];

/** Where ships come out of the clouds, and how high. */
const ARRIVAL: Spot = [0, 1700, -8500];
/** The sun is far enough off that flying never changes where it is. */
const SUN_RANGE = 400_000;

/** True for planets with a surface to fly over. */
export const canLand = (planet: PlanetDef): planet is PlanetDef & { land: NonNullable<PlanetDef['land']>; kind: GroundKind } =>
  planet.shape === 'ball' &&   Boolean(planet.land) && planet.kind !== 'gas';

export const surfaceId = (system: string, planet: string): string => `${system}/${planet}`;

/**
 * The surface of a planet, dressed as a small system of its own, so that everything that works in space works there
 * too. In a system file the second number of a position on a planet is the height above the ground.
 */
export const surfaceOf = (system: Pick<SystemDef, 'id' | 'theme' | 'star' | 'sky' | 'factions' | 'people' | 'conversations'>, planet: PlanetDef): SystemDef => {
  if (!canLand(planet)) throw new Error(`Nobody can land on ${planet.id}`);
  const { land } = planet;
  const flat = (radius: number) => ({ position: [x, y, z] }: { position: Spot }) => (y < 300 ? [{ x, z, radius }] : []);
  const turn = (planet.seed % 360) * (Math.PI / 180);
  const sun: Spot = [Math.sin(turn) * 0.82, 0.46, Math.cos(turn) * 0.82];
  const def: GroundDef = {
    system: system.id, planet: planet.id, kind: planet.kind, seed: planet.seed, theme: system.theme, wet: land.wet, rugged: land.rugged, rows: land.rows, sun,
    pads: [
      ...land.stations.flatMap((s) => flat(STATION_REACH[s.design] + 60)(s)), ...land.derelicts.flatMap(flat(DERELICT_REACH)),
      // Ruins are placed by their middles, which are a long way up.
      ...land.ruins.map(({ position: [x, , z] }) => ({ x, z, radius: RUIN_REACH * 0.8 })),
    ],
  };
  const ground = createGround(def);
  const raise = <T extends { position: Spot }>(place: T): T => {
    const [x, y, z] = place.position;
    return { ...place, position: [x, y + ground.surface(x, z), z] };
  };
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
    planets: [], spheres: [], fields: [], wormholes: [], clouds: [], rings: [], comets: [], holes: [], freighters: [], trains: [], fortresses: [], birds: [], worms: [], secrets: [], warrens: [], images: [], mirrors: [],
    stations: land.stations.map(raise),
    raiders: land.raiders.map((r) => ({ ...raise(r), ...(r.route && { route: r.route.map((position) => raise({ position }).position) }) })),
    derelicts: land.derelicts.map(raise),
    ruins: land.ruins.map(raise),
    ground: def,
  };
};
