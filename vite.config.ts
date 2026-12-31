import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: 'web',
  // Relative URLs, so the app also works under a sub-path of a reverse proxy.
  base: './',
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: { outDir: '../dist/web', emptyOutDir: true, assetsInlineLimit: 0 },
  server: { proxy: { '/ws': { target: 'http://localhost:3000', ws: true } } },
  test: { root: '.', include: ['test/**/*.test.ts'] },
});
