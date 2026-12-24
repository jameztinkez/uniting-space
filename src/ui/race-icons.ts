import { EQUIPMENT_COLOURS } from '../render/race/equipment-colours';
import type { Equipment } from '../sim/race/equipment';
import { s } from './dom';

/** Each kind of racing equipment as a small drawing, 24 by 24. */
const LINES: Record<Equipment, string> = {
  shield: 'M12 2.5 20 5v6.4c0 4.8-3.3 8.2-8 10.1-4.7-1.9-8-5.3-8-10.1V5ZM12 6.5v11',
  mine: 'M12 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM12 2v4.5M12 17.5V22M2 12h4.5M17.5 12H22M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3',
  rockets: 'M7.5 2.5c1.8 2 2.5 4.2 2.5 7V17H5V9.5c0-2.8.7-5 2.5-7ZM16.5 2.5c1.8 2 2.5 4.2 2.5 7V17h-5V9.5c0-2.8.7-5 2.5-7ZM7.5 19.5v2.5M16.5 19.5v2.5',
  missile: 'M12 1.5c2.3 2.3 3.2 5 3.2 8V17l3.3 3.5h-13L8.8 17V9.5c0-3 .9-5.7 3.2-8ZM12 8.5v3',
  nuke: 'M12 21.5a9.5 9.5 0 1 0 0-19 9.5 9.5 0 0 0 0 19ZM12 13.8a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6ZM10.9 9.5 8.3 5M13.1 9.5 15.7 5M14.6 12h5.2M13.2 14.4l2.6 4.5M10.8 14.4l-2.6 4.5M9.4 12H4.2',
  cloak: 'M4.5 21V11a7.5 7.5 0 0 1 15 0v10l-2.5-2-2.5 2-2.5-2-2.5 2L7 19ZM9.3 10.5v2M14.7 10.5v2',
  emp: 'M13.5 2 5 13.5h6L10 22l9-12.5h-6.3Z',
};

export const equipmentIcon = (kind: Equipment): SVGSVGElement => {
  const icon = s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: 'kit' }, s('path', { d: LINES[kind] }));
  icon.style.color = EQUIPMENT_COLOURS[kind];
  return icon;
};
