import { type Vec3, add, dot, normalize, scale, vec } from './math';
import type { Ground, GroundDef } from './ground';
import { createRng } from './rng';

/** Scenery is made for one square of land at a time, this many metres wide. */
export const PLOT = 800;
/** Trees or rocks tried for in each. */
const TRIES = 150;
/** Plots kept in memory. More than are ever drawn at once. */
const KEPT = 600;
/** Nothing stands taller than this, so ships any higher need not look. */
const TALLEST = 125;
/** Room a ship needs beside a trunk or a rock. */
const ROOM = 8;

/** A tree, spire or boulder: a cone standing on the ground, perhaps with its point cut off, perhaps leaning. */
export interface Prop {
  /** Its foot, a little under the ground. */
  foot: Vec3;
  wide: number;
  tall: number;
  /** How wide its top is, as a share of its foot, and how far that leans over. */
  top: number;
  lean: number;
  tree: boolean;
  /** From 0 to 1, for small differences in colour. */
  shade: number;
}

export type Scenery = (px: number, pz: number) => Prop[];

/** Slow changes over the land: how wet it is, from 0 to 1. */
export const damp = (x: number, z: number): number =>
  0.5 + 0.25 * Math.sin(x / 1130 + 1.7 * Math.sin(z / 1710)) + 0.25 * Math.sin(z / 890 + 1.3 * Math.sin(x / 2030 + 2));

const plant = ({ kind, rows, seed, pads }: GroundDef, height: Ground['height'], px: number, pz: number): Prop[] => {
  const props: Prop[] = [];
  const roll = createRng(seed ^ Math.imul(px, 73_856_093) ^ Math.imul(pz, 19_349_663));
  for (let n = 0; n < TRIES; n++) {
    const [a, b, c, d] = [roll(), roll(), roll(), roll()];
    // An orchard is planted in lines. Everything else grows where it likes.
    const x = (px + (rows ? (Math.floor(n / 25) + 0.5) / 6 : a)) * PLOT;
    const z = (pz + (rows ? ((n % 25) + 0.5) / 25 : b)) * PLOT;
    if (kind === 'terran' ? !rows && damp(x, z) < 0.35 + c * 0.4 : c > (kind === 'ice' ? 0.22 : 0.28)) continue;
    if (pads.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius * 1.15)) continue;
    const h = height(x, z);
    if (h < 9 || (kind === 'terran' && h > 760)) continue;
    const steep = Math.hypot(height(x + 10, z) - h, height(x, z + 10) - h) / 10;
    if (steep > (kind === 'terran' ? 0.5 : 0.9)) continue;
    const stand = (wide: number, tall: number, top: number, lean: number): void => void props.push({ foot: vec(x, h - 3, z), wide, tall, top, lean, tree: kind === 'terran', shade: a });
    if (kind === 'terran') {
      const tall = rows ? 24 : 15 + d * 17;
      stand(tall * 0.3, tall, 0, 0);
    } else if (kind === 'desert') stand(8 + d * 16, 18 + d * d * 95, 0.45, (a - 0.5) * 12);
    else if (kind === 'ice') stand(5 + d * 9, 22 + d * d * 80, 0, (a - 0.5) * 36);
    else stand(9 + d * 12, 14 + d * 60, 0.8, 0);
  }
  return props;
};

/** What stands on each plot of land. The same every time, for drawing as well as for flying into. */
export const createScenery = (def: GroundDef, height: Ground['height']): Scenery => {
  const plots = new Map<string, Prop[]>();
  return (px, pz) => {
    const key = `${px},${pz}`;
    let props = plots.get(key);
    if (!props) {
      props = plant(def, height, px, pz);
      plots.set(key, props);
      if (plots.size > KEPT) plots.delete(plots.keys().next().value!);
    }
    return props;
  };
};

interface Mover {
  position: Vec3;
  velocity: Vec3;
}

/**
 * Keeps something out of the scenery. A rock turns it aside and takes most of its speed; a treetop throws it up and
 * over, and takes less. Returns how fast it was going into whatever it hit.
 */
export const brush = (ground: Ground, mover: Mover): number => {
  const { x, y, z } = mover.position;
  if (y > ground.surface(x, z) + TALLEST + ROOM + 60) return 0;
  const reach = 45;
  let worst = 0;
  for (let px = Math.floor((x - reach) / PLOT); px <= Math.floor((x + reach) / PLOT); px++) {
    for (let pz = Math.floor((z - reach) / PLOT); pz <= Math.floor((z + reach) / PLOT); pz++) {
      for (const prop of ground.scenery(px, pz)) worst = Math.max(worst, strike(prop, mover));
    }
  }
  return worst;
};

const strike = ({ foot, wide, tall, top, lean, tree }: Prop, mover: Mover): number => {
  const { x, y, z } = mover.position;
  if (Math.abs(x - foot.x) > 60 || Math.abs(z - foot.z) > 60) return 0;
  const over = foot.y + tall + ROOM - y;
  if (over <= 0) return 0;
  const up = Math.min(1, Math.max(0, (y - foot.y) / tall));
  const [dx, dz] = [x - foot.x - lean * up, z - foot.z - lean * 0.4 * up];
  const range = Math.hypot(dx, dz);
  const deep = wide * (1 + (top - 1) * up) + ROOM - range;
  if (deep <= 0) return 0;
  // Dead centre, the way out is the way in.
  const { velocity } = mover;
  const [sx, sz] = range > 0.01 ? [dx / range, dz / range] : [-velocity.x, -velocity.z];
  const flat = Math.hypot(sx, sz) || 1;
  const [along, rise] = tree ? [0.5, 0.86] : [0.88, 0.47];
  const out = normalize(vec((sx / flat) * along, rise, (sz / flat) * along));
  const inward = Math.max(0, -dot(velocity, out));
  mover.position = add(mover.position, scale(out, Math.min(deep * along, over / rise)));
  mover.velocity = add(velocity, scale(out, inward));
  return inward;
};
