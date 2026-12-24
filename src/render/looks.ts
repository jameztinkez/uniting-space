import type { GroundDef, GroundKind } from '../sim/ground';
import type { Theme } from '../sim/themes';

export interface Look {
  shore: string; low: string; high: string; cliff: string; peak: string; peakAt: number;
  deep: string; shallow: string; sea: 0 | 1 | 2 | 3;
  zenith: string; horizon: string; sun: string; clouds: string; cover: number;
  /** One over the distance at which the haze gets thick, in metres. */
  haze: number;
  /** The weather all round the edge of the land. */
  storm: string;
}

const LOOKS: Record<GroundKind, Look> = {
  terran: {
    shore: '#cdb888', low: '#44702f', high: '#7a8a4c', cliff: '#6e655b', peak: '#eef3f6', peakAt: 900, deep: '#0a3a58', shallow: '#2f9aa0', sea: 0,
    zenith: '#2c6cc0', horizon: '#a3c6e2', sun: '#fff0d2', clouds: '#f4f6f8', cover: 0.52, haze: 1 / 10_500, storm: '#6f7f92',
  },
  desert: {
    shore: '#dcb880', low: '#cc9258', high: '#b46a3a', cliff: '#8c4a2a', peak: '#d8a468', peakAt: 9000, deep: '#c8a070', shallow: '#e0c090', sea: 1,
    zenith: '#6f86ac', horizon: '#ecc794', sun: '#ffe2b0', clouds: '#f2d8b4', cover: 0.3, haze: 1 / 9_500, storm: '#a8744a',
  },
  ice: {
    shore: '#d3e4ee', low: '#dfeaf1', high: '#f2f7fa', cliff: '#7893a8', peak: '#ffffff', peakAt: 700, deep: '#5b93b4', shallow: '#a9d4e4', sea: 1,
    zenith: '#3f74ac', horizon: '#d3e3ee', sun: '#f2f6ff', clouds: '#eef3f8', cover: 0.45, haze: 1 / 9_000, storm: '#8ba3ba',
  },
  lava: {
    shore: '#40241c', low: '#332a28', high: '#443833', cliff: '#1f1a1a', peak: '#6a5a50', peakAt: 900, deep: '#000000', shallow: '#000000', sea: 2,
    zenith: '#2a1418', horizon: '#a8481f', sun: '#ffb27a', clouds: '#5a3630', cover: 0.62, haze: 1 / 8_000, storm: '#33201f',
  },
  cloud: {
    shore: '#cfc6c0', low: '#7f9a68', high: '#a6b07e', cliff: '#9a8a88', peak: '#f6f1f0', peakAt: 1100, deep: '#e6dbe6', shallow: '#ffffff', sea: 3,
    zenith: '#5a8fd6', horizon: '#f3dbe0', sun: '#fff0dc', clouds: '#fff6f6', cover: 0.4, haze: 1 / 9_500, storm: '#a99ab8',
  },
};

/** The air of each people's planets. What they live on decides the ground, and the time of day they like decides the rest. */
const AIR: Partial<Record<Theme, Partial<Look>>> = {
  frontier: { zenith: '#3a78c4', horizon: '#f0cfa0', sun: '#ffdca4', clouds: '#fff0da', low: '#5f7a34', high: '#94894a' },
  ice: { zenith: '#35639c', horizon: '#c9dcf0', sun: '#ffe9dc', clouds: '#eef2fb', low: '#7f978e', high: '#c4d3da', shore: '#d8dfe2', peakAt: 420 },
  cloud: { zenith: '#5a8fd6', horizon: '#f6d6de', sun: '#fff0dc', clouds: '#fff4f6' },
  forest: { zenith: '#2f7f9c', horizon: '#cfe2b4', sun: '#fff2c0', clouds: '#f8fae6', low: '#3a6b2a', high: '#648a3c', cover: 0.4 },
  buddhist: { zenith: '#5a78c0', horizon: '#ffd2b4', sun: '#ffdcaa', clouds: '#fff0ea', low: '#5d8240', high: '#9a9a5c' },
  maya: { zenith: '#1f86b4', horizon: '#c2e8cc', sun: '#fff4c4', clouds: '#fafff0', low: '#2c6e30', high: '#5d8a3a', cover: 0.44 },
  roman: { zenith: '#2f6cc4', horizon: '#ecdcbc', sun: '#fff0cc', clouds: '#fdf8ee', low: '#74843c', high: '#a49a5a' },
  harbour: { zenith: '#1f78b8', horizon: '#bfe6e6', sun: '#fff6dc', clouds: '#ffffff', shallow: '#3fc0b8', shore: '#ead6a4', cover: 0.38 },
  egyptian: { zenith: '#3f80b8', horizon: '#ffdc9c', sun: '#ffe0a0', clouds: '#fff2d8', low: '#8a8a40', high: '#b49a5a', cover: 0.22 },
  neon: { zenith: '#241a58', horizon: '#c8609c', sun: '#ffa0b4', clouds: '#8a5ab0', low: '#2f4a5c', high: '#5a4a7a', cover: 0.46 },
  safari: { zenith: '#3f86c4', horizon: '#ffdf9a', sun: '#ffe2a0', clouds: '#fff4dc', low: '#a4923c', high: '#b8984c', cover: 0.3 },
  toy: { zenith: '#2f8fe8', horizon: '#ffe2ec', sun: '#fff4d0', clouds: '#ffffff', low: '#4fa63c', high: '#8cc850', cover: 0.36 },
  football: { zenith: '#2f80d8', horizon: '#cfe8ee', sun: '#fffbe4', clouds: '#ffffff', low: '#2f8a30', high: '#58a83c', cover: 0.42 },
  lions: { zenith: '#4a7ab8', horizon: '#ffc878', sun: '#ffce84', clouds: '#ffe8c4', low: '#a8903c', high: '#bc8a40', cover: 0.3 },
  hindu: { zenith: '#3a62b8', horizon: '#ffc79c', sun: '#ffd68c', clouds: '#ffe9dc', low: '#4a8a3c', high: '#8a9c48', shallow: '#2fa8b0', cover: 0.36 },
  gothic: { zenith: '#2c2c5c', horizon: '#c49ab0', sun: '#ffc6a0', clouds: '#a894b4', low: '#43583c', high: '#6a6a5c', cover: 0.56 },
  machine: { zenith: '#6ab0d0', horizon: '#e6f4f8', sun: '#ffffff', clouds: '#ffffff', low: '#9ab0a8', high: '#c4d0d0' },
  living: { zenith: '#7a3a58', horizon: '#f2b8a4', sun: '#ffd0b8', clouds: '#e8a8a4', low: '#8a4a44', high: '#b07464' },
  cats: { zenith: '#5a6a88', horizon: '#dfe2ea', sun: '#ffffff', clouds: '#ffffff', low: '#6a7468', high: '#9a9e94' },
};

const blend = (a: string, b: string, t: number): string => `#${[1, 3, 5].map((i) => {
  const [from, to] = [a, b].map((hex) => parseInt(hex.slice(i, i + 2), 16)) as [number, number];
  return Math.round(from + (to - from) * t).toString(16).padStart(2, '0');
}).join('')}`;

/** How the surface of a planet looks. Only green planets take all of the colours of the people on them. */
export const lookOf = ({ kind, theme }: Pick<GroundDef, 'kind' | 'theme'>): Look => {
  const base = LOOKS[kind];
  const air = (theme && AIR[theme]) ?? {};
  if (kind === 'terran') return { ...base, ...air, storm: blend(base.storm, air.horizon ?? base.storm, 0.35) };
  const part = kind === 'lava' ? 0.12 : 0.34;
  const some = (key: 'zenith' | 'horizon' | 'sun' | 'clouds'): string => (air[key] ? blend(base[key], air[key], part) : base[key]);
  return { ...base, zenith: some('zenith'), horizon: some('horizon'), sun: some('sun'), clouds: some('clouds') };
};

/** The colour of the air near the ground. */
export const airOf = (ground: GroundDef): string => lookOf(ground).horizon;
