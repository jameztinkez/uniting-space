import { Engine } from '@babylonjs/core/Engines/engine';

/** 1 draws every pixel of the screen, up to twice the size of a plain one. Less draws fewer and stretches them. */
export const setSharpness = (engine: Engine, share: number): void =>
  engine.setHardwareScalingLevel(1 / (Math.min(window.devicePixelRatio || 1, 2) * share));

/** One graphics engine is shared by every solar system and by the tunnel between them. */
export const createEngine = (canvas: HTMLCanvasElement): Engine => {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: false });
  setSharpness(engine, 1);
  window.addEventListener('resize', () => engine.resize());
  return engine;
};
