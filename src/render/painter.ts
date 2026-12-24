import type { SystemDef } from '../sim/system';
import { type SystemPainting, paintSystem } from './painting';

const BLANK: SystemPainting = { stars: new Map(), nebula: { width: 2, height: 1, data: new Uint8Array(8) }, planets: new Map(), shapes: new Map() };

/** How many systems to hold. Each is about ten megabytes. */
const HELD = 5;

/** Work on one system. `stop` gives it up, and `done` then never comes. */
export interface Job {
  done: Promise<SystemPainting>;
  stop(): void;
}

/**
 * Paints solar systems on a background thread, so the game never stutters while one is prepared. Only one is painted at
 * a time: each keeps a whole processor core busy, and a phone needs the others to fly with.
 */
export class Painter {
  private readonly held = new Map<string, Promise<SystemPainting>>();
  private working: { id: string; job: Job } | null = null;
  /** Systems worth painting when there is nothing better to do, likeliest first. */
  private queue: SystemDef[] = [];

  constructor(private readonly start: (def: SystemDef) => Job = inBackground) {}

  /** Paints a system now, whatever else was going on, or returns it if it is done or under way. */
  prepare(def: SystemDef): Promise<SystemPainting> {
    // The sky over a planet is drawn as you fly, so there is nothing to paint.
    if (def.ground) return Promise.resolve(BLANK);
    const held = this.held.get(def.id);
    if (held) return held;
    this.stop();
    return this.paint(def);
  }

  /** Paints these one after another in the background, likeliest first, and gives up on anything else. */
  expect(defs: SystemDef[]): void {
    this.queue = defs.filter((d) => !d.ground);
    // Used last is kept longest.
    for (const def of [...this.queue].reverse()) this.touch(def.id);
    if (this.working && !this.queue.some((d) => d.id === this.working!.id)) this.stop();
    this.next();
  }

  private next(): void {
    if (this.working) return;
    const def = this.queue.find((d) => !this.held.has(d.id));
    if (def) void this.paint(def);
  }

  private paint(def: SystemDef): Promise<SystemPainting> {
    const job = this.start(def);
    this.working = { id: def.id, job };
    this.held.set(def.id, job.done);
    for (const id of this.held.keys()) if (this.held.size > HELD && id !== def.id) this.held.delete(id);
    void job.done.then(() => {
      if (this.working?.job !== job) return;
      this.working = null;
      this.next();
    });
    return job.done;
  }

  private stop(): void {
    if (!this.working) return;
    this.working.job.stop();
    this.held.delete(this.working.id);
    this.working = null;
  }

  private touch(id: string): void {
    const painting = this.held.get(id);
    if (!painting) return;
    this.held.delete(id);
    this.held.set(id, painting);
  }
}

const inBackground = (def: SystemDef): Job => {
  let worker: Worker | null = null;
  const done = new Promise<SystemPainting>((resolve) => {
    // Without a background thread the game still works, with a short pause.
    const paintHere = (): void => {
      worker?.terminate();
      resolve(paintSystem(def));
    };
    try {
      worker = new Worker(new URL('./paint-worker.ts', import.meta.url), { type: 'module' });
    } catch {
      return paintHere();
    }
    worker.addEventListener('message', ({ data }: MessageEvent<SystemPainting>) => {
      worker?.terminate();
      resolve(data);
    });
    worker.addEventListener('error', paintHere);
    worker.postMessage(def);
  });
  return { done, stop: () => worker?.terminate() };
};
