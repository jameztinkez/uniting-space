/** Constellations that a system can have in its sky. */
export const FIGURES = ['lion', 'feather'] as const;
export type Figure = (typeof FIGURES)[number];

/** Its stars, as degrees across and up from the middle and how bright each is, and the pairs with a line between them. */
export const FIGURE_STARS: Record<Figure, { stars: [across: number, up: number, bright: number][]; lines: [number, number][] }> = {
  // The real one, as it looks from Earth: the head and mane on the right, and the tail on the left.
  lion: {
    stars: [
      [6.6, -6.7, 1], [6.9, -1.9, 0.6], [3.9, 1.1, 0.85], [4.6, 4.7, 0.6], [10.3, 7.3, 0.55], [12, 5.1, 0.65],
      [-9.1, 1.8, 0.75], [-9.1, -3.3, 0.6], [-17.4, -4.1, 0.85],
    ],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [2, 6], [6, 8], [8, 7], [7, 0], [6, 7]],
  },
  // Painted across the sky, so all it needs is a few bright stars down the middle of it.
  feather: { stars: [[0, 13, 1], [-0.6, 5, 0.5], [0.5, -2, 0.65], [-0.4, -9, 0.45], [0.8, -15, 0.6]], lines: [] },
};
