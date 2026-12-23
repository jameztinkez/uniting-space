/** Reads settings saved by an earlier visit. Anything missing or unreadable comes back as an empty object. */
export const readSaved = <T extends object>(key: string): { [K in keyof T]?: unknown } => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return typeof saved === 'object' && saved !== null ? saved : {};
  } catch {
    return {};
  }
};

/** Returns whether the browser kept it. */
export const save = (key: string, settings: object): boolean => {
  try {
    localStorage.setItem(key, JSON.stringify(settings));
    return true;
  } catch {
    // Private browsing can refuse storage. The setting still applies until the page closes.
    return false;
  }
};

/** Keeps a saved number only if it is a number within the allowed range. */
export const savedNumber = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && value >= min && value <= max ? value : fallback;
