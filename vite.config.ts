import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('./demo', import.meta.url)),
  // Relative asset paths so the built demo works from any sub-path (e.g. GitHub Pages).
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
