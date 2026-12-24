import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { SKINS, SKIN_IDS, type SkinId } from '../../sim/race/skins';
import { RacerModel } from './racer-model';
import { RacePaints } from './shaders';

const SIZE = [384, 216] as const;
/** Clear white light, so that paint looks as it is. */
const DAY = { zenith: '#6f86b8', middle: '#aeb9cf', horizon: '#dfe3ea', sun: '#fff2dd', rock: ['#000000', '#000000', '#000000', '#000000'], left: '#ffffff', right: '#ffffff', haze: 60000 } as const;

let pictures: Promise<Record<SkinId, string>> | null = null;

const draw = async (): Promise<Record<SkinId, string>> => {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = SIZE;
  // A graphics engine of its own for a moment, because the game's one is busy with the view behind this screen.
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: false, premultipliedAlpha: false });
  try {
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0, 0, 0, 0);
    const camera = new TargetCamera('picture', new Vector3(8.4, 6.6, 8.6), scene);
    camera.setTarget(new Vector3(0.25, 0.1, 0.1));
    camera.fov = 0.52;
    camera.minZ = 0.5;
    const paints = new RacePaints(scene, { ...DAY, rock: [...DAY.rock] }, new Vector3(0.45, 0.8, 0.42).normalize());
    paints.update(camera.position, 2.2);
    const shine = paints.solid(0.75);
    const made = {} as Record<SkinId, string>;
    for (const id of SKIN_IDS) {
      const model = new RacerModel(scene, paints, shine, paints.skin(SKINS[id]), SKINS[id].colours[0], SKINS[id].trim);
      model.setThrust(0, 0);
      paints.update(camera.position, 2.2);
      await scene.whenReadyAsync();
      scene.render();
      made[id] = canvas.toDataURL('image/png');
      model.root.dispose();
    }
    scene.dispose();
    return made;
  } finally {
    engine.dispose();
  }
};

/** A picture of the racer in each skin, drawn the first time somebody asks. */
export const skinPictures = (): Promise<Record<SkinId, string>> => (pictures ??= draw().catch((error: unknown) => {
  pictures = null;
  throw error;
}));
