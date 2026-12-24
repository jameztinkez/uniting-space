import { alongTrack } from '../sim/trains';
import { orbitSamples } from '../sim/comets';
import { isSealed } from '../sim/gates';
import { type Vec3, add, clamp, normalize } from '../sim/math';
import { type PlanetDef, toVec } from '../sim/system';
import type { Place, World } from '../sim/world';
import { type Child, s } from './dom';

/** Drawing a solar system from above. The maps in the game and the designer share it. */

export interface View {
  /** The point of the system in the middle of the chart, seen from above. */
  x: number;
  z: number;
  /** Pixels per metre. */
  scale: number;
  /** The size of the chart in pixels. */
  width: number;
  height: number;
}

export interface Label {
  /** What clicking the name picks. */
  id?: string;
  text: string;
  x: number;
  y: number;
  /** Room to leave around the thing itself. */
  clear: number;
  className: string;
  must: boolean;
}

const PLANET_COLOURS: Record<PlanetDef['kind'], string> = {
  terran: '#5aa7d6', lava: '#d9663c', desert: '#d6a765', gas: '#cdaa84', ice: '#c3e2ef', cloud: '#f0d9e2',
};
const UNCHARTED = '#7d8194';
const LETTER = 7.4;
const LINE = 17;

export const onChart = (view: View, p: Pick<Vec3, 'x' | 'z'>): [number, number] => [
  view.width / 2 + (p.x - view.x) * view.scale, view.height / 2 - (p.z - view.z) * view.scale,
];

/** The view that shows all of these at once. */
export const viewOfAll = (spots: { position: Vec3; radius: number }[], { width, height }: Pick<View, 'width' | 'height'>): View => {
  const edge = (axis: 'x' | 'z', side: 1 | -1): number => side * Math.max(...spots.map((p) => side * p.position[axis] + p.radius));
  const [left, right, bottom, top] = [edge('x', -1), edge('x', 1), edge('z', -1), edge('z', 1)];
  const scale = Math.min((width - 190) / Math.max(1, right - left), (height - 130) / Math.max(1, top - bottom));
  return { x: (left + right) / 2, z: (bottom + top) / 2, scale, width, height };
};

/** Zooms about a point on the chart, which stays where it is. */
export const zoomView = (view: View, by: number, least: number, most: number, x = view.width / 2, y = view.height / 2): View => {
  const scale = clamp(view.scale * by, least, most);
  const shift = 1 / view.scale - 1 / scale;
  return { ...view, scale, x: view.x + (x - view.width / 2) * shift, z: view.z - (y - view.height / 2) * shift };
};

/** A chequered flag on a pole that stands on x, y: there is a race here. */
export const raceFlag = (x: number, y: number): SVGElement => s('g', { class: 'race-flag', transform: `translate(${x} ${y})` },
  s('path', { d: 'M0 0V-19', class: 'pole' }),
  s('rect', { x: 0, y: -19, width: 15, height: 10, class: 'cloth' }),
  s('path', { d: 'M0-19h5v5h-5zM10-19h5v5h-5zM5-14h5v5h-5z', class: 'checks' }));

/** The ways through something, seen from above. */
const burrows = (view: View, { position, carve }: Place): Child[] => (carve?.tunnels ?? []).map(({ path }) => s('polyline', {
  points: path.map((o) => onChart(view, add(position, o)).join()).join(' '), fill: 'none', stroke: '#070912', 'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));

/** Draws one place, and says how much room it takes. */
export const drawPlace = (world: World, p: Place, view: View): { nodes: Child[]; clear: number } => {
  const [x, y] = onChart(view, p.position);
  const { def } = world;
  const size = p.radius * view.scale;
  const known = p.charted;
  switch (p.kind) {
    case 'star': {
      const r = Math.max(size, 6);
      if (p.id === def.star.id && def.star.look === 'dead') {
        return { clear: r, nodes: [s('circle', { cx: x, cy: y, r, fill: '#2a2628', stroke: def.star.colour, 'stroke-width': 1.5 }), ...(known ? burrows(view, p) : [])] };
      }
      const colour = p.id === def.star.id ? def.star.colour : def.spheres.find((x) => x.core?.id === p.id)?.core?.colour ?? '#ffffff';
      return { clear: r, nodes: [
        p.heatRadius > 0 ? s('circle', { cx: x, cy: y, r: p.heatRadius * view.scale, class: 'heat' }) : null,
        s('circle', { cx: x, cy: y, r: r * 1.7, fill: colour, opacity: 0.16 }),
        s('circle', { cx: x, cy: y, r, fill: colour })] };
    }
    case 'planet': {
      const r = Math.max(size, 5);
      const planet = def.planets.find((x) => x.id === p.id)!;
      const [sx, sy] = onChart(view, toVec(def.star.position));
      const lean = (Math.atan2(sy - y, sx - x) * 180) / Math.PI;
      return { clear: planet.rings ? r * 1.9 : p.hasLand ? r + 4 : r, nodes: [
        // A ring round those with somewhere to go.
        p.hasLand ? s('circle', { cx: x, cy: y, r: r + 4, class: 'landing' }) : null,
        planet.shape === 'cube' && known
          ? s('rect', { x: x - r * 0.58, y: y - r * 0.58, width: r * 1.16, height: r * 1.16, fill: PLANET_COLOURS[planet.kind] })
          : s('circle', { cx: x, cy: y, r, fill: known ? PLANET_COLOURS[planet.kind] : UNCHARTED }),
        planet.shape === 'cube' ? null : s('circle', { cx: 0, cy: 0, r: r + 0.4, fill: 'url(#night)', transform: `translate(${x} ${y}) rotate(${lean})` }),
        ...(known ? burrows(view, p) : []),
        planet.rings ? s('ellipse', { cx: x, cy: y, rx: r * 1.8, ry: r * 0.5, class: 'outline', transform: `rotate(-18 ${x} ${y})` }) : null] };
    }
    case 'station':
      if (p.hull?.vast) return { clear: 13, nodes: [
        s('path', { d: `M${x} ${y - 8}l8 8-8 8-8-8Z`, class: known ? 'station' : 'station unknown' }), s('circle', { cx: x, cy: y, r: 11.5, class: known ? 'city' : 'city unknown' })] };
      return { clear: 9, nodes: [s('path', { d: `M${x} ${y - 7}l7 7-7 7-7-7Z`, class: known ? 'station' : 'station unknown' })] };
    case 'wormhole':
      return { clear: p.hull ? 13 : 10, nodes: [
        p.hull ? s('circle', { cx: x, cy: y, r: 11, class: 'gate' }) : null,
        ...(isSealed(p) ? [] : [s('circle', { cx: x, cy: y, r: 8, class: 'wormhole' }), s('circle', { cx: x, cy: y, r: 3.5, class: 'wormhole inner' })])] };
    case 'field': {
      const r = Math.max(size, 9);
      // The same specks each time, spread evenly by the golden angle.
      const specks = Array.from({ length: 22 }, (_, i) => {
        const [a, far] = [i * 2.4 + p.radius, Math.sqrt((i + 0.5) / 22) * r];
        return s('circle', { cx: x + Math.cos(a) * far, cy: y + Math.sin(a) * far, r: 0.9 + (i % 3) * 0.4, fill: p.debris ? '#a2a7b3' : '#b39c84' });
      });
      return { clear: r, nodes: specks };
    }
    case 'cloud': {
      const r = Math.max(size, 9);
      const colour = def.clouds.find((x) => x.id === p.id)?.colour ?? UNCHARTED;
      return { clear: r, nodes: [1, 0.72, 0.42].map((part) => s('circle', { cx: x, cy: y, r: r * part, fill: colour, opacity: 0.2 })) };
    }
    case 'warren': {
      const r = Math.max(size, 9);
      const warren = def.warrens.find((x) => x.id === p.id)!;
      return { clear: r, nodes: [s('circle', { cx: x, cy: y, r, fill: known ? warren.colour : UNCHARTED, opacity: 0.55 }), ...(known ? burrows(view, p) : [])] };
    }
    case 'sphere': {
      const r = Math.max(size, 8);
      return { clear: r, nodes: [s('circle', { cx: x, cy: y, r, class: 'sphere' }), s('circle', { cx: x, cy: y, r: r * 0.9, class: 'sphere thin' })] };
    }
    case 'ring': {
      const friendly = world.rings.find((x) => x.place === p)?.friendly;
      return { clear: 9, nodes: [s('circle', { cx: x, cy: y, r: 6, class: 'robot', stroke: !known ? UNCHARTED : friendly ? '#6dffb8' : 'var(--red)' })] };
    }
    case 'comet': {
      const comet = world.comets.find((x) => x.place === p)!;
      const flat = normalize({ ...comet.tail, y: 0 });
      const long = Math.max(26, comet.def.tail * view.scale);
      return { clear: 7, nodes: [
        s('path', { d: `M${x - flat.z * 3} ${y - flat.x * 3}L${x + flat.x * long} ${y - flat.z * long}L${x + flat.z * 3} ${y + flat.x * 3}Z`, fill: comet.def.colour, opacity: 0.45 }),
        s('circle', { cx: x, cy: y, r: 3.5, fill: comet.def.colour })] };
    }
    case 'hole': {
      const r = Math.max(size, 6);
      const colour = known ? def.holes.find((o) => o.id === p.id)!.colour : UNCHARTED;
      return { clear: r + 6, nodes: [
        s('circle', { cx: x, cy: y, r: p.gravityRadius * view.scale, class: 'heat' }),
        s('circle', { cx: x, cy: y, r, fill: '#000', stroke: colour, 'stroke-width': 2.5 }),
        s('ellipse', { cx: x, cy: y, rx: r + 7, ry: 3, fill: 'none', stroke: colour, 'stroke-width': 1.5, transform: `rotate(-20 ${x} ${y})` })] };
    }
    case 'fortress': {
      const r = Math.max(size, 9);
      return { clear: r, nodes: [
        s('circle', { cx: x, cy: y, r, class: known ? 'fortress' : 'fortress unknown' }),
        s('line', { x1: x - r, y1: y, x2: x + r, y2: y, class: known ? 'fortress' : 'fortress unknown' }),
      ] };
    }
    case 'nest':
      return { clear: 10, nodes: [s('path', { d: `M${x - 9} ${y - 1}q9 13 18 0`, class: known ? 'nest' : 'nest unknown' }), s('ellipse', { cx: x, cy: y - 1.5, rx: 3.4, ry: 4.4, class: known ? 'egg' : 'egg unknown' })] };
    case 'sight':
      return { clear: 10, nodes: [s('path', { d: 'M0-10 2.6-2.6 10 0 2.6 2.6 0 10-2.6 2.6-10 0-2.6-2.6Z', class: known ? 'sight' : 'sight unknown', transform: `translate(${x} ${y})` })] };
    case 'ruin':
      return { clear: 11, nodes: [s('path', { d: 'M-9 1h18l-9-9ZM-9 3h18l-9 9Z', class: known ? 'ruin' : 'ruin unknown', transform: `translate(${x} ${y - 2})` })] };
    case 'derelict':
      return { clear: 10, nodes: [s('path', { d: 'M-10-3-1-4 1 0-1 4-10 3ZM4-3 10 0 5 4 4 1Z', class: known ? 'derelict' : 'derelict unknown', transform: `translate(${x} ${y})` })] };
    case 'image': {
      if (known) return { clear: 0, nodes: [] };
      const real = world.places.find((x) => x.id === p.image!.of)!;
      return drawPlace(world, { ...real, position: p.position, charted: false, detected: false }, view);
    }
    case 'train': {
      const track = world.trains.find((t) => t.place === p)!;
      const points = Array.from({ length: 73 }, (_, i) => onChart(view, alongTrack(track, (i / 72) * Math.PI * 2).position).join()).join(' ');
      return { clear: 9, nodes: [known ? s('polyline', { points, fill: 'none', stroke: '#c08d54', 'stroke-width': 2, 'stroke-dasharray': '2 3' }) : null, s('circle', { cx: x, cy: y, r: 4.5, fill: known ? '#cf3226' : UNCHARTED })] };
    }
    case 'freighter': {
      const turn = (Math.atan2(p.velocity.x, p.velocity.z) * 180) / Math.PI;
      return { clear: 9, nodes: [s('path', { d: 'M0-8 5-2V7H-5V-2Z', class: known ? 'freighter' : 'freighter unknown', transform: `translate(${x} ${y}) rotate(${turn})` })] };
    }
  }
};

/** The way round for every comet on the charts. */
export const drawOrbits = (world: World, places: Place[], view: View): SVGElement[] => {
  const star = toVec(world.def.star.position);
  return world.comets.filter((c) => c.place.charted && places.includes(c.place)).map((c) =>
    s('polygon', { points: orbitSamples(c.def, star, 90).map((p) => onChart(view, p).join()).join(' '), class: 'orbit' }));
};

export const nightShade = (): SVGElement => {
  // Lit from the right, then turned to face the star.
  return s('defs', {}, s('linearGradient', { id: 'night' },
    s('stop', { offset: 0.1, 'stop-color': '#05070f', 'stop-opacity': 0.85 }),
    s('stop', { offset: 0.75, 'stop-color': '#05070f', 'stop-opacity': 0 })));
};

/** Puts each name where it covers nothing already there, leaving out the least important if there is no room. */
export const putLabels = (labels: Label[], { width, height }: View): SVGElement[] => {
  const taken = labels.map(({ x, y }) => ({ left: x - 6, right: x + 6, top: y - 6, bottom: y + 6 }));
  const drawn: SVGElement[] = [];
  for (const { id, text, x, y, clear, className, must } of labels) {
    const wide = text.length * LETTER;
    const spots = [
      { x: x + clear + 6 + wide / 2, y }, { x: x - clear - 6 - wide / 2, y }, { x, y: y + clear + 13 }, { x, y: y - clear - 11 },
    ].map((c) => ({ ...c, left: c.x - wide / 2, right: c.x + wide / 2, top: c.y - LINE / 2, bottom: c.y + LINE / 2 }));
    const free = spots.find((b) => b.left > 0 && b.right < width && b.top > 0 && b.bottom < height
      && taken.every((t) => b.right < t.left || b.left > t.right || b.bottom < t.top || b.top > t.bottom));
    const spot = free ?? (must ? spots[0] : undefined);
    if (!spot) continue;
    taken.push(spot);
    drawn.push(s('text', { x: spot.x, y: spot.y, class: className, ...(id && { 'data-id': id }) }, text));
  }
  return drawn;
};

export const scaleBar = (view: View): SVGElement => {
  const longest = 170 / view.scale;
  const step = 10 ** Math.floor(Math.log10(longest));
  const metres = [5, 2, 1].map((n) => n * step).find((n) => n <= longest)!;
  const wide = metres * view.scale;
  const y = view.height - 26;
  return s('g', { class: 'scale' },
    s('path', { d: `M24 ${y - 5}v5h${wide}v-5` }),
    s('text', { x: 24 + wide / 2, y: y - 14 }, metres < 1000 ? `${metres} m` : `${metres / 1000} km`));
};
