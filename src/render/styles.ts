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
};
