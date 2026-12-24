import type { World } from '../world';
import { RACES } from './events';

/** What each paint job is made of. The patterns are drawn in `src/render/race/shaders.ts`, in this order. */
export const PATTERNS = ['plain', 'chequers', 'embers', 'mane', 'football', 'flags', 'blocks', 'ice', 'feather', 'patches', 'mirror', 'circuit', 'ripples', 'stars', 'magnet', 'police', 'stickers', 'shadow', 'laurel', 'willow', 'steps', 'scales'] as const;

export interface Skin {
  name: string;
  note: string;
  pattern: (typeof PATTERNS)[number];
  /** The main colour, two more for the pattern, and the one that glows. */
  colours: [string, string, string];
  trim: string;
  /** Won somewhere secret, so nobody is told about it before. */
  secret?: boolean;
}

/** Paint for the borrowed racer. It changes nothing but how it looks. */
export const SKINS = {
  standard: { name: 'House colours', note: 'What everybody gets. Somebody has polished it.', pattern: 'plain', colours: ['#f2f0e8', '#f2f0e8', '#f2f0e8'], trim: '#ff9a3c' },
  champion: { name: 'Champion', note: 'Gold chequers. Not subtle, and not meant to be.', pattern: 'chequers', colours: ['#f7f1df', '#d9a227', '#8a5a0c'], trim: '#ffd75a' },
  scorched: { name: 'Scorched', note: 'It has been on fire. It may still be, a little.', pattern: 'embers', colours: ['#1c1a1d', '#ff5a1c', '#ffc14a'], trim: '#ff6a2a' },
  magnet: { name: 'Magnet', note: 'Red at one end, blue at the other. Spoons follow it home.', pattern: 'magnet', colours: ['#d8281e', '#1f5fd0', '#d8dde4'], trim: '#ffffff' },
  stardust: { name: 'Stardust', note: 'A clear night, all over. If you look closely, it looks back.', pattern: 'stars', colours: ['#0d1036', '#7a4ad8', '#fff4d0'], trim: '#8fd8ff' },
  longarm: { name: 'Long Arm', note: 'Black and white, with a blue light. People ahead of you slow down, and look innocent.', pattern: 'police', colours: ['#f4f4f0', '#15161c', '#2f7dff'], trim: '#5ea0ff' },
  nightshift: { name: 'Night Shift', note: 'Nobody saw you leave. Nobody saw you arrive. The soup was gone.', pattern: 'shadow', colours: ['#0b0c12', '#ff4d5e', '#23263a'], trim: '#ff4d5e' },
  pride: { name: 'Pride', note: 'A lion’s coat, with a mane at the back where the wind gets it.', pattern: 'mane', colours: ['#e8b35a', '#8a3f12', '#fff0c8'], trim: '#ffb52e' },
  matchday: { name: 'Match Day', note: 'Stitched like a football. Please don’t kick it.', pattern: 'football', colours: ['#f6f6f2', '#17181c', '#c9ccd2'], trim: '#5dff8a', secret: true },
  windhorse: { name: 'Wind Horse', note: 'Prayer flags in five colours. The wind reads them as you go.', pattern: 'flags', colours: ['#f4ead2', '#e0872a', '#8a1f2b'], trim: '#ffc85a' },
  blocks: { name: 'Building Blocks', note: 'Made of bricks. There is one missing, and somebody has trodden on it.', pattern: 'blocks', colours: ['#e33b2e', '#2f6fe0', '#ffd22e'], trim: '#5dff6a' },
  blackice: { name: 'Black Ice', note: 'You only see it when it is too late.', pattern: 'ice', colours: ['#0d1a2b', '#bfeaff', '#4aa8e0'], trim: '#8fe6ff' },
  peacock: { name: 'Peacock', note: 'An eye in every feather, and all of them are on the road.', pattern: 'feather', colours: ['#0b5f6b', '#1fae7a', '#e8b23a'], trim: '#45ffe0' },
  bestsuit: { name: 'Best Suit', note: 'Black and white, with whiskers. It chose you, not the other way round.', pattern: 'patches', colours: ['#f7f5f0', '#141318', '#ff9fb4'], trim: '#ffd873', secret: true },
  mirror: { name: 'Mirror', note: 'You can see everybody behind you. They can see themselves losing.', pattern: 'mirror', colours: ['#c4ccda', '#eef4ff', '#7f8aa6'], trim: '#e3a6ff' },
  circuit: { name: 'Circuit', note: 'Drawn by the machines of The Foundry. The lines do something. They won’t say what.', pattern: 'circuit', colours: ['#10231f', '#38ffb0', '#d8b04a'], trim: '#38ffb0' },
  shallows: { name: 'Shallows', note: 'Sunlight on the bottom of a pool.', pattern: 'ripples', colours: ['#128fb8', '#aef7ff', '#0a5b8a'], trim: '#ffe26a' },
  triumph: { name: 'Triumph', note: 'Purple, with gold leaves. Somebody ought to stand behind you and remind you that it’s only a race.', pattern: 'laurel', colours: ['#4a1a6a', '#e8b84a', '#7a2f9a'], trim: '#ffd23f' },
  bestchina: { name: 'Best China', note: 'Only comes out when there are visitors.', pattern: 'willow', colours: ['#f6f8fb', '#1f4fa8', '#d9a83a'], trim: '#6fa8ff' },
  jade: { name: 'Jade', note: 'Green stone and gold steps. They go up, whichever way you look at them.', pattern: 'steps', colours: ['#12805c', '#e8b83c', '#0a4a3a'], trim: '#5dffb0' },
  nightcatch: { name: 'Night Catch', note: 'Silver scales that light up at night. It’s the only fish anybody has seen on Saltmere.', pattern: 'scales', colours: ['#16324f', '#9fd8ea', '#ffd27a'], trim: '#7fe8ff' },
  stickers: { name: 'Been Everywhere', note: 'One sticker from every track. The one from Long Winter smells of carrots.', pattern: 'stickers', colours: ['#26304a', '#f07a1c', '#1f7fd0'], trim: '#ff9a3c' },
} as const satisfies Record<string, Skin>;

export type SkinId = keyof typeof SKINS;
export const SKIN_IDS = Object.keys(SKINS) as [SkinId, ...SkinId[]];
/** The ones that a story can give. */
export const PRIZE_SKINS = SKIN_IDS.slice(1) as [SkinId, ...SkinId[]];
export const skinOf = (id: SkinId): Skin => SKINS[id];

/** How each skin is won, in words, and whether the pilot has done it. Stories finished before there were skins count too. */
export const skinsFor = (world: World): { id: SkinId; won: boolean; how: string }[] => {
  const { pilot, tales } = world;
  return SKIN_IDS.map((id) => {
    if (id === 'standard') return { id, won: true, how: '' };
    const race = RACES.find((r) => r.skin === id);
    const tale = tales.find(({ def }) => def.steps.some((s) => s.reward?.skin === id));
    const won = pilot.skins.includes(id) || (!!race && pilot.races[race.id]?.place === 1) || (!!tale && pilot.stories[tale.key]?.done === true);
    const how = race ? `Win ${race.name}` : tale ? `Finish “${tale.def.name}”, a story in ${tale.system.name}` : 'Won in a story';
    return { id, won, how };
  });
};

/** The skin the pilot races in. */
export const skinWorn = (world: World): SkinId => (skinsFor(world).some(({ id, won }) => won && id === world.pilot.skin) ? world.pilot.skin : 'standard');
