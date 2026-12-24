import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { Loadout } from '../sim/parts';
import { type PlayerShip, buildShip } from './ship-model';

/** Radians a second, when nobody is holding it. */
const TURN = 0.5;
/** The most pixels to draw for each one the page counts. It is a small picture, and phones are warm enough already. */
const SHARP = 2;

/** A ship turning round slowly by itself, for the showroom. Dragging turns it by hand. */
export class ShipStage {
  readonly canvas = document.createElement('canvas');
  private engine: Engine | null = null;
  private scene: Scene | null = null;
  private ship: PlayerShip | null = null;
  private shown = '';
  private angle = 2.5;
  private tilt = 0.3;
  private held = false;

  constructor() {
    const { canvas } = this;
    canvas.className = 'stage';
    canvas.setAttribute('role', 'img');
    canvas.addEventListener('pointerdown', (e) => {
      this.held = true;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.held) return;
      this.angle -= e.movementX * 0.01;
      this.tilt = Math.min(1.2, Math.max(-0.5, this.tilt + e.movementY * 0.008));
    });
    for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, () => { this.held = false; });
  }

  /** Puts a ship on the stage. The canvas has to be on the page by then. */
  show(loadout: Loadout, name: string): void {
    this.canvas.setAttribute('aria-label', `${name}, turning round slowly`);
    this.start();
    const next = JSON.stringify(loadout);
    if (next === this.shown) return;
    this.shown = next;
    this.ship?.dispose();
    this.ship = buildShip(this.scene!, loadout);
    this.ship.setThrust(0.25, 0);
  }

  /** Gives everything back to the graphics chip. It starts again by itself when next shown. */
  close(): void {
    this.engine?.stopRenderLoop();
    this.ship?.dispose();
    this.scene?.dispose();
    this.engine?.dispose();
    this.engine = this.scene = this.ship = null;
    this.shown = '';
  }

  private start(): void {
    if (this.engine) return;
    this.engine = new Engine(this.canvas, true, { alpha: true, stencil: false });
    this.engine.setHardwareScalingLevel(1 / Math.min(SHARP, window.devicePixelRatio || 1));
    const scene = this.scene = new Scene(this.engine);
    scene.clearColor = new Color4(0, 0, 0, 0);
    const camera = new TargetCamera('stage', new Vector3(0, 0, -30), scene);
    camera.fov = 0.72;
    const sun = new DirectionalLight('sun', new Vector3(-0.5, -0.8, 0.7), scene);
    sun.intensity = 1.15;
    const ambient = new HemisphericLight('ambient', Vector3.Up(), scene);
    ambient.intensity = 0.5;
    ambient.groundColor = new Color3(0.2, 0.22, 0.32);
    let size = '';
    this.engine.runRenderLoop(() => {
      const { canvas, engine } = this;
      // Off the page for now, so there is nothing to see.
      if (!engine || !canvas.isConnected || canvas.clientWidth === 0) return;
      const now = `${canvas.clientWidth} ${canvas.clientHeight}`;
      if (now !== size) engine.resize();
      size = now;
      const passed = Math.min(0.1, engine.getDeltaTime() / 1000);
      if (!this.held) this.angle += TURN * passed;
      // Far enough off to fit it in, whichever way round it is and whatever shape the picture is.
      const far = 27 * Math.max(1, 1.5 / (canvas.clientWidth / canvas.clientHeight));
      camera.position.set(Math.sin(this.angle) * Math.cos(this.tilt) * far, Math.sin(this.tilt) * far + 0.5, Math.cos(this.angle) * Math.cos(this.tilt) * far);
      camera.setTarget(new Vector3(0, 0.4, -0.6));
      scene.render();
    });
  }
}
