import { defineConfig } from 'vite';

export default defineConfig({
  // Every link is relative, so the game runs from any folder of any site.
  base: './',
  // The licences of everything the game is built with go out with it.
  build: { license: { fileName: 'third-party-licences.md' }, rollupOptions: { input: { game: 'index.html', designer: 'designer.html' } } },
});
