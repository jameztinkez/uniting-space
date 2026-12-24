import type { TrackDef } from './track';

/** A rival, and how fast they are next to a borrowed racer flown well. */
export interface RivalDef {
  name: string;
  colour: string;
  trim: string;
  skill: number;
  /** How far they stray from the best way round, 0 to 1. */
  wild: number;
}

/** A race that can be entered at an outpost. */
export interface RaceDef {
  id: string;
  name: string;
  /** Where to enter: the surface of a planet, and an outpost on it. */
  surface: string;
  station: string;
  laps: number;
  track: TrackDef;
  /** Whoever lends the player a racer, and why. */
  owner: { name: string; role: string; asks: string; won: string; placed: string; lost: string };
  racer: { name: string; colour: string; trim: string };
  rivals: RivalDef[];
  /** Credits for first, second and so on. */
  prizes: number[];
  /** What the people who run it think of a pilot who wins for the first time. */
  honour: { faction: string; amount: number };
}

const GRANDSTAND: TrackDef = {
  width: 46,
  corners: [
    // The straight past the seats.
    [-700, 40, -760, 54], [-300, 40, -780, 56], [100, 40, -790, 56], [500, 42, -770, 50],
    // A long left-hander, dropping into the canyon.
    [860, 34, -640], [1040, 14, -380], [1000, -14, -90], [800, -34, 90],
    // Right, and left again, along the canyon floor.
    [560, -42, 190], [430, -44, 370], [560, -44, 560], [840, -40, 660], [1010, -30, 850],
    // The hairpin.
    [940, -20, 1090, 52], [700, -10, 1160, 54], [470, 4, 1030, 50],
    // Up through the cliff.
    [260, 22, 830], [20, 42, 690], [-200, 80, 640],
    // Over the top, through the air, and down again.
    [-330, 116, 632, 50], [-430, 122, 640, 52], [-530, 84, 662, 54], [-690, 48, 718, 54], [-900, 24, 840, 52],
    // The big banked left, and home.
    [-1180, 20, 800], [-1350, 20, 560], [-1330, 24, 250], [-1160, 30, 10], [-1090, 36, -230], [-1190, 40, -450], [-1080, 40, -680],
  ],
  pads: [[0.04, 0], [0.105, 0.6], [0.225, 0.7], [0.315, -0.7], [0.405, 0], [0.53, 0], [0.575, 0.4], [0.64, 0], [0.735, 0], [0.84, -0.6], [0.93, 0.5]],
  tubes: [[0.55, 0.615]],
};

export const RACES: RaceDef[] = [
  {
    id: 'grandstand-cup',
    name: 'The Grandstand Cup',
    surface: 'the-narrows/grandstand',
    station: 'front-row',
    laps: 3,
    track: GRANDSTAND,
    owner: {
      name: 'Dot Pemberton',
      role: 'Owner of Second Helping, and of a very quiet trophy cabinet',
      asks: 'I built the best racer on this planet, and my pilot has locked himself in the toilet. He says it is a cold. Vic Sterling has been telling everybody that I would pull out, and I would rather eat the racer. Will you fly it for me?',
      won: 'You did it! Did you see Vic’s face? I am going to have this one framed. The race, not his face. Actually, both.',
      placed: 'On the podium, in a racer Vic called a garden shed. He has gone very quiet, and it is lovely. Next time, let’s take first.',
      lost: 'You brought it back in one piece, which is more than my last pilot did. Have another go. Vic is already smiling, and I can’t have that.',
    },
    racer: { name: 'Second Helping', colour: '#f2f0e8', trim: '#ff9a3c' },
    rivals: [
      { name: 'Vic Sterling', colour: '#c9ced8', trim: '#ff3d6e', skill: 0.988, wild: 0.1 },
      { name: 'Ama Boateng', colour: '#2b6f4e', trim: '#ffe45c', skill: 0.974, wild: 0.16 },
      { name: 'The Duchess', colour: '#5b2a86', trim: '#f3b6ff', skill: 0.96, wild: 0.2 },
      { name: 'Kit Marlowe', colour: '#1d4fa3', trim: '#5ef0ff', skill: 0.942, wild: 0.32 },
      { name: 'Big Sue', colour: '#8a2c1d', trim: '#ffc14a', skill: 0.915, wild: 0.3 },
      { name: 'Nobody You Know', colour: '#23262d', trim: '#9dff6a', skill: 0.885, wild: 0.45 },
      { name: 'Percy Late', colour: '#d8a01e', trim: '#ffffff', skill: 0.85, wild: 0.6 },
    ],
    prizes: [1500, 900, 500],
    honour: { faction: 'stewards', amount: 12 },
  },
];

export const raceAt = (surface: string, station: string): RaceDef | null => RACES.find((r) => r.surface === surface && r.station === station) ?? null;
