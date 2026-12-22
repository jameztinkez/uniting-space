import type { SystemDef } from '../sim/system';
import { paintSystem } from './painting';

self.addEventListener('message', ({ data }: MessageEvent<SystemDef>) => {
  const painting = paintSystem(data);
  const pictures = [...painting.stars.values(), painting.nebula, ...painting.planets.values()];
  // Hands the memory over instead of copying it.
  self.postMessage(painting, { transfer: pictures.map((p) => p.data.buffer) });
});
