import type { SystemDef } from '../sim/system';
import { paintSystem } from './painting';

self.addEventListener('message', ({ data }: MessageEvent<SystemDef>) => {
  const painting = paintSystem(data);
  const pictures = [...painting.stars.values(), painting.nebula, ...painting.planets.values()];
  // Hands the memory over instead of copying it.
  const shapes = [...painting.shapes.values()].flatMap((s) => [s.positions.buffer, s.normals.buffer, s.indices.buffer, ...(s.colours ? [s.colours.buffer] : [])]);
  self.postMessage(painting, { transfer: [...pictures.map((p) => p.data.buffer), ...shapes] });
});
