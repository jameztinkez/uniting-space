import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { type Quat, type Vec3, add, clamp, cross, fromRotationVector, mul, normalize, scale, standRotation, vec } from '../../sim/math';
import { EFFECTS, type Equipment, EQUIPMENT, type Shot } from '../../sim/race/equipment';
import type { Race } from '../../sim/race/race';
import { EQUIPMENT_COLOURS } from './equipment-colours';
import { Kit, ORIGIN } from './kit';
import type { RacePaints } from './shaders';

const DARK = '#1c1d27';
const PALE = '#f4f1e8';
const BLACK = '#0e0e13';
/** The arrows over whatever is worth flying through. Nothing dangerous is ever this colour. */
const GOOD = '#4dffa6';
const DANGER = '#ff2b2b';
/** Where the spikes of a mine point: the corners of a shape with twenty sides. */
const SPIKES = [-1, 1].flatMap((a) => [-1.618, 1.618].flatMap((b) => [vec(0, a, b), vec(a, b, 0), vec(b, 0, a)])).map(normalize);

/** A rocket: nose towards +Z, `l` long and `r` round. */
const rocket = (kit: Kit, x: number, l: number, r: number, hex: string): void => {
  kit.loft(ORIGIN, x, [[-l / 2, r * 0.8, r * 0.8, 0], [-l * 0.3, r, r, 0], [l * 0.16, r, r, 0]], PALE, 0.25);
  kit.loft(ORIGIN, x, [[l * 0.16, r, r, 0], [l * 0.36, r * 0.7, r * 0.7, 0], [l / 2, 0.03, 0.03, 0]], hex, 0.6);
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) kit.face([vec(x + a * r, b * r, -l * 0.18), vec(x + a * r * 2.3, b * r * 2.3, -l * 0.5), vec(x + a * r * 2.3, b * r * 2.3, -l * 0.56), vec(x + a * r, b * r, -l * 0.46)], hex, 0.6);
};

/** What each kind looks like, in a crate or on the loose. About 2 m across. */
const shapes: Record<Equipment, (kit: Kit, hex: string) => void> = {
  shield: (kit, hex) => {
    const plate = (size: number, z: number, colour: string, glow: number): void => kit.face(
      ([[-1, 0.95], [0, 1.2], [1, 0.95], [0.92, -0.1], [0, -1.35], [-0.92, -0.1]] as const).map(([x, y]) => vec(x * size, y * size, z)), colour, glow);
    for (const side of [-1, 1]) {
      plate(1.05, side * 0.14, hex, 0.9);
      plate(0.8, side * 0.2, DARK, 0);
      plate(0.5, side * 0.26, hex, 0.9);
    }
  },
  mine: (kit, hex) => {
    // A black ball with spikes all over, like the ones in the sea.
    kit.lathe(ORIGIN, [0, 0, 0], [[-0.85, 0.05], [-0.6, 0.6], [0, 0.85], [0.6, 0.6], [0.85, 0.05]], 8, BLACK);
    for (const way of SPIKES) {
      const side = normalize(cross(way, Math.abs(way.y) > 0.9 ? vec(1, 0, 0) : vec(0, 1, 0)));
      const other = cross(way, side);
      const foot = (i: number): Vec3 => add(scale(way, 0.7), add(scale(side, Math.cos(i * 2.094) * 0.24), scale(other, Math.sin(i * 2.094) * 0.24)));
      for (let i = 0; i < 3; i++) kit.face([foot(i), foot(i + 1), scale(way, 1.5)], hex, 0.85);
    }
  },
  rockets: (kit, hex) => {
    for (const x of [-0.55, 0.55]) rocket(kit, x, 2.6, 0.3, hex);
  },
  missile: (kit, hex) => rocket(kit, 0, 3.2, 0.46, hex),
  nuke: (kit, hex) => {
    kit.loft(ORIGIN, 0, [[-0.9, 0.5, 0.5, 0], [-0.4, 0.85, 0.85, 0], [0.5, 0.85, 0.85, 0], [1.25, 0.2, 0.2, 0]], hex, 0.45);
    kit.loft(ORIGIN, 0, [[-0.2, 0.9, 0.9, 0], [0.12, 0.9, 0.9, 0]], DARK, 0);
    kit.loft(ORIGIN, 0, [[-1.5, 0.75, 0.75, 0], [-1.15, 0.75, 0.75, 0]], DARK, 0);
  },
  cloak: (kit, hex) => {
    // A small ghost.
    const side = (z: number): void => {
      kit.face([vec(-0.85, -1.1, z), vec(-0.4, -0.75, z), vec(0, -1.1, z), vec(0.4, -0.75, z), vec(0.85, -1.1, z), vec(0.8, 0.4, z), vec(0.45, 1, z), vec(-0.45, 1, z), vec(-0.8, 0.4, z)], hex, 0.8);
      for (const x of [-0.3, 0.3]) kit.box(ORIGIN, [x, 0.15, z * 1.2], [0.24, 0.42, 0.04], DARK);
    };
    side(-0.14);
    side(0.14);
  },
  emp: (kit, hex) => {
    for (const z of [-0.12, 0.12]) {
      kit.face([vec(0.35, 1.3, z), vec(-0.75, -0.1, z), vec(-0.05, -0.1, z)], hex, 1);
      kit.face([vec(0.35, 1.3, z), vec(-0.05, -0.1, z), vec(0.1, 0.28, z)], hex, 1);
      kit.face([vec(-0.35, -1.3, z), vec(0.75, 0.2, z), vec(0.05, 0.2, z)], hex, 1);
      kit.face([vec(-0.35, -1.3, z), vec(0.05, 0.2, z), vec(-0.1, -0.2, z)], hex, 1);
    }
  },
};

/** Points down at something to collect, and can be read from both ends of the track. */
const arrow = (kit: Kit): void => {
  const layer = (grow: number, z: number, hex: string, glow: number): void => {
    kit.face([vec(-1.45 - grow * 1.6, 1.45 + grow, z), vec(1.45 + grow * 1.6, 1.45 + grow, z), vec(0, -grow * 1.5, z)], hex, glow);
    kit.face([vec(-0.6 - grow, 1.4, z), vec(0.6 + grow, 1.4, z), vec(0.6 + grow, 2.9 + grow, z), vec(-0.6 - grow, 2.9 + grow, z)], hex, glow);
  };
  for (const side of [-1, 1]) {
    layer(0.22, side * 0.05, DARK, 0);
    layer(0, side * 0.14, GOOD, 1);
  }
};

/** Red and black stripes in a ring, flat on the road round something that goes off. 1 m across the middle. */
const warning = (kit: Kit): void => {
  const at = (i: number, r: number): Vec3 => vec(Math.sin((i / 24) * Math.PI * 2) * r, 0, Math.cos((i / 24) * Math.PI * 2) * r);
  for (let i = 0; i < 24; i++) kit.face([at(i, 0.72), at(i + 1, 0.72), at(i + 1, 1), at(i, 1)], i % 4 < 2 ? DANGER : BLACK, i % 4 < 2 ? 1 : 0.4);
};

interface Loose {
  root: TransformNode;
  /** The stripes on the road below it. */
  ring: Mesh | null;
  bubble: Mesh | null;
}

interface Blast {
  mesh: Mesh;
  age: number;
  lasts: number;
  reach: number;
}

const turn = (node: TransformNode | Mesh, q: Quat): void => void node.rotationQuaternion!.copyFromFloats(q.x, q.y, q.z, q.w);

/** Draws what can be collected in a race, and everything let loose with it. */
export class EquipmentView {
  private readonly models: Record<Equipment, Mesh>;
  private readonly frames: Record<Equipment, Mesh>;
  private readonly crates: { root: TransformNode; symbol: TransformNode; arrow: Mesh; kind: Equipment | null; stand: Quat }[];
  private readonly loose = new Map<number, Loose>();
  private readonly blasts: Blast[] = [];
  private readonly paint: ShaderMaterial;
  private readonly bubbles = new Map<string, ShaderMaterial>();
  private readonly ball: Mesh;
  private readonly flame: Mesh;
  private readonly ring: Mesh;
  private time = 0;

  constructor(private readonly scene: Scene, private readonly paints: RacePaints, private readonly race: Race) {
    this.paint = paints.solid(0.5);
    const make = (build: (kit: Kit, hex: string) => void, name: string) => Object.fromEntries(EQUIPMENT.map((kind) => {
      const kit = new Kit();
      build(kit, EQUIPMENT_COLOURS[kind]);
      const mesh = kit.build(`${name}-${kind}`, scene);
      mesh.material = this.paint;
      mesh.setEnabled(false);
      return [kind, mesh];
    })) as Record<Equipment, Mesh>;
    this.models = Object.fromEntries(EQUIPMENT.map((kind) => [kind, make(shapes[kind], `held-${kind}`)[kind]])) as Record<Equipment, Mesh>;
    // An open six-sided frame, to fly through.
    this.frames = make((kit, hex) => {
      const at = (i: number, r: number, z: number): Vec3 => vec(Math.sin((i / 6) * Math.PI * 2) * r, Math.cos((i / 6) * Math.PI * 2) * r, z);
      for (let i = 0; i < 6; i++) {
        kit.face([at(i, 2.35, 0), at(i + 1, 2.35, 0), at(i + 1, 2.75, 0), at(i, 2.75, 0)], hex, 1);
        kit.face([at(i, 2.75, -0.3), at(i + 1, 2.75, -0.3), at(i + 1, 2.75, 0.3), at(i, 2.75, 0.3)], hex, 0.5);
      }
    }, 'frame');
    this.ball = CreateSphere('race-ball', { diameter: 2, segments: 16 }, scene);
    this.ball.isPickable = false;
    this.ball.setEnabled(false);
    const fire = new Kit();
    for (const [a, b] of [[1, 0], [0, 1]] as const) fire.face([vec(-a, -b, 0), vec(a, b, 0), vec(a * 0.2, b * 0.2, -9), vec(-a * 0.2, -b * 0.2, -9)], '#ffb35c', 1, [-1, 0, 1, 0, 1, 1, -1, 1]);
    this.flame = fire.build('race-exhaust', scene);
    this.flame.hasVertexAlpha = true;
    this.flame.material = paints.glow('flame', 1.7);
    this.flame.setEnabled(false);

    const single = (build: (kit: Kit) => void, name: string): Mesh => {
      const kit = new Kit();
      build(kit);
      const mesh = kit.build(name, scene);
      mesh.material = this.paint;
      mesh.setEnabled(false);
      return mesh;
    };
    const pointer = single(arrow, 'crate-arrow');
    this.ring = single(warning, 'race-warning');

    this.crates = race.crates.map(({ at, x }) => {
      const spot = race.track.at(at);
      const root = new TransformNode('crate', scene);
      const p = add(add(spot.position, scale(spot.right, x)), scale(spot.up, 3.1));
      root.position.set(p.x, p.y, p.z);
      const stand = standRotation(spot.forward, spot.up);
      root.rotationQuaternion = new Quaternion(stand.x, stand.y, stand.z, stand.w);
      root.scaling.setAll(1.2);
      const symbol = new TransformNode('crate-symbol', scene);
      symbol.parent = root;
      const over = pointer.clone('crate-arrow', null);
      over.position.set(p.x, p.y, p.z);
      over.rotationQuaternion = root.rotationQuaternion.clone();
      return { root, symbol, arrow: over, kind: null, stand };
    });
  }

  /** Something see-through, brighter round its edge. */
  bubble(hex: string, strength: number, own = false): ShaderMaterial {
    const key = `${hex}${strength}`;
    if (own) return this.paints.bubble(hex, strength);
    let made = this.bubbles.get(key);
    if (!made) this.bubbles.set(key, (made = this.paints.bubble(hex, strength)));
    return made;
  }

  /** A ball of light round somebody or something. */
  ballOf(hex: string, strength: number): Mesh {
    const mesh = this.ball.clone('race-bubble');
    mesh.makeGeometryUnique();
    mesh.material = this.bubble(hex, strength);
    mesh.setEnabled(true);
    return mesh;
  }

  /** Something going off at a place on the track, `reach` metres across. */
  burst(position: Vec3, hex: string, reach: number, lasts: number): void {
    const mesh = this.ball.clone('race-burst');
    mesh.material = this.bubble(hex, 1.6, true);
    mesh.position.set(position.x, position.y, position.z);
    mesh.scaling.setAll(0.1);
    mesh.setEnabled(true);
    this.blasts.push({ mesh, age: 0, lasts, reach });
  }

  private copy(kind: Equipment, parent: TransformNode, from = this.models): Mesh {
    const mesh = from[kind].clone('equipment', parent);
    mesh.setEnabled(true);
    return mesh;
  }

  /** `blend` is how far between the last step and the next. */
  update(seconds: number, step: number, blend: number): void {
    this.time += seconds;
    const { race, time } = this;
    race.crates.forEach((crate, i) => {
      const drawn = this.crates[i]!;
      const kind = crate.gone > 0 ? null : crate.kind;
      if (drawn.kind !== kind) {
        for (const child of drawn.root.getChildMeshes()) child.dispose();
        drawn.kind = kind;
        drawn.arrow.setEnabled(kind !== null);
        if (kind) {
          this.copy(kind, drawn.symbol).scaling.setAll(0.95);
          this.copy(kind, drawn.root, this.frames);
        }
      }
      drawn.symbol.rotation.y = time * 1.7 + i;
      drawn.symbol.position.y = Math.sin(time * 2 + i * 1.3) * 0.18;
      // Each row bobs together.
      const { x, y, z } = race.track.at(crate.at).up;
      const lift = 4.3 + Math.abs(Math.sin(time * 3.2)) * 0.9;
      drawn.arrow.position.set(drawn.root.position.x + x * lift, drawn.root.position.y + y * lift, drawn.root.position.z + z * lift);
    });

    const still = new Set(this.loose.keys());
    for (const shot of race.shots) {
      still.delete(shot.id);
      this.place(shot, this.loose.get(shot.id) ?? this.release(shot), (blend - 1) * step);
    }
    for (const id of still) {
      this.loose.get(id)!.root.dispose();
      this.loose.delete(id);
    }

    for (const blast of this.blasts) {
      blast.age += seconds;
      const t = clamp(blast.age / blast.lasts, 0, 1);
      blast.mesh.scaling.setAll(Math.max(0.1, blast.reach * (1 - (1 - t) ** 3)));
      (blast.mesh.material as ShaderMaterial).setFloat('strength', 1.6 * (1 - t) ** 1.5);
      if (t === 1) {
        this.paints.forget(blast.mesh.material as ShaderMaterial);
        blast.mesh.dispose();
      }
    }
    for (let i = this.blasts.length - 1; i >= 0; i--) if (this.blasts[i]!.age >= this.blasts[i]!.lasts) this.blasts.splice(i, 1);
  }

  private release(shot: Shot): Loose {
    const root = new TransformNode('shot', this.scene);
    root.rotationQuaternion = Quaternion.Identity();
    const kind: Equipment = shot.kind === 'rocket' ? 'missile' : shot.kind;
    const body = this.copy(kind, root);
    let [bubble, ring]: (Mesh | null)[] = [null, null];
    if (shot.kind === 'mine' || shot.kind === 'nuke') {
      body.scaling.setAll(shot.kind === 'nuke' ? 1.7 : 1.5);
      ring = this.ring.clone('race-warning', root);
      ring.setEnabled(true);
    }
    // No ball of light round a mine, or it looks like something to collect.
    if (shot.kind === 'nuke') {
      body.rotation.x = -Math.PI / 2;
      bubble = this.ballOf(EQUIPMENT_COLOURS.nuke, 0.75);
      bubble.parent = root;
    } else if (shot.kind === 'mine') {
      body.position.y = 0.2;
    } else {
      body.scaling.setAll(shot.kind === 'missile' ? 1.15 : 0.62);
      const flame = this.flame.clone('exhaust', root);
      flame.position.z = shot.kind === 'missile' ? -1.8 : -1;
      flame.scaling.set(shot.kind === 'missile' ? 0.75 : 0.42, shot.kind === 'missile' ? 0.75 : 0.42, shot.kind === 'missile' ? 1.2 : 0.8);
      flame.setEnabled(true);
    }
    const made = { root, ring, bubble };
    this.loose.set(shot.id, made);
    return made;
  }

  private place(shot: Shot, { root, ring, bubble }: Loose, behind: number): void {
    const spot = this.race.track.at(shot.at + shot.speed * behind);
    const p = add(add(spot.position, scale(spot.right, shot.x)), scale(spot.up, shot.height));
    root.position.set(p.x, p.y, p.z);
    const spin = shot.kind === 'mine' ? this.time * 1.5 : 0;
    turn(root, mul(standRotation(spot.forward, spot.up), fromRotationVector(vec(0, spin + (shot.way < 0 ? Math.PI : 0), shot.speed > 0 ? this.time * 5 : 0))));
    if (ring) {
      ring.position.y = 0.25 - shot.height;
      ring.scaling.setAll((shot.kind === 'nuke' ? 6 : 3.9) * (1 + 0.12 * Math.sin(shot.age * 9)));
    }
    if (!bubble) return;
    // The closer it is to going off, the faster it beats.
    const beat = (EFFECTS.nuke.fuse - shot.left) ** 2 * 6;
    bubble.scaling.setAll(5 * (0.8 + 0.35 * Math.max(0, Math.sin(beat))));
  }
}
