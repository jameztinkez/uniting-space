import { awayFromWall, type Carve } from '../sim/carved';
import { vec } from '../sim/math';

/** A surface ready for the graphics card. */
export interface Shape {
  positions: Float32Array<ArrayBuffer>;
  normals: Float32Array<ArrayBuffer>;
  indices: Uint32Array<ArrayBuffer>;
}

/** Cells along each side of a block. Whole blocks with no wall in them are passed over. */
const BLOCK = 8;

/**
 * Wraps a mesh round a carved solid: one point in every small cube that the surface passes through, joined to its
 * neighbours. `cell` is the size of those cubes in metres.
 */
export const meshOf = (carve: Carve, cell: number): Shape => {
  const count = Math.ceil((carve.reach * 2) / cell / BLOCK) + 1;
  const start = (-count * BLOCK * cell) / 2;
  const at = (i: number): number => start + i * cell;
  const side = count * BLOCK + 1;
  const keyOf = (x: number, y: number, z: number): number => (x * side + y) * side + z;
  const points = new Map<number, number>();
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  /** Edges that cross the surface: the cell at their start, which way they run, and whether they start in the solid. */
  const crossings: [x: number, y: number, z: number, axis: 0 | 1 | 2, solid: boolean][] = [];
  const wide = BLOCK + 1;
  const free = new Float32Array(wide ** 3);
  const half = (BLOCK * cell * Math.sqrt(3)) / 2 + cell;
  for (let bx = 0; bx < count; bx++) for (let by = 0; by < count; by++) for (let bz = 0; bz < count; bz++) {
    const [ox, oy, oz] = [bx * BLOCK, by * BLOCK, bz * BLOCK];
    const mid = BLOCK / 2;
    if (Math.abs(carve.free(vec(at(ox + mid), at(oy + mid), at(oz + mid)))) > half) continue;
    for (let x = 0; x < wide; x++) for (let y = 0; y < wide; y++) for (let z = 0; z < wide; z++) {
      free[(x * wide + y) * wide + z] = carve.free(vec(at(ox + x), at(oy + y), at(oz + z)));
    }
    const value = (x: number, y: number, z: number): number => free[(x * wide + y) * wide + z]!;
    for (let x = 0; x < BLOCK; x++) for (let y = 0; y < BLOCK; y++) for (let z = 0; z < BLOCK; z++) {
      const here = value(x, y, z);
      // Each edge belongs to the cell it starts in.
      if (here < 0 !== value(x + 1, y, z) < 0) crossings.push([ox + x, oy + y, oz + z, 0, here < 0]);
      if (here < 0 !== value(x, y + 1, z) < 0) crossings.push([ox + x, oy + y, oz + z, 1, here < 0]);
      if (here < 0 !== value(x, y, z + 1) < 0) crossings.push([ox + x, oy + y, oz + z, 2, here < 0]);
      let [sx, sy, sz, n] = [0, 0, 0, 0];
      for (let e = 0; e < 12; e++) {
        const axis = e >> 2;
        const [u, v] = [e & 1, (e >> 1) & 1];
        const [ax, ay, az] = axis === 0 ? [0, u, v] : axis === 1 ? [u, 0, v] : [u, v, 0];
        const [cx, cy, cz] = [ax + (axis === 0 ? 1 : 0), ay + (axis === 1 ? 1 : 0), az + (axis === 2 ? 1 : 0)];
        const [a, b] = [value(x + ax, y + ay, z + az), value(x + cx, y + cy, z + cz)];
        if (a < 0 === b < 0) continue;
        const t = a / (a - b);
        sx += ax + (cx - ax) * t;
        sy += ay + (cy - ay) * t;
        sz += az + (cz - az) * t;
        n++;
      }
      if (n === 0) continue;
      let p = vec(at(ox + x + sx / n), at(oy + y + sy / n), at(oz + z + sz / n));
      const way = awayFromWall(carve, p);
      // Pull it on to the true surface, as far as it may go without leaving its cell.
      const off = Math.max(-cell / 2, Math.min(cell / 2, carve.free(p)));
      p = vec(p.x - way.x * off, p.y - way.y * off, p.z - way.z * off);
      points.set(keyOf(ox + x, oy + y, oz + z), positions.length / 3);
      positions.push(p.x, p.y, p.z);
      normals.push(way.x, way.y, way.z);
    }
  }
  for (const [x, y, z, axis, solid] of crossings) {
    const around = axis === 0 ? [[x, y - 1, z - 1], [x, y, z - 1], [x, y, z], [x, y - 1, z]]
      : axis === 1 ? [[x - 1, y, z - 1], [x - 1, y, z], [x, y, z], [x, y, z - 1]]
      : [[x - 1, y - 1, z], [x, y - 1, z], [x, y, z], [x - 1, y, z]];
    const corners = around.map(([i, j, k]) => points.get(keyOf(i!, j!, k!)));
    if (corners.some((c) => c === undefined)) continue;
    const [a, b, c, d] = corners as [number, number, number, number];
    if (solid) indices.push(a, b, c, a, c, d);
    else indices.push(a, c, b, a, d, c);
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices) };
};

/** Fine enough to show the narrowest tunnel as round, without filling the graphics card. */
export const cellFor = ({ reach, tunnels }: Carve): number => Math.max(reach / 75, Math.min(reach / 45, ...tunnels.map((t) => t.bore / 2.4)));
