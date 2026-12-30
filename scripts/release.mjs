/**
 * npm run release: bumps the version, tags it and pushes, which publishes it.
 *
 * Versions go in one sequence: 1.7.0, 1.7.1 … 1.7.99, then 1.8.0; after
 * 1.9.99 comes 2.0.0. `npm version patch` alone would go on to 1.7.100.
 *
 *   node scripts/release.mjs          bump, tag and push
 *   node scripts/release.mjs --next   only say which version comes next
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The version after `version`. */
export const nextVersion = (version) => {
  const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version));
  if (!parts) throw new Error(`Not a version to go on from: ${version}`);
  const [major, minor, patch] = parts.slice(1).map(Number);
  if (patch < 99) return `${major}.${minor}.${patch + 1}`;
  return minor < 9 ? `${major}.${minor + 1}.0` : `${major + 1}.0.0`;
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { version } = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'));
  const next = nextVersion(version);
  if (process.argv.includes('--next')) console.log(next);
  else {
    execSync(`npm version ${next} -m "Release %s"`, { stdio: 'inherit' });
    execSync('git push --follow-tags', { stdio: 'inherit' });
  }
}
