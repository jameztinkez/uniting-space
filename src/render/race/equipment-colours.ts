import type { Equipment } from '../../sim/race/equipment';

/** One colour for each kind, used everywhere it appears. */
export const EQUIPMENT_COLOURS: Record<Equipment, string> = {
  shield: '#5ec8ff', mine: '#ff4b4b', rockets: '#ff9a3c', missile: '#ff5ab4', nuke: '#a8ff3a', cloak: '#b48cff', emp: '#ffe64a',
};
