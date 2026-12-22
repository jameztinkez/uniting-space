import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import type { Loadout } from '../sim/parts';
import { type PlayerShip, buildShip } from './ship-model';
import { tunnelMaterial } from './shaders';

/** What the pilot sees between two solar systems. */
export class Tunnel {
  private readonly scene: Scene;
  private readonly material: ShaderMaterial;
  private ship: PlayerShip | null = null;
  private readonly glow: PointLight;
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private time = 0;
  private travel = 0;

  constructor(private readonly engine: Engine) {
    this.scene = new Scene(engine);
    this.scene.skipPointerMovePicking = true;
    // Matches the chase camera, so the ship does not appear to move when the tunnel begins.
    const camera = new TargetCamera('tunnel', new Vector3(0, 7.5, -44), this.scene);
    camera.minZ = 1;
    camera.maxZ = 2000;
    camera.fov = 0.95;
    camera.setTarget(new Vector3(0, 7.5, 0));

    const ambient = new HemisphericLight('ambient', Vector3.Up(), this.scene);
    ambient.intensity = 0.55;
    // Behind and above the ship, where the light falls on the side the camera sees.
    this.glow = new PointLight('tunnel', new Vector3(-30, 60, -70), this.scene);

    this.material = tunnelMaterial(this.scene);
    const screen = new Mesh('screen', this.scene);
    const data = new VertexData();
    data.positions = [-1, -1, 0, 3, -1, 0, -1, 3, 0];
    data.indices = [0, 1, 2];
    data.applyToMesh(screen);
    screen.material = this.material;
    screen.alwaysSelectAsActiveMesh = true;

  }

  /** Starts a journey between stars of these colours. */
  begin(from: string, to: string, loadout: Loadout): void {
    this.ship?.dispose();
    this.ship = buildShip(this.scene, loadout);
    this.ship.root.rotationQuaternion = Quaternion.Identity();
    // The tunnel itself is group 0, so it stays behind.
    for (const mesh of this.ship.root.getChildMeshes()) mesh.renderingGroupId = 1;
    this.time = this.travel = 0;
    const [near, far] = [Color3.FromHexString(from), Color3.FromHexString(to)];
    this.material.setColor3('from', near);
    this.material.setColor3('to', far);
    this.glow.diffuse = Color3.Lerp(far, Color3.White(), 0.4);
  }

  /** `progress` runs from 0 at the entrance to 1 at the exit. */
  render(progress: number, seconds: number): void {
    const pace = this.calm ? 0.25 : 1;
    this.time += seconds * pace;
    this.travel += seconds * (2 + progress * 5) * pace;
    this.material.setFloat('time', this.time);
    this.material.setFloat('travel', this.travel);
    this.material.setFloat('progress', progress);
    this.material.setFloat('aspect', this.engine.getAspectRatio(this.scene.activeCamera ?? this.scene.cameras[0]!));
    this.glow.intensity = 0.7 + progress;

    const sway = this.calm ? 0 : 1;
    if (!this.ship) return;
    const { root } = this.ship;
    root.position.set(Math.sin(this.time * 1.1) * 2.2 * sway, Math.sin(this.time * 1.7) * 1.2 * sway, 0);
    Quaternion.FromEulerAnglesToRef(
      Math.sin(this.time * 1.7 + 1) * 0.05 * sway,
      Math.sin(this.time * 1.1 + 1) * 0.06 * sway,
      Math.sin(this.time * 0.8) * 0.35 * sway,
      root.rotationQuaternion!,
    );
    this.ship.setThrust(1.6, Math.sin(this.time * 47) * Math.sin(this.time * 31));
    this.scene.render();
  }
}
