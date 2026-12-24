import type { ChaseDef } from './chase';
import type { TrackDef } from './track';
import { COIL, COPPERHEAD, GARLAND, GRANDSTAND, HEARTH } from './tracks';
import type { SkinId } from './skins';

/** A rival, and how fast they are next to a borrowed racer flown well. */
export interface RivalDef {
  name: string;
  colour: string;
  trim: string;
  skill: number;
  /** How far they stray from the best way round, 0 to 1. */
  wild: number;
}

export type RacePlace = 'canyon' | 'forge' | 'vrindavan' | 'desert' | 'snow';

/** A race that can be entered at an outpost. */
export interface RaceDef {
  id: string;
  name: string;
  /** Where to enter: the surface of a planet, and an outpost on it. */
  surface: string;
  station: string;
  laps: number;
  /** What there is round the track. */
  place: RacePlace;
  track: TrackDef;
  /** The skin that the first win gives. */
  skin?: SkinId;
  /** Set if it is not a race at all, but a chase. */
  chase?: ChaseDef;
  /** Rows of equipment to collect, as shares of a lap. Without any, nobody can shoot at anybody. */
  crates?: number[];
  /** Whoever lends the player a racer, and why. */
  owner: { name: string; role: string; asks: string; won: string; placed: string; lost: string; /** What they say to somebody who has raced before, and to somebody who has won. */ ready: string; again: string };
  racer: { name: string; colour: string; trim: string };
  rivals: RivalDef[];
  /** Credits for first, second and so on. */
  prizes: number[];
  /** What the people who run it think of a pilot who wins for the first time. */
  honour: { faction: string; amount: number; says: string };
}

export const RACES: RaceDef[] = [
  {
    id: 'grandstand-cup',
    name: 'The Grandstand Cup',
    surface: 'the-narrows/grandstand',
    station: 'front-row',
    laps: 3,
    place: 'canyon',
    track: GRANDSTAND,
    skin: 'champion',
    owner: {
      name: 'Dot Pemberton',
      role: 'Owner of Second Helping, and of a very quiet trophy cabinet',
      asks: 'I built the best racer on this planet, and my pilot has locked himself in the toilet. He says it is a cold. Vic Sterling has been telling everybody that I would pull out, and I would rather eat the racer. Will you fly it for me?',
      won: 'You did it! Did you see Vic’s face? I am going to have this one framed. The race, not his face. Actually, both.',
      placed: 'On the podium, in a racer Vic called a garden shed. He has gone very quiet, and it is lovely. Next time, let’s take first.',
      ready: 'Ready when you are. I have polished it and everything.',
      again: 'Back again? Vic wants another go at you. I said you would think about it.',
      lost: 'You brought it back in one piece, which is more than my last pilot did. Have another go. Vic is already smiling, and I can’t have that.',
    },
    racer: { name: 'Second Helping', colour: '#f2f0e8', trim: '#ff9a3c' },
    rivals: [
      { name: 'Vic Sterling', colour: '#c9ced8', trim: '#ff3d6e', skill: 0.988, wild: 0.1 },
      { name: 'Ama Boateng', colour: '#2b6f4e', trim: '#ffe45c', skill: 0.974, wild: 0.16 },
      { name: 'The Duchess', colour: '#5b2a86', trim: '#f3b6ff', skill: 0.96, wild: 0.2 },
      { name: 'Kit Marlowe', colour: '#1d4fa3', trim: '#5ef0ff', skill: 0.942, wild: 0.32 },
      { name: 'Big Sue', colour: '#8a2c1d', trim: '#ffc14a', skill: 0.915, wild: 0.3 },
      { name: 'Nobody You Know', colour: '#23262d', trim: '#9dff6a', skill: 0.87, wild: 0.45 },
      { name: 'Percy Late', colour: '#d8a01e', trim: '#ffffff', skill: 0.82, wild: 0.6 },
    ],
    prizes: [1500, 900, 500],
    honour: { faction: 'stewards', amount: 12, says: 'The Stewards think more of you' },
  },
  {
    id: 'grandstand-scramble',
    name: 'The Scramble',
    surface: 'the-narrows/grandstand',
    station: 'front-row',
    laps: 3,
    place: 'canyon',
    track: GRANDSTAND,
    skin: 'scorched',
    crates: [0.075, 0.2, 0.39, 0.5, 0.8, 0.945],
    owner: {
      name: 'Barnaby Tuck',
      role: 'Sells racing insurance, but not to anybody in this race',
      asks: 'Same track, no rules. There is equipment all over it: pick it up, and use it on somebody. I organise this one because nobody else would sign the form. Whatever you still have at the end, you can keep.',
      won: 'You won, and most of the track is still there! That is a first, and a second. I am putting my prices up.',
      placed: 'On the podium, and only slightly on fire. Lovely work. Do you have insurance? You should.',
      ready: 'Back for more? The track has been swept. Mostly.',
      again: 'The others have asked me to ban you. I told them there are no rules to break.',
      lost: 'I saw what they did to you on that last bend. I have watched it four times. Go on, get your own back.',
    },
    racer: { name: 'Second Helping', colour: '#f2f0e8', trim: '#ff9a3c' },
    rivals: [
      { name: 'Vic Sterling', colour: '#c9ced8', trim: '#ff3d6e', skill: 0.982, wild: 0.12 },
      { name: 'Ama Boateng', colour: '#2b6f4e', trim: '#ffe45c', skill: 0.97, wild: 0.16 },
      { name: 'The Duchess', colour: '#5b2a86', trim: '#f3b6ff', skill: 0.956, wild: 0.2 },
      { name: 'Kit Marlowe', colour: '#1d4fa3', trim: '#5ef0ff', skill: 0.94, wild: 0.3 },
      { name: 'Big Sue', colour: '#8a2c1d', trim: '#ffc14a', skill: 0.92, wild: 0.3 },
      { name: 'Nobody You Know', colour: '#23262d', trim: '#9dff6a', skill: 0.895, wild: 0.4 },
      { name: 'Percy Late', colour: '#d8a01e', trim: '#ffffff', skill: 0.87, wild: 0.5 },
    ],
    prizes: [1800, 1100, 600],
    honour: { faction: 'stewards', amount: 8, says: 'The Stewards think more of you' },
  },
  {
    id: 'the-coil',
    name: 'The Coil',
    surface: 'the-foundry/anvil',
    station: 'cold-corner',
    laps: 2,
    place: 'forge',
    track: COIL,
    skin: 'magnet',
    crates: [0.055, 0.265, 0.46, 0.625, 0.8, 0.94],
    owner: {
      name: 'Roz Hammond',
      role: 'Looks after the magnets',
      asks: 'We built a track out of spare magnets. It goes upside down, twice, and it won’t drop you. Probably. There is equipment lying about on it, and nobody has said you can’t use it.',
      won: 'You won! And you kept your lunch down. I had money on the lunch.',
      placed: 'On the podium. The magnets liked you. They don’t like everybody.',
      lost: 'Don’t worry about it. Half of them don’t know which way is up either. Pick a wall and pretend it is the floor.',
      ready: 'Magnets are on. Off you go, before somebody trips over the plug.',
      again: 'The crew want to weld your name on it. Win again and I will let them.',
    },
    racer: { name: 'Second Helping', colour: '#f2f0e8', trim: '#ff9a3c' },
    rivals: [
      { name: 'Ferris Okoro', colour: '#c8321e', trim: '#ffd23f', skill: 0.978, wild: 0.12 },
      { name: 'Old Lathe', colour: '#7f8a94', trim: '#ff6a2a', skill: 0.966, wild: 0.14 },
      { name: 'Dot Weldon', colour: '#1f6f7a', trim: '#8ff5ff', skill: 0.953, wild: 0.2 },
      { name: 'Slim Rivet', colour: '#e0a52a', trim: '#2b2b2b', skill: 0.938, wild: 0.26 },
      { name: 'Mags', colour: '#6a3fa0', trim: '#ff8ad0', skill: 0.92, wild: 0.3 },
      { name: 'Bucket', colour: '#4a4f3a', trim: '#c8ff5a', skill: 0.895, wild: 0.4 },
      { name: 'The Apprentice', colour: '#f0f0f0', trim: '#5a8cff', skill: 0.865, wild: 0.5 },
    ],
    prizes: [2200, 1300, 700],
    honour: { faction: 'foundry-union', amount: 8, says: 'The Foundry Union think more of you' },
  },
  {
    id: 'the-garland',
    name: 'The Garland',
    surface: 'vrindavan/gokul',
    station: 'cowbell-corner',
    laps: 3,
    place: 'vrindavan',
    track: GARLAND,
    skin: 'stardust',
    owner: {
      name: 'Nandini',
      role: 'Strings the marigolds',
      asks: 'Once a year we fly round the great lotus. There are no weapons, and nobody minds who comes first. They still go very fast. Fly as well as you can, and let the result look after itself.',
      won: 'First! How lovely. Second was lovely too, I was just telling them. Here, have a garland.',
      placed: 'You flew beautifully. Did you see the cows? They always come out for the start.',
      lost: 'You had the longest go of anybody, then. I would call that a good day.',
      ready: 'The lamps are lit and the cows are waiting. Whenever you like.',
      again: 'You again! Good. Win it or don’t, but look at the flower this time.',
    },
    racer: { name: 'Second Helping', colour: '#f2f0e8', trim: '#ff9a3c' },
    rivals: [
      { name: 'Arjun Vale', colour: '#f4f1e6', trim: '#4a8cff', skill: 0.985, wild: 0.08 },
      { name: 'Tulsi Rao', colour: '#1f7a5a', trim: '#b8ff8a', skill: 0.973, wild: 0.12 },
      { name: 'Madhav', colour: '#1c3f9a', trim: '#ffd23f', skill: 0.96, wild: 0.16 },
      { name: 'Lila Sen', colour: '#d84a8a', trim: '#ffe0f0', skill: 0.945, wild: 0.22 },
      { name: 'Uncle Ganga', colour: '#8fb8d8', trim: '#ffffff', skill: 0.928, wild: 0.26 },
      { name: 'Priya and Goat', colour: '#c8762c', trim: '#fff2a8', skill: 0.9, wild: 0.36 },
      { name: 'Slow Mohan', colour: '#7a5a9a', trim: '#ffb0f0', skill: 0.87, wild: 0.44 },
    ],
    prizes: [1800, 1500, 1200],
    honour: { faction: 'the-doorkeepers', amount: 8, says: 'The Doorkeepers think more of you' },
  },
  {
    id: 'stop-thief',
    name: 'Stop, Thief!',
    surface: 'first-light/ochre',
    station: 'copperhead',
    laps: 2,
    place: 'desert',
    track: COPPERHEAD,
    skin: 'longarm',
    crates: [0.07, 0.2, 0.34, 0.5, 0.63, 0.78, 0.92],
    chase: {
      kind: 'pursuit',
      who: 'Slippery Pete',
      gap: 210,
      hold: 'Your hold on Pete',
      won: 'Got him!',
      lost: 'He got away',
      says: [[0.06, 'You will never catch me! Oh. You’re quite quick.'], [0.24, 'It’s a lovely hat. Honestly, it suits me.'], [0.45, 'Have we been past that cactus before?'], [0.62, 'Can we talk about this? I could give you half the hat.'], [0.84, 'Nearly there. Wave at the sheriff for me!']],
    },
    owner: {
      name: 'Marge Dooley',
      role: 'Sheriff, postmaster and barber of Copperhead',
      asks: 'Slippery Pete has run off with the miners’ wages, and with my good hat. There is only one road out there, and it goes in a circle, so he will be back round in a minute. Take my racer and stay close behind him. The beam on the front will do the rest. He has two lookouts with him, and they throw things.',
      won: 'You got him! And the hat, look, hardly squashed. And the wages. Yes. Those too. The miners say thank you.',
      placed: '',
      lost: 'He got to his ship. He waved at me. He was wearing my hat. Get closer to him next time, and throw something.',
      ready: 'Pete is still going round, as bold as you like. He has stopped for a sandwich twice. Are you ready?',
      again: 'Pete has escaped again. I really must get a door for that cell. Would you mind?',
    },
    racer: { name: 'The Long Arm', colour: '#f2f0e8', trim: '#5ec8ff' },
    rivals: [
      { name: 'Slippery Pete', colour: '#5a2f1c', trim: '#ffd23f', skill: 0.972, wild: 0.2 },
      { name: 'Dusty', colour: '#c98a4a', trim: '#ff6a3c', skill: 0.98, wild: 0.3 },
      { name: 'Dustier', colour: '#a8683a', trim: '#ff6a3c', skill: 0.97, wild: 0.4 },
    ],
    prizes: [1400],
    honour: { faction: 'deep-drillers', amount: 10, says: 'The Deep Drillers think more of you' },
  },
  {
    id: 'soup-run',
    name: 'The Soup Run',
    surface: 'long-winter/hearth',
    station: 'kettle',
    laps: 2,
    place: 'snow',
    track: HEARTH,
    skin: 'nightshift',
    crates: [0.09, 0.23, 0.37, 0.52, 0.66, 0.8, 0.93],
    chase: {
      kind: 'getaway',
      who: 'Ivo',
      gap: 130,
      hold: 'Their hold on you',
      won: 'Home and dry',
      lost: 'They caught you',
      says: [[0.05, 'Thank you for coming. Are they behind us? Don’t tell me.'], [0.2, 'They wanted the recipe. I said it was carrots. It is not carrots.'], [0.4, 'I left a pan on their stove. It will be ready about now.'], [0.58, 'Is that the same snowman? He looks worried.'], [0.76, 'If we get back in time, there is soup for everybody. Not for them.'], [0.92, 'I can see the kettle! Go on, go on!']],
    },
    owner: {
      name: 'Marit Vane',
      role: 'Runs the rescues, and knits the hats',
      asks: 'The Frostbitten have taken Ivo, who makes the soup. You have no idea what this place is like without soup. My sister has got him out, and he is in the back of the racer now, but they have noticed. The town gate is frozen shut. Keep ahead of them for two laps while we thaw it, and don’t let them get close, or they will pull you in.',
      won: 'You brought him home! He is in the kitchen already, telling everybody that he did the flying. Sit down. Have a bowl.',
      placed: '',
      lost: 'They have him back, and they had the cheek to ask for bread. We will try again. Drop things behind you. They hate that.',
      ready: 'We have got Ivo out of there again, and he is in the back. He has brought sandwiches. Off you go.',
      again: 'You won’t believe it. He went back for his pan. Would you?',
    },
    racer: { name: 'Warm Seat', colour: '#f2f0e8', trim: '#ff9a8f' },
    rivals: [
      { name: 'Rime Jack', colour: '#27405f', trim: '#6fb7ff', skill: 1, wild: 0.16 },
      { name: 'Sister Sleet', colour: '#dfe8f2', trim: '#9a7dff', skill: 0.99, wild: 0.22 },
      { name: 'Nip', colour: '#1f2a3a', trim: '#5ef0ff', skill: 0.98, wild: 0.34 },
      { name: 'Tuck', colour: '#1f2a3a', trim: '#5ef0ff', skill: 0.97, wild: 0.34 },
    ],
    prizes: [1900],
    honour: { faction: 'warm-hands', amount: 10, says: 'The Warm Hands think more of you' },
  },
];

/** The races held at an outpost, if any. */
export const racesAt = (surface: string, station: string): RaceDef[] => RACES.filter((r) => r.surface === surface && r.station === station);
