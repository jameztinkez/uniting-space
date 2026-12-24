import { h } from './ui/dom';

/** What the Android app lets the game ask of it. See `android/`. */
interface AndroidApp {
  postMessage(text: string): void;
  onmessage: ((e: { data: string }) => void) | null;
}

const app = (globalThis as { androidApp?: AndroidApp }).androidApp ?? null;

/** True inside the Android app, which has the whole screen already and no browser round it. */
export const inApp = app !== null;
/** Where the game is kept, for sentences. */
export const HERE = inApp ? 'this app' : 'this browser';

/** Leaves the screen on, or lets it go dark again. */
export const askAwake = (on: boolean): void => app?.postMessage(JSON.stringify({ ask: 'awake', on }));

/** How keeping a file went. A browser says nothing, and may only just have started. */
export type Kept = 'saved' | 'cancelled' | 'failed' | 'handed over';

/** Gives the player a file to keep. The app asks them where to put it, and a browser puts it with their downloads. */
export const keepFile = (name: string, text: string): Promise<Kept> => {
  if (app) {
    return new Promise((done) => {
      app.onmessage = ({ data }) => done(data as Kept);
      app.postMessage(JSON.stringify({ ask: 'save', name, text }));
    });
  }
  const link = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return Promise.resolve('handed over');
};

/** Says what the back button of a phone does. It returns false if there is nothing left to close, and the app then goes away. */
export const onBack = (back: () => boolean): void => void Object.assign(window, { goBack: back });
