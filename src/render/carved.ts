import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { paint } from './models';
import type { Shape } from './nets';
import { Surface, type SurfaceKind } from './surface';

/** Something with tunnels through it, or in pieces. */
export const buildCarved = (scene: Scene, id: string, shape: Shape, look: SurfaceKind, colour: string, noise: BaseTexture): { mesh: Mesh; surface: Surface } => {
  const mesh = new Mesh(id, scene);
  const data = new VertexData();
  Object.assign(data, { positions: shape.positions, normals: shape.normals, indices: shape.indices });
  if (shape.colours) data.colors = shape.colours;
  data.applyToMesh(mesh);
  mesh.hasVertexAlpha = false;
  const material = paint(scene, id, colour, look === 'flesh' ? 0.35 : 0.04);
  if (look === 'plasma' || look === 'blaze' || look === 'burst') {
    material.disableLighting = true;
    material.emissiveColor = Color3.FromHexString(colour);
  }
  mesh.material = material;
  return { mesh, surface: new Surface(material, look, noise) };
};
