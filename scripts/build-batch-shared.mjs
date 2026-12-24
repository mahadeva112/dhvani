/**
 * Bundles services/batchShared.ts into server/lib/batchShared.js, plain
 * JavaScript the server can run. With --check it writes nothing and answers
 * 1 when the bundle there is behind its sources.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'server', 'lib', 'batchShared.js');

export const bundle = async () => {
  const { outputFiles } = await build({
    entryPoints: [path.join(root, 'services', 'batchShared.ts')],
    absWorkingDir: root,
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    target: 'node20',
    treeShaking: true,
    charset: 'utf8',
    legalComments: 'none',
    define: { 'import.meta.env': '{}' },
    // The server's own helpers stay its own files.
    plugins: [{ name: 'server-files', setup: (b) => b.onResolve({ filter: /server\/lib\/[^/]+\.js$/ }, ({ path: p }) => ({ path: `./${path.posix.basename(p)}`, external: true, sideEffects: false })) }],
    banner: { js: '// Made by scripts/build-batch-shared.mjs from services/batchShared.ts. Change that, not this.' },
  });
  return outputFiles[0].text;
};

const lines = (text) => text.replace(/\r\n/g, '\n');
export const upToDate = async () => fs.existsSync(target) && lines(fs.readFileSync(target, 'utf8')) === lines(await bundle());

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) process.exit((await upToDate()) ? 0 : 1);
  fs.writeFileSync(target, await bundle());
  console.log(`${path.relative(root, target)} written`);
}
