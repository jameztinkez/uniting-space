import { Engine } from '@babylonjs/core/Engines/engine';

/** One graphics engine is shared by every solar system and by the tunnel between them. */
export const createEngine = (canvas: HTMLCanvasElement): Engine => {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: false });
  engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));
  window.addEventListener('resize', () => engine.resize());
  return engine;
};
