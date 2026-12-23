import { type Level, called } from '../sim/factions';
import type { WorldEvent } from '../sim/world';

/** How two factions get on, in words. */
export const RELATION_NAMES: Record<Level, string> = {
  hostile: 'At war', wary: 'On bad terms', neutral: 'Not close', friendly: 'Friends', allied: 'Allies',
};

export const relationNews = ({ between: [a, b], level, better }: Extract<WorldEvent, { type: 'relation' }>): string => ({
  hostile: `${a.name} and ${called(b)} are now at war`, wary: `${a.name} and ${called(b)} are now on bad terms`,
  neutral: `${a.name} and ${called(b)} ${better ? 'have stopped arguing' : 'are no longer close'}`, friendly: `${a.name} and ${called(b)} are now friends`, allied: `${a.name} and ${called(b)} are now allies`,
})[level];
