import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { buildShip } from '../src/render/ship-model';
import { FINERY_IDS, GEAR_IDS, PARTS, PART_IDS, SHIP_SHAPE_IDS, starterLoadout } from '../src/sim/parts';

describe.each(SHIP_SHAPE_IDS.filter((shape) => shape !== 'standard' && shape !== 'sweetheart'))('leaves nothing floating beside the %s', (shape) => { it('from the showroom', () => {
  const scene = new Scene(new NullEngine());
  const CELL = 0.4;
  type Spot = readonly [number, number, number];
  /** Points all over a mesh, close together, so that big flat sides count as well as corners. */
  const surface = (mesh: AbstractMesh): Spot[] => {
    const [points, indices, at] = [mesh.getVerticesData(VertexBuffer.PositionKind)!, mesh.getIndices()!, mesh.computeWorldMatrix(true)];
    const corner = (i: number): Spot => Vector3.TransformCoordinates(Vector3.FromArray(points, indices[i]! * 3), at).asArray() as unknown as Spot;
    const spots: Spot[] = [];
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
      const far = (p: Spot, q: Spot): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      const many = Math.max(1, Math.ceil(Math.max(far(a, b), far(b, c), far(c, a)) / 0.3));
      for (let u = 0; u <= many; u++) for (let v = 0; v <= many - u; v++) spots.push([0, 1, 2].map((k) => (a[k]! * u + b[k]! * v + c[k]! * (many - u - v)) / many) as unknown as Spot);
    }
    return spots;
  };
  const key = (x: number, y: number, z: number): string => `${x},${y},${z}`;
  const cellOf = (p: Spot): Spot => p.map((n) => Math.round(n / CELL)) as unknown as Spot;
  const touches = (cells: Set<string>, spots: Spot[]): boolean => spots.some((p) => {
    const [x, y, z] = cellOf(p);
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dz of [-1, 0, 1]) if (cells.has(key(x + dx, y + dy, z + dz))) return true;
    return false;
  });
  const join = (cells: Set<string>, spots: Spot[]): void => { for (const p of spots) cells.add(key(...(cellOf(p) as [number, number, number]))); };
  /** Everything that is not joined to what is there already, directly or through something else that is. */
  const loose = (cells: Set<string>, meshes: AbstractMesh[]): string[] => {
    let left = meshes.map((m) => ({ name: m.name, spots: surface(m) }));
    for (let before = -1; before !== left.length;) {
      before = left.length;
      left = left.filter(({ spots }) => {
        const joined = touches(cells, spots);
        if (joined) join(cells, spots);
        return !joined;
      });
    }
    return left.map((m) => m.name);
  };
  const plain = { ...starterLoadout(), shape };
  const bare = buildShip(scene, plain);
  const [body, ...rest] = bare.root.getChildMeshes();
  const whole = new Set<string>();
  join(whole, surface(body!));
  const problems = loose(whole, rest);
  const count = rest.length + 1;
  bare.dispose();
  const check = (what: string, change: object, isPart: boolean): void => {
    const ship = buildShip(scene, { ...plain, ...change });
    const meshes = ship.root.getChildMeshes();
    // Extras are built last, on the same ship. Another part can change all of it.
    const cells = new Set(isPart ? [] : whole);
    if (isPart) join(cells, surface(meshes[0]!));
    const names = loose(cells, meshes.slice(isPart ? 1 : count));
    ship.dispose();
    if (names.length > 0) problems.push(`${what}: ${names.join()}`);
  };
  for (const id of PART_IDS.filter((id) => !PARTS[id].prize)) check(id, { parts: { ...plain.parts, [PARTS[id].slot]: id } }, true);
  for (const id of GEAR_IDS) check(id, { gear: [id] }, false);
  // Stars, a halo, and a cub who flies by himself are meant to be off the ship.
  for (const id of FINERY_IDS.filter((id) => !['constellation', 'halo', 'lion-cub'].includes(id))) check(id, { finery: [id] }, false);
  expect(problems).toEqual([]);
}, 30_000); });
