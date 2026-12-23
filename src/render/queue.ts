import type { Engine } from '@babylonjs/core/Engines/engine';

/** From EXT_disjoint_timer_query_webgl2, which TypeScript does not know. */
const TIME_ELAPSED = 0x88bf;
const DISJOINT = 0x8fbb;

/**
 * Knows how many frames the graphics chip has been given and not yet finished. Browsers let several pile up, and
 * then everything on the page, buttons included, waits for them. Holding the next one back keeps the page quick.
 * Where the browser allows, it also times how long the chip spends on each.
 */
export class FrameQueue {
  private readonly gl: WebGL2RenderingContext | null;
  private waiting: WebGLSync[] = [];
  private readonly canTime: boolean;
  private timing: WebGLQuery | null = null;
  private timed: WebGLQuery[] = [];

  constructor(engine: Engine) {
    const gl = engine._gl as unknown;
    this.gl = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext ? gl : null;
    this.canTime = !!this.gl?.getExtension('EXT_disjoint_timer_query_webgl2');
  }

  /** Draws a frame and adds it to the queue. */
  add(draw: () => void): void {
    const { gl } = this;
    if (!gl) return draw();
    if (this.canTime) this.timing = gl.createQuery();
    if (this.timing) gl.beginQuery(TIME_ELAPSED, this.timing);
    draw();
    if (this.timing) {
      gl.endQuery(TIME_ELAPSED);
      this.timed.push(this.timing);
      this.timing = null;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (sync) this.waiting.push(sync);
  }

  /** Seconds the chip spent on the last frame it finished, or null if there is no new one or the browser will not say. */
  takeCost(): number | null {
    const { gl } = this;
    if (!gl || this.timed.length === 0) return null;
    const disjoint = gl.getParameter(DISJOINT) as boolean;
    let cost: number | null = null;
    while (this.timed.length > 0 && gl.getQueryParameter(this.timed[0]!, gl.QUERY_RESULT_AVAILABLE)) {
      const query = this.timed.shift()!;
      if (!disjoint) cost = (gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e9;
      gl.deleteQuery(query);
    }
    return cost;
  }

  /** Frames still being drawn. */
  get length(): number {
    const { gl } = this;
    if (!gl) return 0;
    if (gl.isContextLost()) this.waiting = this.timed = [];
    while (this.waiting.length > 0 && gl.getSyncParameter(this.waiting[0]!, gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(this.waiting.shift()!);
    return this.waiting.length;
  }
}
