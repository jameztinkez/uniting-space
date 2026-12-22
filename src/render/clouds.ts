import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { type Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Scene } from '@babylonjs/core/scene';
import { type Vec3, clamp, distance } from '../sim/math';
import type { CloudDef } from '../sim/system';
import type { World } from '../sim/world';
import { cloudMaterial } from './shaders';
import { noiseTexture } from './textures';

/** Haze at the edge of a cloud and deep inside. At the deepest, things fade out about a kilometre away. */
const THIN = 0.0004;
const THICK = 0.0012;
/** The drawn ball is a little larger than the cloud, because its flat faces cut inside the true sphere. */
const OVERSIZE = 1.015;

/** Transparent things draw in this order from inside a cloud: what lies beyond it, the cloud, then what shares it. */
const BEYOND = 1;
const CLOUD = 2;
const LAST = Number.MAX_VALUE;

interface DrawnCloud {
  def: CloudDef;
  position: Vec3;
  mesh: Mesh;
  material: ShaderMaterial;
  haze: Color3;
}

/** Plasma clouds: glowing from outside, and thick haze from within. */
export class Clouds {
  private readonly clouds: DrawnCloud[];
  private within: Mesh[] = [];
  private readonly outside: Mesh[] = [];
  private density = 0;

  constructor(private readonly scene: Scene, world: World, calm: boolean) {
    const noise = world.def.clouds.length > 0 ? noiseTexture(scene) : null;
    this.clouds = world.def.clouds.map((def) => {
      const colour = Color3.FromHexString(def.colour);
      const material = cloudMaterial(def.id, scene, noise!);
      material.setColor3('colour', colour);
      material.setFloat('radius', def.radius);
      material.setFloat('seed', def.seed % 97);
      material.setFloat('flicker', calm ? 0 : 1);
      const mesh = CreateSphere(def.id, { diameter: def.radius * 2 * OVERSIZE, segments: 24 }, scene);
      mesh.material = material;
      const [x, y, z] = def.position;
      return { def, position: { x, y, z }, mesh, material, haze: colour.multiply(colour).scale(0.26) };
    });
    // On for the whole system: switching it at the edge of a cloud would rebuild every material mid-flight.
    if (this.clouds.length > 0) scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0;
  }

  /** Sorts out what the haze covers. Call once everything in the system is built. */
  adopt(meshes: Mesh[], world: World): void {
    const placesInClouds = new Set(world.places.filter((p) => p.cloud).map((p) => p.id));
    const raiders = new Set(world.raiders.map((r) => r.id));
    for (const mesh of meshes) {
      if (this.clouds.some((c) => c.mesh === mesh)) continue;
      const place = rootOf(mesh);
      // Fog would turn glows into solid squares, since they are added to what is behind them.
      const glows = mesh.material?.alphaMode === Constants.ALPHA_ADD;
      const roams = raiders.has(place) || mesh.name.startsWith('bolt') || /^(torpedo|crate|mine-)/.test(mesh.name);
      mesh.applyFog = !glows && (roams || placesInClouds.has(place));
      const near = place === 'ship' || mesh.name.startsWith('flash') || /^(dust|scan-pulse|mining-beam|emp-pulse|aegis)$/.test(mesh.name);
      (near || roams || placesInClouds.has(place) ? this.within : this.outside).push(mesh);
    }
  }

  /** Lets go of meshes that are about to be removed. */
  forget(meshes: Mesh[]): void {
    const gone = new Set(meshes);
    this.within = this.within.filter((m) => !gone.has(m));
  }

  update(relative: (p: Vec3) => Vector3, eye: Vector3, ship: Vec3, time: number): void {
    const around = this.clouds.find((c) => distance(c.position, ship) < c.def.radius);
    const depth = around ? 1 - distance(around.position, ship) / around.def.radius : 0;
    this.density = around ? THIN + (THICK - THIN) * clamp(depth / 0.3, 0, 1) : 0;
    this.scene.fogDensity = this.density;
    if (around) this.scene.fogColor.copyFrom(around.haze);

    for (const cloud of this.clouds) {
      const centre = relative(cloud.position);
      const inside = centre.subtract(eye).length() < cloud.def.radius * OVERSIZE;
      cloud.mesh.position.copyFrom(centre);
      // From outside, the near side covers what the cloud holds. From inside, only the far side is left to draw.
      cloud.material.cullBackFaces = !inside;
      cloud.material.setVector3('eye', eye);
      cloud.material.setVector3('centre', centre);
      cloud.material.setFloat('time', time);
      // Haze filling the screen shows less detail and costs the most, so take fewer steps through it.
      const away = centre.subtract(eye).length() / cloud.def.radius;
      cloud.material.setFloat('steps', Math.round(clamp(6 + (away - 1) * 8, 6, 14)));
      cloud.mesh.alphaIndex = around ? CLOUD : LAST;
    }
    for (const mesh of this.within) mesh.alphaIndex = around ? LAST : BEYOND;
    for (const mesh of this.outside) mesh.alphaIndex = around ? BEYOND : LAST;
  }

  /** How much of something `range` metres away shows through the haze around the ship, 0 to 1. */
  clarity(range: number): number {
    return Math.exp(-((range * this.density) ** 2));
  }
}

const rootOf = (mesh: Mesh): string => {
  let node: { name: string; parent: unknown } = mesh;
  while (node.parent) node = node.parent as typeof node;
  return node.name;
};
