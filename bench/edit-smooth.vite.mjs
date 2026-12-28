import path from 'path';
import { mergeConfig } from 'vite';
import app from '../vite.config.ts';

/** The whole app as it is released, with bench/edit-smooth.html beside it, for bench/edit-smooth.cjs. Names are kept, so a profile can be read. */
export default (env) => {
  const root = path.resolve(import.meta.dirname, '..');
  const config = mergeConfig(app(env), {
    root,
    build: { minify: false, emptyOutDir: true, rollupOptions: { input: { index: path.join(root, 'index.html'), seed: path.join(root, 'bench/edit-smooth.html') } } },
  });
  config.plugins = config.plugins.flat().filter((p) => p && !/backend/i.test(p.name ?? ''));
  return config;
};
