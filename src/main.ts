import '@fontsource/barlow-condensed/latin-400.css';
import '@fontsource/barlow-condensed/latin-600.css';
import './ui/style.css';
import { HOME_SYSTEM, loadSystems } from './data/systems';
import { Game } from './game';
import { loadDesign } from './design/store';
import { eraseProgress, loadProgress, saveProgress } from './progress';
import { credits } from './ui/station';
import { parseSystem } from './sim/system';
import { type Universe, createUniverse } from './sim/travel';

const title = document.getElementById('title')!;
const status = document.getElementById('title-status')!;
const start = document.getElementById('start') as HTMLButtonElement;

const restart = document.getElementById('restart') as HTMLButtonElement;

const canvas = document.getElementById('space') as HTMLCanvasElement;
const ready = (game: Game): void => {
  start.hidden = false;
  start.focus();
  start.addEventListener('click', () => {
    title.hidden = true;
    game.start();
  });
  if (import.meta.env.DEV) Object.assign(window, { unitingSpace: game });
};

/** Money for a pilot who is only here to try things. */
const TEST_MONEY = 60_000;

/** Flies round a design from the designer. Nothing that happens is kept. */
const testFlight = async (key: string): Promise<void> => {
  const design = loadDesign(key);
  if (!design) throw new Error('This design is not in this browser any more.');
  const universe: Universe = createUniverse([parseSystem(design.draft)], design.draft.id);
  universe.current.pilot.credits = TEST_MONEY;
  const game = await Game.create(canvas, universe, () => {});
  status.textContent = `A test flight through ${design.draft.name}. Nothing you do here is kept, and your own ship is safe.`;
  start.textContent = 'Fly';
  const back = document.getElementById('design') as HTMLAnchorElement;
  back.href = `./designer.html?design=${key}`;
  back.textContent = 'Back to the designer';
  ready(game);
};

const launch = async (): Promise<void> => {
  const progress = loadProgress();
  const game = await Game.create(canvas, createUniverse(loadSystems(), HOME_SYSTEM, progress), saveProgress);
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
  ready(game);
};

const design = new URLSearchParams(location.search).get('design');
(design ? testFlight(design) : launch()).catch((error: unknown) => {
  console.error(error);
  status.textContent = `The game could not start. ${error instanceof Error ? error.message : ''}`;
});
