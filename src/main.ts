import '@fontsource/barlow-condensed/latin-400.css';
import '@fontsource/barlow-condensed/latin-600.css';
import './ui/style.css';
import { approvedSystems } from './data/community';
import { fitTogether } from './data/network';
import { chosenRepos, fromRepos, loadRepos } from './data/repos';
import { HOME_SYSTEM, loadSystems } from './data/systems';
import { Game } from './game';
import { loadDesign } from './design/store';
import { eraseProgress, loadProgress, saveProgress } from './progress';
import { setUpRepos } from './ui/repos';
import { setUpSaves } from './ui/saves';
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
  const chosen = chosenRepos();
  if (chosen.length > 0) status.textContent = 'Fetching systems from GitHub';
  const repos = await loadRepos(chosen);
  const [approved, theirs] = [approvedSystems(), fromRepos(repos)];
  const shipped = fitTogether(loadSystems(), approved.extras, approved.links);
  const all = fitTogether(shipped.systems, theirs.extras, theirs.links);
  if (shipped.problems.length > 0) console.warn(shipped.problems);
  status.textContent = 'Charting the system';
  // The game saves as the page closes, which must not undo loading another one.
  let leaving = false;
  const game = await Game.create(canvas, createUniverse(all.systems, HOME_SYSTEM, progress, all.added), (now) => {
    if (!leaving) saveProgress(now);
  });
  const { universe } = game;
  setUpSaves({
    current: () => universe.progress,
    nameOf: (id) => universe.systems.get(id)?.name ?? null,
    home: universe.systems.get(HOME_SYSTEM)!.name,
    load: (chosen) => {
      leaving = saveProgress(chosen);
      if (leaving) location.reload();
      return leaving;
    },
  });
  setUpRepos(repos, all.added, all.problems);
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
