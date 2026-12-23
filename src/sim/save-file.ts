import { type Progress, parseProgress } from './pilot';

/** What the game writes at the top of a saved game, so it can tell one from any other file. */
const GAME = 'Uniting Space';
/** The format of the file itself. What is inside it has a version of its own. */
const FORMAT = 1;
/** Saved games are a few hundred kilobytes at the very most. */
export const LARGEST_SAVE = 5_000_000;

/** Something is wrong with a file somebody chose. The message is for them to read. */
export class SaveFileError extends Error {}

export interface SavedGame {
  progress: Progress;
  saved: Date;
}

const encode = (text: string): string => {
  let bytes = '';
  for (const byte of new TextEncoder().encode(text)) bytes += String.fromCharCode(byte);
  return btoa(bytes);
};

const decode = (text: string): string => new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));

/**
 * A saved game to keep as a file. The progress is encoded so that nobody changes it by accident.
 * It is no protection against cheating, and is not meant to be.
 */
export const writeSaveFile = (progress: Progress, now: Date): string =>
  `${JSON.stringify({ game: GAME, format: FORMAT, saved: now.toISOString(), progress: encode(JSON.stringify(progress)) }, null, 2)}\n`;

/** Reads a saved game with the same checks as one kept in the browser. Throws a `SaveFileError` if it is no good. */
export const readSaveFile = (text: string): SavedGame => {
  let file: Record<string, unknown> | null = null;
  try {
    file = JSON.parse(text) as Record<string, unknown> | null;
  } catch {
    // Not JSON, so not one of ours.
  }
  if (typeof file !== 'object' || file?.game !== GAME) throw new SaveFileError('That is not a saved game from Uniting Space.');
  if (typeof file.format === 'number' && file.format > FORMAT) throw new SaveFileError('That game was saved by a newer version of Uniting Space than this one.');
  let progress: Progress | null = null;
  try {
    progress = parseProgress(JSON.parse(decode(String(file.progress))));
  } catch {
    // Cut short or changed.
  }
  const saved = new Date(String(file.saved));
  if (!progress || Number.isNaN(saved.getTime())) throw new SaveFileError('That saved game is damaged, or this version of the game cannot read it.');
  return { progress, saved };
};

/** A name that sorts by date and says where the pilot was. */
export const saveFileName = (progress: Progress, now: Date): string => {
  const two = (n: number): string => String(n).padStart(2, '0');
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return `uniting-space-${day}-${two(now.getHours())}${two(now.getMinutes())}-${progress.system.replace(/[^a-z0-9-]/gi, '')}.json`;
};
