/**
 * What gives a solar system or a faction its look: the ships it flies, the stations it builds, the sky over it and what
 * stands on its planets. A faction takes its own look with it wherever it goes.
 */
export const THEMES = ['ice', 'fire', 'cloud', 'forest', 'buddhist', 'maya', 'roman', 'frontier', 'harbour', 'egyptian', 'neon', 'safari', 'gothic', 'machine', 'toy', 'living', 'football', 'cats', 'lions', 'hindu'] as const;
export type Theme = (typeof THEMES)[number];
