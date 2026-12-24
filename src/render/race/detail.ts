/** How much of a race to draw: all of it, a little less for phones, or as little as looks right. */
export type Detail = 'all' | 'phone' | 'least';

/** The step of sharpness to start each at, from 0, the sharpest. See `pace.ts`. */
export const STARTS_AT: Record<Detail, number> = { all: 0, phone: 1, least: 2 };
