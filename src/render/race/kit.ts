import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { type Vec3, cross, normalize, sub, vec } from '../../sim/math';
import type { Stand } from '../../sim/race/land';

export const ORIGIN: Stand = { position: vec(), right: vec(1, 0, 0), up: vec(0, 1, 0), forward: vec(0, 0, 1) };

/** A point given as metres to the right, up and forwards of a stand. */
export const from = ({ position, right, up, forward }: Stand, x: number, y: number, z: number): Vec3 => vec(
  position.x + right.x * x + up.x * y + forward.x * z,
  position.y + right.y * x + up.y * y + forward.y * z,
  position.z + right.z * x + up.z * y + forward.z * z,
);

const rgb = new Map<string, [number, number, number]>();
const colourOf = (hex: string): [number, number, number] => {
  let c = rgb.get(hex);
  if (!c) {
    const { r, g, b } = Color3.FromHexString(hex);
    rgb.set(hex, (c = [r, g, b]));
  }
  return c;
};

/** Collects many simple shapes into one, so that the graphics chip draws them all at once. */
export class Kit {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colours: number[] = [];
  private readonly uvs: number[] = [];
  private readonly indices: number[] = [];

  /** Four corners in order round the edge. `glow` is how much of its own light it gives, and `uv` belongs to each corner. */
  face(corners: Vec3[], hex: string, glow = 0, uv: number[] = [0, 0, 0, 0, 0, 0, 0, 0]): void {
    const start = this.positions.length / 3;
    const n = normalize(cross(sub(corners[1]!, corners[0]!), sub(corners[2]!, corners[0]!)));
    const [r, g, b] = colourOf(hex);
    corners.forEach((p, i) => {
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(n.x, n.y, n.z);
      this.colours.push(r, g, b, glow);
      this.uvs.push(uv[i * 2] ?? 0, uv[i * 2 + 1] ?? 0);
    });
    for (let i = 1; i < corners.length - 1; i++) this.indices.push(start, start + i, start + i + 1);
  }

  /** A box standing on a point of `stand`, `size` wide, high and long. `sway` makes it jump, for people. */
  box(stand: Stand, at: [number, number, number], size: [number, number, number], hex: string, glow = 0, sway?: [number, number]): void {
    const [x, y, z] = at;
    const [w, h, l] = [size[0] / 2, size[1], size[2] / 2];
    const p = (a: number, b: number, c: number): Vec3 => from(stand, x + a * w, y + b * h, z + c * l);
    const uv = sway && [...sway, ...sway, ...sway, ...sway];
    this.face([p(-1, 1, -1), p(1, 1, -1), p(1, 1, 1), p(-1, 1, 1)], hex, glow, uv);
    for (const [a, c, d, e] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]] as const) this.face([p(a, 0, c), p(d, 0, e), p(d, 1, e), p(a, 1, c)], hex, glow, uv);
  }

  /** Something round, standing up, through rings given as [height, radius]. `twist` turns each ring against the one below. */
  lathe(stand: Stand, [x, y, z]: [number, number, number], rings: [number, number][], sides: number, hex: string, glow = 0, twist = 0): void {
    const at = (ring: number, i: number): Vec3 => {
      const [h, r] = rings[ring]!;
      const a = ((i + ring * twist) / sides) * Math.PI * 2;
      return from(stand, x + Math.sin(a) * r, y + h, z + Math.cos(a) * r);
    };
    for (let k = 1; k < rings.length; k++) for (let i = 0; i < sides; i++) this.face([at(k - 1, i), at(k - 1, i + 1), at(k, i + 1), at(k, i)], hex, glow);
  }

  /** A six-sided body through cross-sections given as [z, half width, half height, y], `x` to the side. */
  loft(stand: Stand, x: number, sections: [number, number, number, number][], hex: string, glow = 0): void {
    const ring = ([z, w, h, y]: [number, number, number, number]): Vec3[] =>
      ([[w, y], [w * 0.55, y + h], [-w * 0.55, y + h], [-w, y], [-w * 0.6, y - h], [w * 0.6, y - h]] as const).map(([a, b]) => from(stand, x + a, b, z));
    const rings = sections.map(ring);
    for (let s = 0; s < rings.length - 1; s++) for (let i = 0; i < 6; i++) this.face([rings[s]![i]!, rings[s]![(i + 1) % 6]!, rings[s + 1]![(i + 1) % 6]!, rings[s + 1]![i]!], hex, glow);
    this.face(rings[0]!, hex, glow);
    this.face(rings.at(-1)!, hex, glow);
  }

  build(name: string, scene: Scene): Mesh {
    const data = new VertexData();
    Object.assign(data, { positions: this.positions, normals: this.normals, colors: this.colours, uvs: this.uvs, indices: this.indices });
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    mesh.isPickable = false;
    mesh.hasVertexAlpha = false;
    return mesh;
  }
}
