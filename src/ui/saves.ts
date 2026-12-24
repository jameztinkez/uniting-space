import { HERE, inApp, keepFile } from '../app';
import type { Progress } from '../sim/pilot';
import { LARGEST_SAVE, SaveFileError, type SavedGame, readSaveFile, saveFileName, writeSaveFile } from '../sim/save-file';
import { h } from './dom';
import { credits } from './station';

export interface SavesEvents {
  /** The game as it is now, or null if there is nothing to save yet. */
  current: () => Progress | null;
  /** The name of a system, or null if it is not in this game. */
  nameOf: (system: string) => string | null;
  /** Where pilots start if their own system is missing. */
  home: string;
  /** Swaps the game for this one. Returns false if the browser would not keep it. */
  load: (progress: Progress) => boolean;
}

const when = (date: Date): string => date.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' });

/** The panel for keeping a game as a file and bringing one back, on the title page and the pause screen. */
export const setUpSaves = (events: SavesEvents): void => {
  const box = document.getElementById('saves') as HTMLDialogElement;
  const says = h('p', { className: 'says', role: 'status' });
  const body = h('div', {});

  const saveFile = async (): Promise<void> => {
    const progress = events.current();
    if (!progress) return;
    const now = new Date();
    const name = saveFileName(progress, now);
    says.textContent = '';
    const how = await keepFile(name, writeSaveFile(progress, now));
    says.textContent = { saved: 'Saved', cancelled: '', failed: 'It could not be saved there. Try somewhere else.', 'handed over': `Your browser is saving it as ${name}` }[how];
  };

  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  file.addEventListener('change', async () => {
    const [chosen] = file.files ?? [];
    if (!chosen) return;
    says.textContent = '';
    try {
      if (chosen.size > LARGEST_SAVE) throw new SaveFileError('That file is too large to be a saved game.');
      const game = readSaveFile(await chosen.text());
      confirm(game);
    } catch (e) {
      says.textContent = e instanceof SaveFileError ? e.message : 'That file could not be read.';
    }
    // So that choosing the same file again counts as a change.
    file.value = '';
  });

  const saveButton = (textContent: string): HTMLButtonElement => h('button', { type: 'button', textContent, onclick: () => void saveFile() });

  const menu = (): void => {
    const progress = events.current();
    body.replaceChildren(
      h('p', { textContent: `Your game is kept in ${HERE} as you play. Save it to a file to have a copy of your own, or to carry on with it ${inApp ? 'on the website, or on another phone' : 'on another computer'}.` }),
      h('div', { className: 'choices' },
        ...(progress ? [saveButton('Save to a file')] : []),
        h('button', { type: 'button', textContent: 'Load from a file', onclick: () => file.click() }),
        h('button', { type: 'button', className: 'done', textContent: 'Done', onclick: () => box.close() })));
  };

  /** Loading throws the present game away, so it asks first. */
  const confirm = ({ progress, saved }: SavedGame): void => {
    const there = events.nameOf(progress.system);
    const mine = events.current();
    const go = h('button', { type: 'button', className: 'done', textContent: 'Load this game', onclick: () => {
      if (!events.load(progress)) says.textContent = `${inApp ? 'Your phone' : 'This browser'} would not keep it, so nothing has changed.`;
    } });
    body.replaceChildren(
      h('p', { className: 'found' }, h('strong', { textContent: there ?? 'A system that is not in this game' }), h('span', { textContent: `${credits(progress.pilot.credits)}, saved on ${when(saved)}` })),
      ...(there ? [] : [h('p', { textContent: `You will start in ${events.home} instead. If the system came from another player, add it on the title page first.` })]),
      ...(mine ? [h('p', { textContent: `It takes the place of the game you have now, which has ${credits(mine.pilot.credits)}. Save that one first if you want to keep it.` })] : []),
      h('div', { className: 'choices' },
        go,
        ...(mine ? [saveButton('Save the one I have now')] : []),
        h('button', { type: 'button', textContent: 'Go back', onclick: () => { says.textContent = ''; menu(); } })));
    go.focus();
  };

  box.replaceChildren(h('h2', { textContent: 'Save and load' }), body, says, file);
  // The keys that fly the ship do nothing here.
  box.addEventListener('keydown', (e) => e.stopPropagation());
  for (const button of document.querySelectorAll<HTMLButtonElement>('.saves')) {
    button.hidden = false;
    button.addEventListener('click', () => {
      says.textContent = '';
      menu();
      box.showModal();
    });
  }
};
