import { defineConfig } from 'vite';

export default defineConfig({
  // Every link is relative, so the game runs from any folder of any site.
  base: './',
  build: { rollupOptions: { input: { game: 'index.html', designer: 'designer.html' } } },
});
