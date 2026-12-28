/**
 * What goes into the plain zip distribution (scripts/package-release.mjs): the
 * files and folders of a runnable install, and what inside those folders stays
 * out. scripts/releaseFiles.test.mjs checks that everything the backend and
 * the AI apps' server import is here, and in electron-builder.yml.
 */
export const INCLUDE = [
  'dist',
  'server',
  // The server AI apps (Claude, Codex, Antigravity, Cursor) start: `node mcp/server.js`. The folder whole, so a new tool file cannot be forgotten.
  'mcp',
  // The Motion engine, which its comp tools run.
  'services/comp',
  'services/spotTrack.ts',
  'services/graphemes.ts',
  'services/waveform.ts',
  // Read by the backend for expression tags.
  'prompts/Performance_Tags_Prompt.txt',
  'scripts/generate-icon.mjs',
  'package.json',
  'package-lock.json',
  '.env.example',
  'README.md',
  'LICENSE',
  'CHANGELOG.md',
  'SECURITY.md',
  'docs',
  'Dockerfile',
  'docker-compose.yml',
  '.dockerignore',
];

/** Inside those folders: installed packages and tests are not part of an install. */
const LEFT_OUT = /(^|\/)(node_modules(\/|$)|[^/]+\.test\.(js|cjs|mjs|ts|tsx)$|test_[^/]+\.py$)/;

/** Whether a file (its path from the repository, with either slash) goes into the zip. */
export const inZip = (file) => {
  const name = file.replace(/\\/g, '/');
  return !LEFT_OUT.test(name) && INCLUDE.some((entry) => name === entry || name.startsWith(`${entry}/`));
};
