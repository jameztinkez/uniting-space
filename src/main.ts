import '@fontsource/barlow-condensed/latin-400.css';
import '@fontsource/barlow-condensed/latin-600.css';
import './ui/style.css';
import { HOME_SYSTEM, loadSystems } from './data/systems';
import { Game } from './game';
import { STARTER_SHIP } from './sim/ship';
import { createUniverse } from './sim/travel';

const title = document.getElementById('title')!;
const status = document.getElementById('title-status')!;
const start = document.getElementById('start') as HTMLButtonElement;

const launch = async (): Promise<void> => {
  const canvas = document.getElementById('space') as HTMLCanvasElement;
  const game = await Game.create(canvas, createUniverse(loadSystems(), HOME_SYSTEM, STARTER_SHIP));
  status.textContent = game.world.def.description;
  start.hidden = false;
  start.focus();
  start.addEventListener('click', () => {
    title.hidden = true;
    game.start();
  });
  if (import.meta.env.DEV) Object.assign(window, { unitingSpace: game });
};

launch().catch((error: unknown) => {
  console.error(error);
  status.textContent = `The game could not start. ${error instanceof Error ? error.message : ''}`;
});
