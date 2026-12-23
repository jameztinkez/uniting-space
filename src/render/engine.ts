import { Engine } from '@babylonjs/core/Engines/engine';

/** Very sharp screens have more pixels than anyone can tell apart in a moving picture, and each one makes heat. */
const MOST_PIXELS = 4_000_000;

/**
 * How many pixels to draw for each one the page counts, at full sharpness. Sharp screens get up to twice as many as
 * plain ones, within reason, and none gets fewer.
 */
export const densityFor = (ratio: number, width: number, height: number): number =>
  Math.min(ratio, 2, Math.max(1, Math.sqrt(MOST_PIXELS / Math.max(1, width * height))));

const density = (): number => densityFor(window.devicePixelRatio || 1, window.innerWidth, window.innerHeight);

/** On a screen this sharp, jagged edges are so small that less smoothing will do. */
export const isSharpScreen = (): boolean => density() >= 1.5;

let share = 1;

/** 1 draws every pixel worth drawing. Less draws fewer and stretches them. */
export const setSharpness = (engine: Engine, to: number): void => {
  share = to;
  engine.setHardwareScalingLevel(1 / (density() * share));
};

/** The place in a list of shares, sharpest first, of the last that still draws a pixel for each one the page counts, so that hardly anyone would notice. */
export const unnoticed = (shares: readonly number[]): number => Math.max(0, shares.filter((s) => s * density() >= 1).length - 1);

/** One graphics engine is shared by every solar system and by the tunnel between them. */
export const createEngine = (canvas: HTMLCanvasElement): Engine => {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: false });
  setSharpness(engine, 1);
  // The window may have moved to another screen, too.
  window.addEventListener('resize', () => {
    setSharpness(engine, share);
    engine.resize();
  });
  return engine;
};
