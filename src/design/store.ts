import type { SystemDef } from '../sim/system';
import { openFile } from './draft';

/** Designs are kept in this browser until the player saves them as files. */
const STORAGE_KEY = 'uniting-space-designs';

export interface Design {
  key: string;
  draft: SystemDef;
  /** When it was last worked on, in milliseconds. */
  changed: number;
}

type Kept = Record<string, { draft: unknown; changed: number }>;

const read = (): Kept => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return typeof kept === 'object' && kept !== null ? (kept as Kept) : {};
  } catch {
    return {};
  }
};

const write = (kept: Kept): boolean => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
    return true;
  } catch {
    // Full, or refused by private browsing.
    return false;
  }
};

/** Every design that can still be read, the latest first. Others stay where they are. */
export const loadDesigns = (): Design[] => Object.entries(read()).flatMap(([key, { draft, changed }]) => {
  try {
    return [{ key, draft: openFile(JSON.stringify(draft)), changed }];
  } catch {
    return [];
  }
}).sort((a, b) => b.changed - a.changed);

export const loadDesign = (key: string): Design | null => loadDesigns().find((d) => d.key === key) ?? null;

/** Says whether it worked, so that the player can be told if it did not. */
export const keepDesign = (key: string, draft: SystemDef): boolean => write({ ...read(), [key]: { draft, changed: Date.now() } });

export const forgetDesign = (key: string): void => {
  const { [key]: _, ...rest } = read();
  write(rest);
};

export const newKey = (): string => Math.random().toString(36).slice(2, 10);
