import type { SystemDef } from '../sim/system';
import { type SystemPainting, paintSystem } from './painting';

const BLANK: SystemPainting = { stars: new Map(), nebula: { width: 2, height: 1, data: new Uint8Array(8) }, planets: new Map(), shapes: new Map() };

/** Paints solar systems on a background thread, so the game never stutters while one is prepared. */
export class Painter {
  private readonly paintings = new Map<string, Promise<SystemPainting>>();

  /** Starts painting a system, or returns the work already under way. */
  prepare(def: SystemDef): Promise<SystemPainting> {
    // The sky over a planet is drawn as you fly, so there is nothing to paint.
    if (def.ground) return Promise.resolve(BLANK);
    let painting = this.paintings.get(def.id);
    if (!painting) {
      // Without a background thread the game still works, with a short pause.
      painting = inBackground(def).catch(() => paintSystem(def));
      this.paintings.set(def.id, painting);
    }
    return painting;
  }

  /** Forgets every system except these. Each one holds many megabytes. */
  keepOnly(defs: SystemDef[]): void {
    const wanted = new Set(defs.map((d) => d.id));
    for (const id of this.paintings.keys()) if (!wanted.has(id)) this.paintings.delete(id);
  }
}

const inBackground = (def: SystemDef): Promise<SystemPainting> =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./paint-worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', ({ data }: MessageEvent<SystemPainting>) => {
      worker.terminate();
      resolve(data);
    });
    worker.addEventListener('error', () => {
      worker.terminate();
      reject(new Error('The background painter failed'));
    });
    worker.postMessage(def);
  });
