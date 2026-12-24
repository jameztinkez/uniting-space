import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { type Vec3, vec } from '../../sim/math';
import { type Land, type Stand, level } from '../../sim/race/land';
import type { Race } from '../../sim/race/race';
import type { Spot, Track } from '../../sim/race/track';
import { Kit, from } from './kit';
import { type Scenery, buildPads, buildRoad, chevrons, gantry, seats } from './scenery';
import type { Mood, RacePaints } from './shaders';

/** What a race looks like: its light, and everything round its track. */
export interface Place {
  mood: Mood;
  sun: Vector3;
  build(scene: Scene, race: Race, paints: RacePaints): Scenery;
}

export const TURN = Math.PI * 2;
export type Rng = () => number;
export const upright = (position: Vec3, facing = 0): Stand => ({
  position, up: vec(0, 1, 0), right: vec(Math.cos(facing), 0, -Math.sin(facing)), forward: vec(Math.sin(facing), 0, Math.cos(facing)),
});

/** A wide sheet, with smaller pieces near the middle, for the sea far below. */
export const buildSea = (scene: Scene, paints: RacePaints, kind: 'melt' | 'clouds' | 'water', height: number): Mesh => {
  const N = kind === 'clouds' ? 88 : 24;
  const positions: number[] = [];
  const indices: number[] = [];
  const spread = (i: number): number => {
    const t = (i / N) * 2 - 1;
    return Math.sign(t) * (Math.abs(t) * 1500 + Math.abs(t) ** 3 * 5200);
  };
  for (let b = 0; b <= N; b++) for (let a = 0; a <= N; a++) {
    positions.push(spread(a), 0, spread(b));
    if (a === N || b === N) continue;
    const i = b * (N + 1) + a;
    indices.push(i, i + 1, i + N + 1, i + 1, i + N + 2, i + N + 1);
  }
  const mesh = new Mesh('race-sea', scene);
  const data = new VertexData();
  Object.assign(data, { positions, indices });
  data.applyToMesh(mesh);
  mesh.material = paints.sea(kind, height);
  return mesh;
};

/** Metres from a place to the nearest bit of track, whatever the height, less half its width. */
export const roomAt = (track: Track, x: number, z: number): number => {
  let least = Infinity;
  for (let i = 0; i < track.spots.length; i += 5) {
    const { position: p, half } = track.spots[i]!;
    least = Math.min(least, Math.hypot(p.x - x, p.z - z) - half);
  }
  return least;
};

/** Places scattered round the track, none too near it or to each other. */
export const scatter = (track: Track, rng: Rng, count: number, near: number, far: number, apart: number): Vec3[] => {
  const found: Vec3[] = [];
  for (let tries = 0; found.length < count && tries < count * 40; tries++) {
    const { position: p, half } = track.spots[Math.floor(rng() * track.spots.length)]!;
    const [a, out] = [rng() * TURN, half + near + rng() * (far - near)];
    const [x, z] = [p.x + Math.sin(a) * out, p.z + Math.cos(a) * out];
    if (roomAt(track, x, z) < near || found.some((f) => Math.hypot(f.x - x, f.z - z) < apart)) continue;
    found.push(vec(x, p.y, z));
  }
  return found;
};

/** True where the track is about the right way up. */
export const isUp = (spot: Spot): boolean => spot.up.y > 0.55;

export const finish = (scene: Scene, kit: Kit, name: string, material: ReturnType<RacePaints['solid']>): Mesh => {
  const mesh = kit.build(name, scene);
  mesh.material = material;
  return mesh;
};

/** Hoops all the way round the track, closer together where it turns over. `each` draws one. */
export const hoops = (track: Track, each: (spot: Spot, i: number) => void): void => {
  let next = 260;
  let i = 0;
  for (let s = 0; s < track.length - 60; s += track.gap) {
    if (s < next) continue;
    const spot = track.at(s);
    each(spot, i++);
    next = s + (spot.up.y < 0.75 ? 84 : 250);
  }
};

/** The parts every place has: people by the start, lights over it, the road and what is painted on it. */
export const common = (scene: Scene, track: Track, paints: RacePaints, kit: Kit, rng: Rng, stone: readonly [string, string, string]): { meshes: Mesh[]; lights: Vec3[] } => {
  const crowd = new Kit();
  for (const [start, count, side] of [[-70, 5, 1], [-28, 6, -1]] as const) seats(kit, crowd, track, start, count, side, rng, paints.mood, stone);
  const lights = gantry(kit, track);
  chevrons(kit, track, 1 / 330);
  const people = finish(scene, crowd, 'race-crowd', paints.solid());
  return { meshes: [buildRoad(scene, track, paints), people, buildPads(scene, track, paints)], lights };
};

/** Places on the ground beside the road, from `near` to `far` metres past its edge. Never up on a cliff that is too steep to stand on. */
export const roadside = (track: Track, land: Land, rng: Rng, count: number, near: number, far: number): Stand[] => {
  const found: Stand[] = [];
  for (let tries = 0; found.length < count && tries < count * 12; tries++) {
    const spot = level(track.at(rng() * track.length));
    const { half } = track.at(0);
    const p = from(spot, (rng() < 0.5 ? -1 : 1) * (half + near + rng() * (far - near)), 0, 0);
    if (roomAt(track, p.x, p.z) < near - 3) continue;
    const y = land.ground(p.x, p.z);
    if (Math.abs(land.ground(p.x + 6, p.z) - y) > 4 || Math.abs(land.ground(p.x, p.z + 6) - y) > 4) continue;
    found.push(upright(vec(p.x, y - 0.6, p.z), rng() * TURN));
  }
  return found;
};
