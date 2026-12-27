import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { INCLUDE, inZip } from './releaseFiles.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** What a file loads when it runs: { from, when: 'start' | 'later' }; type-only imports are gone by then. */
const importsOf = (file) => {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, false);
  const out = [];
  const visit = (node) => {
    if ((ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) || (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly)) out.push({ from: node.moduleSpecifier.text, when: 'start' });
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteralLike(node.arguments[0])) out.push({ from: node.arguments[0].text, when: 'later' });
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
};

/** Every file of ours reached from `entry`, and the packages needed for them to start. */
const reach = (entry) => {
  const files = new Set([entry]);
  const packages = new Map();
  for (const file of files) {
    for (const { from, when } of importsOf(file)) {
      if (from.startsWith('.')) {
        const next = path.posix.join(path.posix.dirname(file), from);
        assert.ok(fs.existsSync(path.join(ROOT, next)), `${file} imports ${from}, which is not there`);
        if (/\.(js|cjs|mjs|ts)$/.test(next)) files.add(next);
      } else if (when === 'start' && !from.startsWith('node:')) packages.set(from.split('/').slice(0, from.startsWith('@') ? 2 : 1).join('/'), file);
    }
  }
  return { files: [...files], packages };
};
const ENTRIES = ['mcp/server.js', 'server/index.js'];

/** The desktop app's own list (electron-builder.yml `files`): the last pattern that matches a file decides. */
const inInstaller = (() => {
  const lines = read('electron-builder.yml').split(/\r?\n/);
  const start = lines.indexOf('files:') + 1;
  const end = lines.findIndex((line, n) => n > start && /^\S/.test(line) && !line.startsWith('#'));
  const patterns = lines.slice(start, end).flatMap((line) => /^ {2}- (.+)$/.exec(line)?.[1].replace(/^'(.*)'$/, '$1') ?? []);
  assert.ok(patterns.length > 20);
  return (file) => patterns.reduce((yes, p) => (p.startsWith('!') ? yes && !path.matchesGlob(file, p.slice(1)) : yes || path.matchesGlob(file, p)), false);
})();

test('all that the AI apps\' server and the backend import is in the zip and in the installers', () => {
  for (const entry of ENTRIES) {
    const { files } = reach(entry);
    assert.ok(files.length > 10, entry);
    assert.deepEqual(files.filter((f) => !inZip(f)), [], `${entry}: not in the zip (scripts/releaseFiles.mjs)`);
    assert.deepEqual(files.filter((f) => !inInstaller(f)), [], `${entry}: not in the installers (electron-builder.yml)`);
  }
  // Reached only through import(…), one inside another.
  const { files } = reach('mcp/server.js');
  for (const file of ['mcp/compTools.js', 'services/comp/presets.ts', 'services/comp/gpu.ts']) assert.ok(files.includes(file), file);
});

test('the packages they start with are installed with the app, not only for development', () => {
  const { dependencies, optionalDependencies } = JSON.parse(read('package.json'));
  for (const entry of ENTRIES) for (const [name, file] of reach(entry).packages) assert.ok(name in dependencies || name in optionalDependencies, `${file} needs ${name}`);
});

test('files read by name, not imported, are in both too', () => {
  for (const file of ['mcp/video.py', 'prompts/Performance_Tags_Prompt.txt', 'package.json']) assert.ok(inZip(file) && inInstaller(file), file);
});

test('tests and installed packages stay out of the zip, and what it lists is there', () => {
  for (const file of ['mcp/server.test.js', 'mcp/node_modules', 'mcp/node_modules/zod/index.js', 'server/lib/srt.test.js', 'services/comp/gpu.test.ts', 'mcp/test_dialogue_rate.py', 'services/videoEdit.ts', '.env', 'mcp\\video.test.js']) assert.ok(!inZip(file), file);
  for (const file of ['mcp', 'mcp/server.js', 'mcp\\server.js', 'dist/assets/index.js', '.env.example']) assert.ok(inZip(file), file);
  // dist is made by the build.
  for (const entry of INCLUDE.filter((e) => e !== 'dist')) assert.ok(fs.existsSync(path.join(ROOT, entry)), entry);
});
