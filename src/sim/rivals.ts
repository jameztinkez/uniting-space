import { type Escort, type Score, strengthOfEscort } from './escort';
import type { Pilot } from './pilot';

/** Another pilot with an escort. All of them are flown by the computer. */
export interface Rival {
  id: string;
  name: string;
  escort: Escort;
  /** How their duels went before this pilot came along. */
  before: Omit<Score, 'points'>;
}

/** From the easiest to the hardest. */
export const RIVALS: Rival[] = [
  { id: 'tobin-reyes', name: 'Tobin Reyes', escort: [0], before: { wins: 1, losses: 9, retreats: 6 } },
  { id: 'wren-adeyemi', name: 'Wren Adeyemi', escort: [0], before: { wins: 3, losses: 8, retreats: 2 } },
  { id: 'otto-marsh', name: 'Otto Marsh', escort: [0, 0], before: { wins: 5, losses: 9, retreats: 4 } },
  { id: 'suki-tan', name: 'Suki Tan', escort: [0, 1], before: { wins: 7, losses: 8, retreats: 1 } },
  { id: 'jory-flint', name: 'Jory Flint', escort: [0, 0, 0], before: { wins: 8, losses: 7, retreats: 5 } },
  { id: 'ines-okafor', name: 'Ines Okafor', escort: [1, 1], before: { wins: 10, losses: 7, retreats: 0 } },
  { id: 'casimir-bell', name: 'Casimir Bell', escort: [0, 1, 1], before: { wins: 11, losses: 6, retreats: 3 } },
  { id: 'priya-lindqvist', name: 'Priya Lindqvist', escort: [1, 1, 1], before: { wins: 14, losses: 6, retreats: 1 } },
  { id: 'dragan-pike', name: 'Dragan Pike', escort: [0, 0, 1, 2], before: { wins: 16, losses: 5, retreats: 4 } },
  { id: 'lena-faraday', name: 'Lena Faraday', escort: [1, 1, 2], before: { wins: 18, losses: 4, retreats: 1 } },
  { id: 'halcyon-grey', name: 'Halcyon Grey', escort: [1, 2, 2], before: { wins: 21, losses: 3, retreats: 0 } },
  { id: 'mara-voss', name: 'Mara Voss', escort: [2, 2, 2, 2], before: { wins: 27, losses: 1, retreats: 0 } },
];

/** How hard the ship of another pilot hits. The best of them are much better shots. */
export const punchOf = (rival: Rival): number => 8 + 1.6 * Math.max(0, RIVALS.findIndex((r) => r.id === rival.id));

export const WIN_POINTS = 3;
/** For beating a stronger escort. */
export const UPSET_POINTS = 5;
export const RETREAT_POINTS = -1;

export interface Standing extends Score {
  name: string;
  strength: number;
  isPlayer: boolean;
}

/** Everybody in order, best first. */
export const league = (pilot: Pilot): Standing[] => [
  { ...pilot.score, name: 'You', strength: strengthOfEscort(pilot.escort), isPlayer: true },
  ...RIVALS.map(({ id, name, escort, before }) => {
    const since = pilot.rivals[id];
    return {
      name, strength: strengthOfEscort(escort), isPlayer: false,
      wins: before.wins + (since?.wins ?? 0), losses: before.losses + (since?.losses ?? 0), retreats: before.retreats + (since?.retreats ?? 0),
      points: before.wins * WIN_POINTS + before.retreats * RETREAT_POINTS + (since?.points ?? 0),
    };
  }),
].sort((a, b) => b.points - a.points || b.wins - a.wins || Number(b.isPlayer) - Number(a.isPlayer));
