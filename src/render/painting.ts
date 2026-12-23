import type { PlanetDef, SystemDef } from '../sim/system';
import { type Carve, carvingsIn } from '../sim/carved';
import { length, vec } from '../sim/math';
import { type Shape, cellFor, meshOf } from './nets';
import { createNoise, layered } from './noise';

type Rgb = [number, number, number];
type Paint = (x: number, y: number, z: number) => Rgb;

const hexToRgb = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export const smooth = (lo: number, hi: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** Blends through a list of [position, colour] stops. */
const ramp = (stops: [number, Rgb][], v: number): Rgb => {
  let previous = stops[0]!;
  for (const stop of stops) {
    if (v <= stop[0]) {
      const span = stop[0] - previous[0];
      return span > 0 ? mix(previous[1], stop[1], (v - previous[0]) / span) : stop[1];
    }
    previous = stop;
  }
  return previous[1];
};

/** A finished picture, ready to become a texture. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array<ArrayBuffer>;
}

/** Paints a wrap-around sphere map by sampling 3D space, so there is no seam or pinching. */
const paintSphere = (width: number, paint: Paint): Pixels => {
  const height = width / 2;
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const latitude = ((row + 0.5) / height - 0.5) * Math.PI;
    const y = Math.sin(latitude);
    const ring = Math.cos(latitude);
    for (let column = 0; column < width; column++) {
      const longitude = (column / width) * Math.PI * 2;
      const colour = paint(ring * Math.cos(longitude), y, ring * Math.sin(longitude));
      const i = (row * width + column) * 4;
      data[i] = colour[0];
      data[i + 1] = colour[1];
      data[i + 2] = colour[2];
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
};

const terran = (seed: number): Paint => {
  const land = createNoise(seed);
  const cloud = createNoise(seed + 1);
  const stops: [number, Rgb][] = [
    [0.0, [8, 28, 62]],
    [0.46, [16, 62, 104]],
    [0.505, [42, 122, 138]],
    [0.515, [176, 164, 118]],
    [0.55, [78, 108, 58]],
    [0.64, [58, 82, 46]],
    [0.72, [112, 98, 78]],
    [0.8, [226, 226, 222]],
  ];
  return (x, y, z) => {
    const h = layered(land, 6, x * 2.1 + 9, y * 2.1 + 9, z * 2.1 + 9);
    let colour = ramp(stops, h);
    const pole = Math.abs(y) + (h - 0.5) * 0.5;
    colour = mix(colour, [232, 240, 244], smooth(0.84, 0.92, pole));
    const warp = cloud(x * 3 + 5, y * 3 + 5, z * 3 + 5);
    const c = layered(cloud, 5, x * 3 + warp * 1.6 + 20, y * 6 + 20, z * 3 + warp * 1.6 + 20);
    return mix(colour, [246, 247, 248], smooth(0.52, 0.72, c) * 0.88);
  };
};

const rocky = (seed: number, stops: [number, Rgb][], frequency: number): Paint => {
  const noise = createNoise(seed);
  return (x, y, z) => {
    const bend = noise(x * 2 + 3, y * 2 + 3, z * 2 + 3) * 1.4;
    const h = layered(noise, 6, x * frequency + bend + 9, y * frequency * 1.5 + 9, z * frequency + bend + 9);
    return ramp(stops, h);
  };
};

const lava = (seed: number): Paint => {
  const noise = createNoise(seed);
  return (x, y, z) => {
    const h = layered(noise, 5, x * 3 + 9, y * 3 + 9, z * 3 + 9);
    const crust = ramp([[0.3, [30, 22, 22]], [0.7, [82, 64, 58]]], h);
    // Cracks follow the line where the noise crosses its midpoint.
    const crack = 1 - Math.abs(layered(noise, 4, x * 4 + 30, y * 4 + 30, z * 4 + 30) - 0.5) * 2;
    return mix(crust, [255, 128, 40], smooth(0.93, 0.995, crack));
  };
};

const gas = (seed: number): Paint => {
  const noise = createNoise(seed);
  const stops: [number, Rgb][] = [
    [0.2, [122, 84, 66]],
    [0.38, [196, 152, 112]],
    [0.5, [232, 208, 172]],
    [0.62, [178, 122, 86]],
    [0.8, [240, 226, 200]],
  ];
  return (x, y, z) => {
    const swirl = layered(noise, 5, x * 3 + 9, y * 9 + 9, z * 3 + 9) - 0.5;
    const band = layered(noise, 3, 4.5, (y + swirl * 0.16) * 7 + 40, 4.5);
    return ramp(stops, band + swirl * 0.12);
  };
};

const CLOUDS: [number, Rgb][] = [
  [0.25, [112, 96, 128]],
  [0.42, [166, 142, 160]],
  [0.56, [196, 178, 184]],
  [0.68, [214, 202, 200]],
  [0.74, [104, 118, 78]],
];
const DESERT: [number, Rgb][] = [
  [0.25, [92, 50, 34]],
  [0.45, [168, 100, 60]],
  [0.58, [206, 150, 96]],
  [0.75, [234, 200, 150]],
];
const ICE: [number, Rgb][] = [
  [0.25, [70, 106, 134]],
  [0.45, [140, 176, 196]],
  [0.56, [206, 224, 232]],
  [0.75, [244, 248, 250]],
];

const paintPlanet = (planet: PlanetDef): Pixels => paintSphere(1024, paintOf(planet));

/** Plain white, a little warmer here and cooler there. The panels themselves are too fine for a picture. */
const panels = (seed: number): Paint => {
  const noise = createNoise(seed);
  return (x, y, z) => mix([206, 216, 224], [240, 238, 232], noise(x * 2 + 9, y * 2 + 9, z * 2 + 9));
};

/** Bright bands of paint, turned on a lathe, with the grain showing through and a star at each end. */
const wood = (seed: number): Paint => {
  const noise = createNoise(seed);
  const paints: Rgb[] = [[204, 44, 34], [242, 188, 38], [34, 92, 188], [44, 146, 70], [236, 226, 204], [226, 116, 34]];
  return (x, y, z) => {
    const band = Math.floor((y + 1) * 4.5 + seed);
    const edge = Math.abs(((y + 1) * 4.5 + seed) % 1 - 0.5);
    const grain = noise(x * 5 + 9, y * 46 + 9, z * 5 + 9);
    const turn = Math.atan2(z, x);
    let colour = paints[((band % 6) + 6) % 6]!;
    if (Math.abs(y) > 0.8) colour = Math.sqrt(1 - y * y) < 0.32 + 0.15 * Math.cos(turn * 5) ? paints[1]! : paints[0]!;
    // Spots round every second band.
    else if (band % 2 === 0 && Math.hypot((((turn / Math.PI) * 9) % 1 + 1) % 1 - 0.5, (((y + 1) * 4.5 + seed) % 1 - 0.5) * 0.7) < 0.26) colour = paints[4]!;
    if (edge > 0.47) colour = [150, 104, 60];
    // Worn back to the wood here and there.
    const worn = noise(x * 9 + 30, y * 9 + 30, z * 9 + 30);
    return mix(mix(colour, [190, 140, 86], smooth(0.7, 0.78, worn)), [70, 44, 26], (grain - 0.35) * 0.3);
  };
};

/** Soft and blotchy, like the inside of a mouth. */
const flesh = (seed: number): Paint => {
  const noise = createNoise(seed);
  return (x, y, z) => {
    const blotch = layered(noise, 4, x * 2.6 + 9, y * 2.6 + 9, z * 2.6 + 9);
    const fold = 1 - Math.abs(layered(noise, 3, x * 3.4 + 30, y * 3.4 + 30, z * 3.4 + 30) - 0.5) * 2;
    return mix(ramp([[0.3, [120, 38, 48]], [0.5, [186, 84, 82]], [0.7, [222, 138, 122]]], blotch), [70, 16, 30], smooth(0.9, 0.99, fold) * 0.7);
  };
};

/** An eye that looks along +Y, the way out of the top of the picture, where the picture is at its sharpest. */
const eye = (seed: number): Paint => {
  const noise = createNoise(seed);
  const [dark, bright]: Rgb[] = [[40, 74, 40], [214, 176, 62]];
  return (x, y, z) => {
    const off = Math.acos(Math.min(1, Math.max(-1, y)));
    const turn = Math.atan2(z, x);
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const streak = noise(c * 14 + 40, off * 3 + 4, s * 14 + 40) * 0.6 + noise(c * 34 + 60, off * 5 + 4, s * 34 + 60) * 0.4;
    const iris = mix(mix(dark!, bright!, smooth(0.3, 0.7, streak + (0.42 - off) * 0.5)), [24, 30, 20], smooth(0.5, 0.57, off));
    // Veins creep in from the back, and never get as far as the middle.
    const vein = 1 - Math.abs(layered(noise, 4, x * 4 + 30, y * 4 + 30, z * 4 + 30) - 0.5) * 2;
    const white = mix(mix([238, 230, 216], [206, 120, 104], smooth(1, 2.1, off)), [168, 34, 40], smooth(0.955, 0.995, vein) * smooth(0.7, 1.2, off));
    return mix(mix([8, 6, 8], iris, smooth(0.2, 0.225, off)), white, smooth(0.57, 0.61, off));
  };
};

const GOLDEN = (1 + Math.sqrt(5)) / 2;
const unit = ([x, y, z]: Rgb): Rgb => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
const turns = ([x, y, z]: Rgb): Rgb[] => [[x, y, z], [z, x, y], [y, z, x]];
const signs = (list: Rgb[]): Rgb[] => [...new Map(list.flatMap(([x, y, z]) => [1, -1].flatMap((a) => [1, -1].flatMap((b) => [1, -1].map((c): Rgb => [x * a, y * b, z * c]))))
  .map((p) => [p.map((n) => (n + 0).toFixed(3).replace('-0.000', '0.000')).join(), p])).values()];
/** The middles of the twelve patches of a football that have five sides, and the twenty that have six. */
const FIVES = signs(turns([0, 1, GOLDEN])).map(unit);
const SIXES = [...signs([[1, 1, 1]]), ...signs(turns([0, 1 / GOLDEN, GOLDEN]).map(([x, y, z]): Rgb => [y, x, z]))].map(unit);

/** Thirty-two patches of leather, sewn together and kicked about. */
const football = (seed: number, patches: string): Paint => {
  const noise = createNoise(seed);
  const dark: Rgb = [1, 3, 5].map((i) => parseInt(patches.slice(i, i + 2), 16)) as Rgb;
  return (x, y, z) => {
    // The patches are flat, and those with five sides are a little further out. Whichever is met first is the one that shows.
    let [first, second, isFive] = [0, 0, false];
    const meet = (reach: number, five: boolean): void => {
      if (reach > first) [first, second, isFive] = [reach, first, five];
      else if (reach > second) second = reach;
    };
    for (const [a, b, c] of FIVES) meet((x * a + y * b + z * c) / 0.9393, true);
    for (const [a, b, c] of SIXES) meet((x * a + y * b + z * c) / 0.9149, false);
    const scuff = layered(noise, 4, x * 6 + 9, y * 6 + 9, z * 6 + 9);
    const mud = layered(noise, 4, x * 2.2 + 30, y * 2.2 + 30, z * 2.2 + 30);
    const leather = mix(isFive ? dark : [240, 239, 232], [142, 136, 122], smooth(0.56, 0.76, scuff) * 0.3);
    return mix(mix(leather, [104, 84, 54], smooth(0.62, 0.78, mud) * 0.35), [52, 50, 48], smooth(0.011, 0.005, first - second));
  };
};

/** A black and white cat, looking along +Y. Its forehead is towards -Z. */
const cat = (seed: number): Paint => {
  const noise = createNoise(seed);
  const [black, white, nose]: Rgb[] = [[20, 20, 24], [244, 244, 242], [232, 146, 164]];
  return (x, y, z) => {
    const fur = noise(x * 40 + 60, y * 40 + 60, z * 40 + 60) * 0.12;
    if (y < 0) return mix(black!, white!, fur * 0.5);
    const [u, v] = [Math.abs(x), -z];
    const near = (cu: number, cv: number, ru: number, rv: number): number => Math.hypot((u - cu) / ru, (v - cv) / rv);
    // White round the mouth, with a stripe that runs up between the eyes.
    const pale = Math.max(smooth(1.04, 0.98, near(0, -0.42, 0.44, 0.36)), v > -0.3 && v < 0.62 ? smooth(0.02, 0, u - 0.17 * (0.62 - v)) : 0);
    let colour = mix(mix(black!, [70, 70, 76], fur), mix(white!, [190, 190, 192], fur), pale);
    const eye = near(0.36, 0.13, 0.17, 0.135);
    colour = mix(colour, [226, 232, 224], smooth(1.03, 0.97, eye));
    if (eye < 0.97) colour = mix(colour, [8, 8, 10], smooth(1.1, 0.95, near(0.36, 0.13, 0.05, 0.12)));
    colour = mix(colour, [255, 255, 255], smooth(1.3, 0.7, near(0.4, 0.18, 0.03, 0.03)));
    colour = mix(colour, nose!, smooth(-0.008, 0.008, Math.min(-0.13 - v, (v + 0.25) * 0.75 - u)));
    // A mouth like a letter that nobody can decide on, and three whiskers a side.
    const lip = Math.abs(Math.hypot(u - 0.09, v + 0.33) - 0.09);
    const whisker = u > 0.2 && u < 0.86 ? Math.min(...[-1, 0, 1].map((i) => Math.abs(v + 0.36 - i * (0.05 + (u - 0.2) * 0.3)))) : 1;
    const line = Math.min(v < -0.33 ? lip : 1, v < -0.24 && v > -0.34 ? u : 1);
    colour = mix(colour, black!, smooth(0.02, 0.008, line));
    return mix(colour, mix(white!, [60, 60, 66], pale), smooth(0.015, 0.005, whisker));
  };
};

/** A lion, looking along +Y like the cat. Its mane is not painted on. */
const lion = (seed: number): Paint => {
  const noise = createNoise(seed);
  const [gold, cream, brown]: Rgb[] = [[222, 164, 78], [246, 220, 170], [92, 48, 22]];
  return (x, y, z) => {
    const fur = layered(noise, 3, x * 14 + 60, y * 14 + 60, z * 14 + 60);
    const coat = mix(gold!, [196, 132, 56], fur);
    if (y < 0) return coat;
    const [u, v] = [Math.abs(x), -z];
    const near = (cu: number, cv: number, ru: number, rv: number): number => Math.hypot((u - cu) / ru, (v - cv) / rv);
    let colour = mix(coat, cream!, smooth(1.15, 0.9, near(0.13, -0.36, 0.27, 0.22)));
    colour = mix(colour, cream!, smooth(1.1, 0.8, near(0, -0.56, 0.2, 0.16)));
    // A broad nose, with a paler bridge that runs up to the forehead.
    colour = mix(colour, cream!, smooth(0.13, 0.07, u) * smooth(0.5, 0.2, v) * smooth(-0.2, -0.1, v) * 0.45);
    colour = mix(colour, brown!, smooth(-0.01, 0.01, Math.min(-0.12 - v, (v + 0.27) * 1.15 - u)));
    // Kind eyes, with a dark line round them and a bit of light in each.
    const eye = near(0.31, 0.1, 0.12, 0.1);
    colour = mix(colour, brown!, smooth(1.3, 1.18, eye));
    colour = mix(colour, [238, 178, 52], smooth(1.03, 0.95, eye));
    colour = mix(colour, [24, 14, 8], smooth(1.1, 0.95, near(0.31, 0.1, 0.06, 0.066)));
    colour = mix(colour, [255, 255, 255], smooth(1.3, 0.7, near(0.335, 0.135, 0.024, 0.024)));
    // A smile, and freckles where the whiskers start.
    const lip = Math.abs(Math.hypot(u - 0.13, v + 0.33) - 0.13);
    const line = Math.min(v < -0.35 ? lip : 1, v < -0.24 && v > -0.35 ? u : 1);
    colour = mix(colour, brown!, smooth(0.022, 0.01, line));
    for (const [cu, cv] of [[0.17, -0.31], [0.24, -0.34], [0.2, -0.38], [0.28, -0.29]] as const) colour = mix(colour, brown!, smooth(1.3, 0.8, near(cu, cv, 0.011, 0.011)));
    return colour;
  };
};

/** Feathers all over, laid like the tiles of a roof, each with an eye. */
const peacock = (seed: number): Paint => {
  const noise = createNoise(seed);
  const [deep, green, gold, teal, blue]: Rgb[] = [[10, 62, 84], [24, 128, 96], [214, 158, 52], [26, 178, 196], [16, 22, 104]];
  return (x, y, z) => {
    const sway = (layered(noise, 3, x * 3 + 9, y * 3 + 9, z * 3 + 9) - 0.5) * 0.05;
    const tall = Math.asin(Math.max(-1, Math.min(1, y))) / Math.PI + 0.5 + sway;
    const turn = Math.atan2(z, x) / (Math.PI * 2) + 0.5;
    let colour = deep!;
    // Two rows at a time can reach any point. The one below lies on top.
    const rows = 13;
    for (const row of [Math.floor(tall * rows) + 1, Math.floor(tall * rows)]) {
      const middle = (row + 0.35) / rows;
      const many = Math.max(3, Math.round(24 * Math.sin(Math.min(1, Math.max(0, middle)) * Math.PI)));
      const at = turn * many + (row % 2) * 0.5;
      const [u, v] = [(at - Math.floor(at) - 0.5) * 2, (tall - middle) * rows];
      const edge = Math.hypot(u * 0.98, v < 0 ? v * 1.1 : v * 0.8);
      if (v > 0.35 && edge > 1) continue;
      const barb = 0.5 + 0.5 * Math.sin((v - Math.abs(u)) * 40);
      const feather = mix(mix(deep!, green!, 0.4 + barb * 0.6), gold!, smooth(0.13, 0.03, Math.abs(edge - 0.93)) * 0.55);
      colour = mix(colour, feather, smooth(1.02, 0.96, edge));
      const eye = Math.hypot(u, (v + 0.12) * 1.05);
      colour = mix(colour, gold!, smooth(0.52, 0.46, eye));
      colour = mix(colour, teal!, smooth(0.38, 0.33, eye));
      colour = mix(colour, blue!, smooth(0.22, 0.17, Math.hypot(u, v + 0.16)));
    }
    return colour;
  };
};

/** The front of a knee, looking along +Y, with a sticking plaster on it. */
const knee = (seed: number): Paint => {
  const noise = createNoise(seed);
  return (x, y, z) => {
    let colour = mix([226, 198, 184], [206, 170, 156], layered(noise, 4, x * 3 + 9, y * 3 + 9, z * 3 + 9));
    if (y < 0) return colour;
    // The creases on each side of the kneecap, like brackets.
    const ring = Math.abs(Math.hypot(x, z * 0.86) - 0.52);
    colour = mix(colour, [168, 122, 110], smooth(0.05, 0, ring) * smooth(0.2, 0.42, Math.abs(x)) * 0.8);
    colour = mix(colour, [240, 214, 200], smooth(0.44, 0.1, Math.hypot(x, z)) * 0.6);
    for (const turn of [0.7, -0.75]) {
      const [a, b] = [Math.abs(x * Math.cos(turn) + z * Math.sin(turn)), Math.abs(z * Math.cos(turn) - x * Math.sin(turn))];
      const edge = 0.1 - Math.hypot(Math.max(0, a - 0.26), b);
      const hole = a < 0.1 ? 1 : Math.hypot((a * 18) % 1 - 0.5, (b * 18) % 1 - 0.5);
      const strip = mix(a < 0.09 ? [252, 252, 250] : [240, 236, 228], [168, 156, 146], smooth(0.3, 0.14, hole));
      colour = mix(mix(colour, [140, 116, 106], smooth(-0.016, 0, edge) * 0.8), strip, smooth(0, 0.01, edge));
    }
    return colour;
  };
};

/** A building brick: cream sides with a painted frame, and a star in the middle of each. */
const brick = (seed: number): Paint => {
  const noise = createNoise(seed);
  const paints: Rgb[] = [[214, 48, 36], [34, 96, 196], [44, 154, 74]];
  return (x, y, z) => {
    const [a, b, c] = [Math.abs(x), Math.abs(y), Math.abs(z)];
    const most = Math.max(a, b, c);
    const [side, across, up] = a === most ? [0, z, y] : b === most ? [1, x, z] : [2, x, y];
    const [u, v] = [across / most, up / most];
    const star = Math.hypot(u, v) - (0.36 + 0.13 * Math.sin(Math.atan2(v, u) * 5));
    const frame = Math.max(Math.abs(u), Math.abs(v));
    const paint = Math.max(smooth(0.02, -0.02, star), smooth(0.74, 0.78, frame));
    const grain = noise(x * 5 + 9, y * 40 + 9, z * 5 + 9);
    const worn = noise(x * 9 + 30, y * 9 + 30, z * 9 + 30);
    return mix(mix(mix([240, 226, 194], paints[side]!, paint), [190, 140, 86], smooth(0.72, 0.8, worn)), [70, 44, 26], (grain - 0.35) * 0.25);
  };
};

const paintOf = (planet: PlanetDef): Paint => {
  if (planet.skin === 'panels') return panels(planet.seed);
  if (planet.skin === 'flesh') return flesh(planet.seed);
  if (planet.skin === 'eye') return eye(planet.seed);
  if (planet.skin === 'cat') return cat(planet.seed);
  if (planet.skin === 'lion') return lion(planet.seed);
  if (planet.skin === 'peacock') return peacock(planet.seed);
  if (planet.skin === 'knee') return knee(planet.seed);
  if (planet.skin === 'football') return football(planet.seed, planet.patches);
  if (planet.skin === 'wood') return planet.shape === 'cube' ? brick(planet.seed) : wood(planet.seed);
  const paints: Record<PlanetDef['kind'], () => Paint> = {
    terran: () => terran(planet.seed),
    desert: () => rocky(planet.seed, DESERT, 2.4),
    ice: () => rocky(planet.seed, ICE, 3),
    lava: () => lava(planet.seed),
    cloud: () => rocky(planet.seed, CLOUDS, 3.2),
    gas: () => gas(planet.seed),
  };
  return paints[planet.kind]();
};

/** The skin of a planet, wrapped over whatever shape it is. Inside, there is dark rock that gets hotter with depth. */
const paintShape = ({ positions }: Shape, { skin, reach }: Carve, planet: PlanetDef): Float32Array<ArrayBuffer> => {
  const paint = paintOf(planet);
  const colours = new Float32Array((positions.length / 3) * 4);
  for (let i = 0; i < positions.length / 3; i++) {
    const at = vec(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!);
    const out = skin?.(at);
    const depth = 1 - length(at) / reach;
    const [r, g, b] = out ? paint(out.x, out.y, out.z) : mix([74, 60, 54], [150, 62, 34], smooth(0.35, 0.85, depth));
    colours.set([r / 255, g / 255, b / 255, out ? 0 : smooth(0.05, 0.75, depth)], i * 4);
  }
  return colours;
};

const paintStar = ({ colour, look }: { colour: string; look?: SystemDef['star']['look'] }): Pixels => {
  const base = hexToRgb(colour);
  const noise = createNoise(1);
  return paintSphere(512, (x, y, z) => {
    const cell = layered(noise, 4, x * 14 + 40, y * 14 + 40, z * 14 + 40);
    // A heart keeps to its own colour.
    if (look === 'heart') return mix(mix(base, [0, 0, 0], 0.3), mix(base, [255, 255, 255], 0.35), smooth(0.25, 0.75, cell));
    return mix(mix(base, [255, 150, 60], 0.2), [255, 246, 226], smooth(0.2, 0.75, cell));
  });
};

/** One feather of a peacock. `u` is across, `v` is up, and its eye is about 1 wide. Returns its colour, and how much of it there is. */
const featherAt = (u: number, v: number, wave: number): [Rgb, number] => {
  const eye = Math.hypot(u * 1.15, v < 0 ? v * 0.8 : v);
  let colour: Rgb = [22, 118, 92];
  // Barbs, that sweep up and out from the stem.
  const barb = 0.5 + 0.5 * Math.sin((v - Math.abs(u) * 1.5 + wave * 0.16) * 34);
  const wide = smooth(-5.6, -1.4, v) * 0.95 + 0.34;
  let much = smooth(wide, wide * 0.3, Math.abs(u)) * smooth(-6.2, -4.2, v) * smooth(1.25, 0.7, v) * (0.28 + barb * 0.5);
  if (v < 0.2) {
    colour = mix(colour, [212, 170, 70], smooth(0.05, 0.01, Math.abs(u + Math.sin(v * 0.7) * 0.05)));
    much = Math.max(much, smooth(0.05, 0.01, Math.abs(u + Math.sin(v * 0.7) * 0.05)) * smooth(-6.2, -4.5, v));
  }
  if (eye < 1.1) {
    const ring = (at: number, soft = 0.05): number => smooth(at + soft, at - soft, eye);
    colour = mix(mix(mix(mix(colour, [150, 168, 50], ring(0.98)), [196, 112, 34], ring(0.82)), [24, 168, 190], ring(0.6)), [18, 26, 120], smooth(0.36, 0.28, Math.hypot(u, v + 0.12 + Math.max(0, 0.16 - Math.abs(u)) * -0.9)));
    much = Math.max(much, ring(1, 0.1) * (0.72 + barb * 0.14));
  }
  return [colour, much];
};

/** Faint drifts of colour behind the stars. */
const paintNebula = ({ colour, glow: second, seed, figure }: SystemDef['sky']): Pixels => {
  const base = hexToRgb(colour);
  const other: Rgb = second ? hexToRgb(second) : [150, 84, 70];
  const noise = createNoise(seed);
  return paintSphere(1024, (x, y, z) => {
    const bend = layered(noise, 3, x * 1.5 + 9, y * 1.5 + 9, z * 1.5 + 9) * 2.2;
    const cloud = layered(noise, 5, x * 1.7 + bend + 20, y * 2.6 + 20, z * 1.7 + bend + 20);
    const glow = smooth(0.46, 0.8, cloud);
    const warm = noise(x + 50, y + 50, z + 50);
    const tint = mix(base, other, second ? smooth(0.36, 0.64, warm) : smooth(0.45, 0.8, warm));
    const sky = mix([4, 5, 10], tint, glow * 0.62);
    if (figure !== 'feather') return sky;
    // Three of them, fanned out over the horizon ahead and behind, and larger than anything else there is.
    let best: [Rgb, number] = [[0, 0, 0], 0];
    for (const [turn, lean, size] of [[0, 0, 0.27], [0.95, 0.3, 0.19], [-0.95, -0.3, 0.19], [Math.PI, 0.1, 0.24]] as const) {
      const [across, up] = [Math.atan2(x * Math.cos(turn) - z * Math.sin(turn), z * Math.cos(turn) + x * Math.sin(turn)), Math.asin(y) - 0.72];
      if (Math.abs(across) > 1.4) continue;
      const wide = across * Math.sqrt(1 - y * y);
      const [u, v] = [(wide * Math.cos(lean) - up * Math.sin(lean)) / size, (up * Math.cos(lean) + wide * Math.sin(lean)) / size];
      if (Math.abs(u) > 1.6 || v > 1.4 || v < -6.4) continue;
      const found = featherAt(u, v, bend);
      if (found[1] > best[1]) best = found;
    }
    return mix(sky, best[0], best[1] * (0.42 + glow * 0.2));
  });
};

/** All the large pictures one solar system needs. */
export interface SystemPainting {
  /** By star id. The heart of a sphere is a star too. */
  stars: Map<string, Pixels>;
  nebula: Pixels;
  /** By planet id. */
  planets: Map<string, Pixels>;
  /** Everything with tunnels through it, by id. */
  shapes: Map<string, Shape>;
}

/** Takes most of a second, so the game runs it on a background thread. See `painter.ts`. */
export const paintSystem = (def: SystemDef): SystemPainting => ({
  stars: new Map([def.star, ...def.spheres.flatMap((s) => s.core ?? [])].map((s) => [s.id, paintStar(s)])),
  nebula: paintNebula(def.sky),
  planets: new Map(def.planets.map((p) => [p.id, paintPlanet(p)])),
  shapes: new Map(carvingsIn(def).map(({ def: thing, carve }) => {
    const shape = meshOf(carve, cellFor(carve));
    if ('shape' in thing) shape.colours = paintShape(shape, carve, thing);
    return [thing.id, shape];
  })),
});
