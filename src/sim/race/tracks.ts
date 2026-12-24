import { corkscrew, loop } from './figures';
import type { Corner, TrackDef } from './track';

/** Grandstand: a canyon with a town in it. */
export const GRANDSTAND: TrackDef = {
  width: 46,
  corners: [
    // The straight past the seats.
    [-700, 40, -760, 54], [-300, 40, -780, 56], [100, 40, -790, 56], [500, 42, -770, 50],
    // A long left-hander, dropping into the canyon.
    [860, 34, -640], [1040, 14, -380], [1000, -14, -90], [800, -34, 90],
    // Right, and left again, along the canyon floor.
    [560, -42, 190], [430, -44, 370], [560, -44, 560], [840, -40, 660], [1010, -30, 850],
    // The hairpin.
    [940, -20, 1090, 52], [700, -10, 1160, 54], [470, 4, 1030, 50],
    // Up through the cliff.
    [260, 22, 830], [20, 42, 690], [-200, 80, 640],
    // Over the top, through the air, and down again.
    [-330, 116, 632, 50], [-430, 122, 640, 52], [-530, 84, 662, 54], [-690, 48, 718, 54], [-900, 24, 840, 52],
    // The big banked left, and home.
    [-1180, 20, 800], [-1350, 20, 560], [-1330, 24, 250], [-1160, 30, 10], [-1090, 36, -230], [-1190, 40, -450], [-1080, 40, -680],
  ],
  pads: [[0.04, 0], [0.105, 0.6], [0.225, 0.7], [0.315, -0.7], [0.405, 0], [0.53, 0], [0.575, 0.4], [0.64, 0], [0.735, 0], [0.84, -0.6], [0.93, 0.5]],
  tubes: [[0.55, 0.615]],
};

/** Anvil: between the chimneys, over a sea of melted metal. */
export const COIL: TrackDef = {
  width: 40,
  holds: true,
  corners: [
    [-620, 60, -900, 46], [-300, 60, -900, 46], [-10, 60, -900],
    ...loop([260, 60, -900], 90, 118, 78),
    // A wall of a left, climbing.
    [560, 60, -976], [760, 66, -950], [850, 80, -810], [850, 100, -600], [840, 124, -400],
    ...corkscrew([840, 134, -230], 0, 640, 1, 40),
    // A hairpin at the top, and left and right between the chimneys.
    [840, 134, 570], [844, 130, 710], [790, 124, 830], [670, 116, 830], [606, 104, 700], [592, 90, 550], [530, 70, 410],
    [410, 52, 300], [260, 32, 220], [205, 18, 80], [230, 10, -70], [150, 6, -205], [0, 10, -215], [-120, 22, -120], [-250, 36, -90], [-390, 58, -120], [-450, 74, 40],
    ...loop([-450, 86, 240], 0, 126, -84),
    [-536, 92, 440], [-560, 108, 620], [-660, 130, 780], [-830, 140, 810], [-970, 130, 700], [-1010, 112, 520],
    ...corkscrew([-1010, 100, 350], 180, 560, -1, 26),
    [-1010, 92, -390], [-1024, 78, -570], [-1010, 66, -740], [-930, 60, -870], [-780, 60, -900, 46],
  ],
  pads: [[0.03, 0], [0.066, 0], [0.225, 0.5], [0.3, -0.5], [0.41, 0], [0.5, 0.6], [0.605, 0], [0.76, -0.6], [0.85, 0], [0.955, 0.4]],
  tubes: [],
};

/** Five petals, seen from above, with something tied into the space between some of them. */
const garland = (): Corner[] => {
  const corners: Corner[] = [];
  const PETALS = 5;
  const STEPS = 60;
  // It starts on the straight between two petals.
  const at = (from: number): [number, number, number] => {
    const a = from + Math.PI / 10;
    const r = 900 + 165 * Math.cos(PETALS * a);
    return [Math.sin(a) * r, 150 + 45 * Math.sin(a * 2 + 0.6) + 22 * Math.cos(PETALS * a), -Math.cos(a) * r];
  };
  const heading = (a: number): number => {
    const [p, q] = [at(a - 0.01), at(a + 0.01)];
    return (Math.atan2(q[0] - p[0], q[2] - p[2]) * 180) / Math.PI;
  };
  // Where it runs straight for a moment, from one petal to the next.
  const ties = [{ step: 6, make: 'loop' }, { step: 24, make: 'screw' }, { step: 30, make: 'loop' }, { step: 48, make: 'screw' }] as const;
  let left: [number, number] = [0, 0];
  let since = 99;
  for (let i = 0; i < STEPS; i++) {
    const a = (i / STEPS) * Math.PI * 2;
    const [x, y, z] = at(a);
    // A loop comes out beside where it went in. The track finds its way back over the next few corners.
    const share = Math.max(0, 1 - since / 7);
    const back = share * share * (3 - 2 * share);
    const here: [number, number, number] = [x + left[0] * back, y, z + left[1] * back];
    since += 1;
    // A corkscrew takes the place of the corners on both sides of it.
    if (ties.some((t) => t.make === 'screw' && Math.abs(t.step - i) <= 2 && t.step - i !== 2)) continue;
    const tie = ties.find((t) => t.step === (t.make === 'screw' ? i + 2 : i));
    if (!tie) corners.push([...here, i < 2 || i > 57 ? 48 : undefined]);
    else if (tie.make === 'loop') {
      const way = heading(a);
      corners.push(...loop(here, way, 124, 82));
      const r = (way / 180) * Math.PI;
      left = [Math.cos(r) * 82, -Math.sin(r) * 82];
      since = 0;
    } else {
      const end = at(((i + 4) / STEPS) * Math.PI * 2);
      const [dx, dz] = [end[0] - here[0], end[2] - here[2]];
      corners.push(...corkscrew(here, (Math.atan2(dx, dz) * 180) / Math.PI, Math.hypot(dx, dz), 1, 36, end[1] - here[1]));
    }
  }
  return corners;
};

/** Gokul: high over the clouds, in the shape of a flower. */
export const GARLAND: TrackDef = {
  width: 42,
  holds: true,
  corners: garland(),
  pads: [[0.025, 0], [0.08, 0.5], [0.2, 0], [0.29, -0.5], [0.38, 0.4], [0.49, 0], [0.58, -0.6], [0.68, 0.5], [0.78, 0], [0.9, 0]],
  tubes: [],
};

/** Ochre: one road, all the way round. */
export const COPPERHEAD: TrackDef = {
  width: 46,
  wild: true,
  corners: [
    [-500, 20, -900, 52], [-100, 20, -940, 52], [300, 24, -920], [680, 40, -820],
    // Round the big mesa, and down into the dry river.
    [920, 58, -560], [860, 62, -260], [650, 44, -40], [610, 26, 210], [790, 10, 430], [1040, 2, 640],
    [1050, -4, 930], [790, -10, 1090], [480, -6, 1000], [310, 12, 740], [60, 44, 590],
    // Over the ridge.
    [-180, 84, 600, 50], [-330, 112, 640, 52], [-440, 116, 670, 54], [-560, 80, 705, 54], [-740, 44, 760, 54],
    [-1000, 26, 760], [-1180, 20, 540], [-1110, 12, 270], [-860, 2, 130], [-690, -4, -90], [-800, 0, -330], [-1050, 8, -500], [-1080, 14, -740], [-850, 18, -890],
  ],
  pads: [[0.05, 0], [0.14, 0.5], [0.23, -0.5], [0.31, 0], [0.42, 0.5], [0.53, 0], [0.66, 0], [0.75, -0.5], [0.86, 0.4], [0.95, 0]],
  tubes: [],
};

/** Hearth: out of the snow, and back to the town with the kettle on. */
export const HEARTH: TrackDef = {
  width: 46,
  wild: true,
  corners: [
    [-400, 60, -1000, 52], [0, 60, -1030, 52], [400, 60, -1000], [740, 50, -850],
    [820, 38, -560], [640, 24, -330], [650, 12, -80], [900, 0, 50], [1150, -8, 260], [1130, -10, 550], [860, -6, 690],
    [590, 6, 700], [390, 22, 860], [280, 42, 1080], [40, 62, 1190], [-230, 88, 1100],
    // Off the top of the glacier.
    [-390, 118, 920, 50], [-500, 134, 780, 52], [-580, 122, 670, 54], [-690, 88, 520, 54], [-810, 62, 350, 54],
    [-1000, 50, 160], [-1220, 42, -20], [-1230, 42, -300], [-980, 44, -420], [-810, 50, -600], [-740, 58, -840],
  ],
  pads: [[0.05, 0], [0.15, -0.5], [0.24, 0.5], [0.33, 0], [0.44, -0.5], [0.545, 0], [0.7, 0], [0.8, 0.5], [0.9, 0], [0.965, 0]],
  tubes: [],
};

/** Casus: twice up and down an arena, then out through the gate, over an aqueduct, and round again. */
export const CIRCUS: TrackDef = {
  width: 46,
  wild: true,
  seats: [{ start: -330, count: 26, side: 1 }, { start: 1560, count: 9, side: 1 }],
  clear: [[-420, -800, 720, -560], [-190, 590, 620, 700, 34]],
  corners: [
    [-700, 30, -920, 56], [-300, 30, -920, 56], [100, 30, -920, 56], [480, 30, -920, 54],
    // Round the end of the arena, and back up the other side of the statues.
    [770, 30, -860], [890, 32, -690], [820, 34, -520], [600, 36, -460], [300, 36, -460], [-50, 38, -460], [-340, 40, -450],
    // Back again.
    [-590, 42, -380], [-690, 46, -210], [-590, 52, -50], [-350, 56, 0], [0, 60, 0], [350, 64, 10],
    // Out of the gate, and up on to the aqueduct.
    [660, 72, 70], [860, 84, 250], [830, 98, 470], [610, 110, 610], [280, 118, 640], [-40, 120, 640],
    // Somebody forgot to finish it.
    [-210, 142, 640, 50], [-320, 152, 640, 52], [-430, 122, 640, 54], [-590, 82, 636, 54], [-780, 56, 610, 54],
    [-1030, 44, 510], [-1200, 36, 290], [-1250, 32, 20], [-1240, 30, -290], [-1180, 30, -620], [-1000, 30, -850],
  ],
  pads: [[0.045, 0], [0.12, 0.6], [0.21, 0], [0.3, 0.6], [0.4, 0], [0.5, -0.5], [0.585, 0], [0.74, 0], [0.83, 0.5], [0.93, 0]],
  tubes: [],
};

/** Ceiba: through the jungle, up the front of a pyramid, and off the top. */
export const FROG: TrackDef = {
  width: 45,
  wild: true,
  clear: [[20, -640, 180, -480], [-580, 450, -230, 770, 22]],
  corners: [
    [-500, 60, -950, 52], [-100, 60, -960, 52], [300, 58, -940], [630, 50, -810],
    // Down among the roots.
    [760, 36, -570], [640, 24, -350], [400, 14, -230], [300, 6, -20], [440, 0, 190], [720, -4, 250], [980, -6, 370],
    [1070, -4, 640], [900, 4, 880], [610, 16, 940], [350, 30, 830], [170, 46, 640], [-60, 70, 540],
    // Up the steps.
    [-240, 104, 560, 50], [-350, 126, 590, 52], [-460, 126, 620, 54], [-580, 88, 660, 54], [-760, 58, 720, 54],
    [-1000, 44, 710], [-1190, 34, 500], [-1130, 26, 240], [-880, 20, 90], [-660, 18, -90], [-650, 22, -330], [-850, 30, -480],
    [-1100, 40, -580], [-1170, 50, -790], [-990, 58, -950], [-740, 60, -960],
  ],
  pads: [[0.05, 0], [0.145, -0.5], [0.24, 0.5], [0.33, 0], [0.43, -0.5], [0.525, 0], [0.68, 0], [0.77, -0.5], [0.87, 0.5], [0.96, 0]],
  tubes: [],
};

/** Part of a turn round something, going up or down, as corners. Angles are in degrees from its south side, going round by the east. */
const round = ([x, y, z]: [number, number, number], r: number, from: number, to: number, climb: number, step = 30): Corner[] => {
  const n = Math.round(Math.abs(to - from) / step);
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / n) / 180) * Math.PI;
    return [x + Math.sin(a) * r, y + (i / n) * climb, z - Math.cos(a) * r];
  });
};

/** Where the big teacup stands, and how far from its middle the track goes round it. */
export const TEACUP = { x: 520, z: -600, r: 300 } as const;

/** Cirrus: up round a teacup, through the handle, and home by way of the teapots. */
export const TEATIME: TrackDef = {
  width: 42,
  holds: true,
  corners: [
    [-620, 60, -900, 46], [-300, 60, -900, 46], [0, 60, -900], [270, 60, -900],
    ...round([TEACUP.x, 62, TEACUP.z], TEACUP.r, 0, 540, 176),
    [260, 240, -300], [90, 240, -300],
    ...loop([-90, 238, -300], 270, 92, 80),
    [-280, 232, -214], [-480, 218, -150], [-610, 200, 20], [-600, 182, 230], [-450, 168, 420], [-220, 156, 520], [-40, 150, 540],
    ...corkscrew([110, 148, 540], 90, 600, 1, 38),
    [880, 142, 530], [1060, 128, 420], [1140, 108, 200], [1150, 90, -80], [1150, 74, -400], [1130, 58, -720], [1030, 46, -1010], [830, 40, -1170],
    ...loop([600, 38, -1210], 270, 118, 84),
    [400, 38, -1126], [120, 40, -1140], [-200, 44, -1200], [-540, 50, -1260], [-830, 54, -1250], [-1040, 58, -1130], [-1050, 60, -970], [-880, 60, -900],
  ],
  pads: [[0.03, 0], [0.105, 0.5], [0.2, 0.5], [0.3, 0], [0.4, 0], [0.5, 0.5], [0.6, 0], [0.7, 0.5], [0.79, 0], [0.9, -0.5]],
  tubes: [],
};

/** Saltmere: out over the water at night, from lamp to lamp. */
export const LAMPS: TrackDef = {
  width: 41,
  holds: true,
  corners: [
    [-600, 44, -800, 46], [-250, 44, -800, 46], [80, 44, -800],
    // Through a waterspout.
    ...corkscrew([260, 44, -800], 90, 620, -1, 36),
    [1070, 46, -790], [1260, 54, -680], [1310, 66, -470], [1190, 82, -290], [960, 100, -210], [700, 116, -180], [440, 126, -160],
    ...loop([220, 130, -150], 270, 100, -84),
    [30, 130, -234], [-190, 128, -210], [-430, 118, -120], [-590, 102, 50], [-600, 82, 270], [-460, 62, 440], [-220, 46, 520],
    [40, 34, 540], [290, 28, 630], [430, 26, 830], [320, 26, 1040], [80, 28, 1100],
    ...loop([-160, 30, 1100], 270, 124, 84),
    [-380, 32, 1186], [-680, 36, 1160], [-930, 40, 1030], [-1060, 44, 810], [-1090, 46, 560],
    ...corkscrew([-1090, 48, 380], 180, 560, 1, 30),
    [-1090, 46, -360], [-1080, 44, -570], [-980, 44, -740], [-800, 44, -800],
  ],
  pads: [[0.03, 0], [0.2, 0.5], [0.28, 0], [0.345, 0], [0.43, 0.5], [0.53, 0], [0.61, -0.6], [0.69, 0], [0.8, 0.5], [0.95, 0]],
  tubes: [],
};
