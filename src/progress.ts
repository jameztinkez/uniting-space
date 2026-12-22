import { type Progress, parseProgress } from './sim/pilot';
import { readSaved, save } from './storage';

const STORAGE_KEY = 'uniting-space-progress';

export const loadProgress = (): Progress | null => {
  const saved = readSaved(STORAGE_KEY);
  const progress = parseProgress(saved);
  // Never write over something this version cannot read; a later one may.
  if (!progress && Object.keys(saved).length > 0) save(`${STORAGE_KEY}-unreadable`, saved);
  return progress;
};

export const saveProgress = (progress: Progress): void => save(STORAGE_KEY, progress);

export const eraseProgress = (): void => save(STORAGE_KEY, {});
