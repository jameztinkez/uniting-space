import '@fontsource/barlow-condensed/latin-400.css';
import '@fontsource/barlow-condensed/latin-600.css';
import './ui/style.css';
import { Sound } from './audio/sound';
import firstLight from './data/first-light.json';
import { Frame } from './render/frame';
import { View } from './render/view';
import { distance } from './sim/math';
import { STARTER_SHIP } from './sim/ship';
import { parseSystem } from './sim/system';
import { createWorld, stepWorld } from './sim/world';
import { Hud } from './ui/hud';
import { Input } from './ui/input';
import { bindMouseControls } from './ui/mouse-controls';
import { bindSoundControls } from './ui/sound-controls';

/** The simulation always advances in equal steps, so it behaves the same on any screen. */
const STEP = 1 / 60;
const MAX_CATCH_UP = 0.25;

const title = document.getElementById('title')!;
const status = document.getElementById('title-status')!;
const start = document.getElementById('start') as HTMLButtonElement;

const launch = (): void => {
  const canvas = document.getElementById('space') as HTMLCanvasElement;
  const world = createWorld(parseSystem(firstLight), STARTER_SHIP);
  const view = new View(canvas, world);
  const hud = new Hud(world);
  const sound = new Sound();
  const toggleMute = bindSoundControls(sound);
  const input = new Input(canvas, (command) => {
    if (command === 'next-target') hud.nextTarget();
    else if (command === 'mute') toggleMute();
    else if (command === 'settings') hud.toggleSettings();
    else hud.toggleHelp();
  });
  bindMouseControls(input);

  /** Hands the simulation the pilot's controls, aimed at whatever is under the mouse. */
  const readControls = () => {
    const range = world.lock ? distance(world.lock.position, world.ship.position) : 800;
    const aim = input.pointer ? view.aimPoint(input.pointer.x, input.pointer.y, range) : null;
    return { ...input.take(), aim };
  };

  let pending = 0;
  view.onFrame((seconds) => {
    pending += Math.min(seconds, MAX_CATCH_UP);
    while (pending >= STEP) {
      pending -= STEP;
      if (!input.enabled) continue;
      for (const event of stepWorld(world, readControls(), STEP)) {
        hud.announce(event);
        view.react(event, world);
        sound.react(event, world);
      }
    }
    // Draw between the last two steps so motion stays smooth at any frame rate.
    const frame = new Frame(world, pending / STEP);
    view.render(frame, seconds);
    if (!input.enabled) return;
    hud.update(frame, input, (offset) => view.toScreen(offset));
    sound.update(world);
  });

  status.textContent = world.def.description;
  start.hidden = false;
  start.focus();
  start.addEventListener('click', () => {
    title.hidden = true;
    input.enabled = true;
    sound.start();
    hud.show();
  });
  if (import.meta.env.DEV) Object.assign(window, { unitingSpace: { world, view, input, sound } });
};

// Let the title paint before the textures are generated.
requestAnimationFrame(() =>
  setTimeout(() => {
    try {
      launch();
    } catch (error) {
      console.error(error);
      status.textContent = `The game could not start. ${error instanceof Error ? error.message : ''}`;
    }
  }),
);
