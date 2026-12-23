import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Scene } from '@babylonjs/core/scene';
import { type Vec3, clamp, distance, normalize, sub } from '../sim/math';
import type { CloudDef } from '../sim/system';
import type { World } from '../sim/world';
import { cloudMaterial, waterMaterial } from './shaders';

/** Haze at the edge of a cloud and deep inside. At the deepest, things fade out about a kilometre away. */
const THIN = 0.0004;
const THICK = 0.0012;
/** Water is clearer than that, but it goes on for longer. */
const [SHALLOW, DEEP] = [0.00026, 0.00058];
/** How far down it is before no more light gets through. */
const DARK = 9000;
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
  /** How far down in the water the ship is, 0 to 1, and what colour it is there. */
  down = 0;
  colour: Color3 | null = null;

  constructor(private readonly scene: Scene, world: World, noise: BaseTexture, calm: boolean) {
    this.clouds = world.def.clouds.map((def) => {
      const colour = Color3.FromHexString(def.colour);
      const water = def.made === 'water';
      const material = water ? waterMaterial(def.id, scene, noise) : cloudMaterial(def.id, scene, noise);
      material.setColor3('colour', colour);
      material.setFloat('radius', def.radius);
      if (!water) {
        material.setFloat('seed', def.seed % 97);
        material.setFloat('flicker', calm ? 0 : 1);
      }
      const mesh = CreateSphere(def.id, { diameter: def.radius * 2 * OVERSIZE, segments: water ? 64 : 24 }, scene);
      mesh.material = material;
      const [x, y, z] = def.position;
      return { def, position: { x, y, z }, mesh, material, haze: colour.multiply(colour).scale(water ? 0.8 : 0.26) };
    });
    // On for the whole system: switching it at the edge of a cloud would rebuild every material mid-flight.
    if (this.clouds.length > 0) scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0;
  }

  /** Sorts out what the haze covers. Call once everything in the system is built. */
  adopt(meshes: Mesh[], world: World): void {
    const placesInClouds = new Set(world.places.filter((p) => p.cloud).map((p) => p.id));
    const raiders = new Set(world.raiders.map((r) => r.id));
    const eels = world.worms.filter((w) => w.field.cloud).map((w) => w.id);
    for (const mesh of meshes) {
      if (this.clouds.some((c) => c.mesh === mesh)) continue;
      const place = rootOf(mesh);
      // Fog would turn glows into solid squares, since they are added to what is behind them.
      const glows = mesh.material?.alphaMode === Constants.ALPHA_ADD;
      const roams = raiders.has(place) || mesh.name.startsWith('bolt') || /^(torpedo|crate|mine-|whale|fish)/.test(mesh.name) || eels.some((id) => place.startsWith(id));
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

  update(relative: (p: Vec3) => Vector3, eye: Vector3, ship: Vec3, time: number, sun: Vec3): void {
    const around = this.clouds.find((c) => distance(c.position, ship) < c.def.radius);
    const depth = around ? 1 - distance(around.position, ship) / around.def.radius : 0;
    const water = around?.def.made === 'water';
    this.down = around && water ? clamp((around.def.radius - distance(around.position, ship)) / DARK, 0, 1) : 0;
    this.density = water ? SHALLOW + (DEEP - SHALLOW) * clamp(this.down * 2, 0, 1) : around ? THIN + (THICK - THIN) * clamp(depth / 0.3, 0, 1) : 0;
    this.scene.fogDensity = this.density;
    if (around) this.scene.fogColor.copyFrom(around.haze).scaleInPlace(water ? 1 - 0.86 * this.down : 1);
    this.colour = around && water ? this.scene.fogColor : null;

    for (const cloud of this.clouds) {
      const centre = relative(cloud.position);
      const inside = centre.subtract(eye).length() < cloud.def.radius * OVERSIZE;
      cloud.mesh.position.copyFrom(centre);
      // From outside, the near side covers what the cloud holds. From inside, only the far side is left to draw.
      cloud.material.cullBackFaces = !inside;
      cloud.material.setVector3('eye', eye);
      cloud.material.setVector3('centre', centre);
      cloud.material.setFloat('time', time);
      if (cloud.def.made === 'water') {
        const { x, y, z } = normalize(sub(sun, cloud.position));
        cloud.material.setVector3('sunDirection', new Vector3(x, y, z));
        cloud.material.setColor3('haze', this.scene.fogColor);
        cloud.material.setFloat('murk', this.density);
        cloud.material.setFloat('within', inside ? 1 : 0);
        cloud.mesh.alphaIndex = around ? CLOUD : LAST;
        continue;
      }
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
