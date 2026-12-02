import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained index.html (plus the static PWA files in public/) lands in docs/,
// so the game can be served from GitHub Pages or any static host.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: { outDir: 'docs', emptyOutDir: true, target: 'es2020' },
});
