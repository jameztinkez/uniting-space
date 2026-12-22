import '@fontsource/barlow-condensed/latin-400.css';
import '@fontsource/barlow-condensed/latin-600.css';
import './ui/style.css';
import { HOME_SYSTEM, loadSystems } from './data/systems';
import { Game } from './game';
import { eraseProgress, loadProgress } from './progress';
import { credits } from './ui/station';
import { createUniverse } from './sim/travel';

const title = document.getElementById('title')!;
const status = document.getElementById('title-status')!;
const start = document.getElementById('start') as HTMLButtonElement;

const restart = document.getElementById('restart') as HTMLButtonElement;

const launch = async (): Promise<void> => {
  const progress = loadProgress();
  const canvas = document.getElementById('space') as HTMLCanvasElement;
  const game = await Game.create(canvas, createUniverse(loadSystems(), HOME_SYSTEM, progress));
  const { def, pilot } = game.world;
  status.textContent = progress ? `Welcome back to ${def.name}. You have ${credits(pilot.credits)}.` : def.description;
  start.textContent = progress ? 'Continue' : 'Launch';
  restart.hidden = !progress;
  let sure = false;
  restart.addEventListener('click', () => {
    if (!sure) {
      sure = true;
      restart.textContent = 'Erase your ship, credits and charts? Click again to confirm';
      return;
    }
    eraseProgress();
    location.reload();
  });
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
