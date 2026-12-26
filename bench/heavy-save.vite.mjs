import path from 'path';
import { defineConfig } from 'vite';

/** Builds bench/heavy-save.html alone, for bench/heavy-save.cjs. */
export default defineConfig({
  root: path.resolve(import.meta.dirname, '..'),
  base: './',
  build: { target: 'es2022', emptyOutDir: true, rollupOptions: { input: path.resolve(import.meta.dirname, 'heavy-save.html') } },
});
