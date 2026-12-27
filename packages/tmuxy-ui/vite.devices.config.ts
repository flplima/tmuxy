import { defineConfig } from 'vite';

// The device pages (src/devices/), built on their own after the app: the
// e-reader's target is the Kindle Scribe's browser, Silk 80 (Chrome 80), which
// the app's bundle is too new for. esbuild lowers the syntax and fails the
// build on any it cannot. Into the app's dist/, so the server embeds them all.
export default defineConfig({
  build: {
    target: 'chrome80',
    emptyOutDir: false,
    rollupOptions: {
      input: ['ereader.html', 'watch.html'],
    },
  },
});
