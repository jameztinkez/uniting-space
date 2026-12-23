import type { Theme } from '../sim/themes';

export interface Style {
  /** Ship hulls, and the plates of stations. */
  hull: string;
  plates: string;
  /** Lamps, and the paint on tanks and crates. */
  lamp: string;
  paint: string;
  /** Specks drifting past the ship, from 0 to 1. */
  dust: [number, number, number];
}

export const STYLES: Record<Theme, Style> = {
  ice: { hull: '#c4dbe8', plates: '#b4cbd8', lamp: '#9fe6ff', paint: '#5d8fb0', dust: [0.75, 0.95, 1] },
  fire: { hull: '#6e564c', plates: '#6b5850', lamp: '#ff8a3c', paint: '#a8401f', dust: [1, 0.62, 0.32] },
  cloud: { hull: '#eceff5', plates: '#dfe4ec', lamp: '#ffd9ec', paint: '#e79ab8', dust: [1, 0.9, 0.97] },
  forest: { hull: '#8c7650', plates: '#8f8467', lamp: '#d8ff8a', paint: '#4f7f3c', dust: [0.78, 1, 0.62] },
  buddhist: { hull: '#c9782e', plates: '#b9a184', lamp: '#ffd27a', paint: '#9c3328', dust: [1, 0.86, 0.55] },
  maya: { hull: '#a08a6a', plates: '#a89a7c', lamp: '#6dffd0', paint: '#b2412c', dust: [0.68, 1, 0.86] },
  roman: { hull: '#d6cfc0', plates: '#cfc8ba', lamp: '#ffdc9a', paint: '#9a2430', dust: [1, 0.88, 0.76] },
  frontier: { hull: '#8f6f50', plates: '#9a7d5c', lamp: '#ffc070', paint: '#9c4a2c', dust: [1, 0.84, 0.6] },
  harbour: { hull: '#dfe3df', plates: '#b9c4c4', lamp: '#ffe9a0', paint: '#b8382c', dust: [0.7, 1, 0.95] },
  egyptian: { hull: '#d8b878', plates: '#cdb07c', lamp: '#ffd76a', paint: '#1f5fa8', dust: [1, 0.86, 0.55] },
  neon: { hull: '#3a3d58', plates: '#4a4d68', lamp: '#38f0ff', paint: '#d8289a', dust: [0.75, 0.7, 1] },
  safari: { hull: '#b8935a', plates: '#a88c62', lamp: '#ffd98a', paint: '#6f7f3a', dust: [1, 0.94, 0.66] },
  machine: { hull: '#e6ebef', plates: '#d9e0e5', lamp: '#58e0ff', paint: '#2f3a45', dust: [0.8, 0.95, 1] },
  toy: { hull: '#d8a463', plates: '#dcae70', lamp: '#fff0a0', paint: '#d8372c', dust: [1, 0.9, 0.7] },
  living: { hull: '#efe2dc', plates: '#c98a80', lamp: '#ffb0a0', paint: '#a8324a', dust: [1, 0.7, 0.66] },
  football: { hull: '#eef0ec', plates: '#d8dcd6', lamp: '#fff6d8', paint: '#2f8a45', dust: [0.8, 1, 0.8] },
  cats: { hull: '#c4c4c6', plates: '#e6e6e4', lamp: '#ffffff', paint: '#1a1a1e', dust: [0.9, 0.9, 0.9] },
  lions: { hull: '#d8a04a', plates: '#c99a58', lamp: '#ffdf9a', paint: '#7d3f16', dust: [1, 0.9, 0.7] },
  hindu: { hull: '#1c8794', plates: '#e8c79a', lamp: '#ffc65a', paint: '#e8871e', dust: [1, 0.84, 0.5] },
  gothic: { hull: '#77718a', plates: '#847f92', lamp: '#ffc98a', paint: '#6a2c52', dust: [0.86, 0.76, 1] },
};

/** Everybody in a duel, whatever system it is fought in. */
export const DUEL_COLOURS = { companion: '#5fd38d', rival: '#c79bff', foe: '#ff8a3d' } as const;
