/** What a faction thinks of the pilot, from worst to best. */
export const LEVELS = ['hostile', 'wary', 'neutral', 'friendly', 'allied'] as const;
export type Level = (typeof LEVELS)[number];

/** Standing runs from -100 to 100. Each level starts here. */
export const FROM: Record<Level, number> = { hostile: -100, wary: -40, neutral: -10, friendly: 25, allied: 60 };

export const levelAt = (standing: number): Level => [...LEVELS].reverse().find((level) => standing >= FROM[level]) ?? 'hostile';
