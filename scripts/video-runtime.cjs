/*
 * The desktop video tools (Python, OpenCV, MediaPipe, the face model, ffprobe) ship as
 * one archive per platform on a GitHub pre-release, not inside the installers. The app
 * downloads its archive the first time lip sync or a video tool needs it
 * (server/lib/videoTools.js).
 *
 * The release tag comes from scripts/build-video.py's content, so an app update reuses
 * the archive a user already has until that script changes.
 *
 *   node scripts/video-runtime.cjs key
 *   node scripts/video-runtime.cjs publish <win32|darwin|linux> <x64|arm64>   (CI, needs gh)
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const REPO = process.env.DHVANI_VIDEO_REPO || 'mahadeva112/dhvani';

function key() {
  // Line endings differ between checkouts (core.autocrlf); the key must not.
  const script = fs.readFileSync(path.join(root, 'scripts/build-video.py'), 'utf8').replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update(script).digest('hex').slice(0, 16);
}
const tag = () => `video-runtime-${key()}`;
const asset = (platform, arch) => `dhvani-video-${platform}-${arch}.tar.gz`;
const url = (platform, arch) => `https://github.com/${REPO}/releases/download/${tag()}/${asset(platform, arch)}`;

/** A local copy of the published archive for this platform, downloaded once per key. */
async function fetchArchive(platform, arch) {
  if (process.env.DHVANI_VIDEO_ARCHIVE) return process.env.DHVANI_VIDEO_ARCHIVE;
  const file = path.join(root, '.video-runtime', 'downloads', key(), asset(platform, arch));
  if (fs.existsSync(file)) return file;
  const res = await fetch(url(platform, arch));
  if (res.status === 404) {
    throw new Error(`No video tools archive at ${url(platform, arch)}. scripts/build-video.py changed: ` +
      'push a release tag so CI publishes it, or build one with ' +
      `"python scripts/build-video.py ${platform} ${arch} out.tar.gz" and set DHVANI_VIDEO_ARCHIVE to it.`);
  }
  if (!res.ok) throw new Error(`Video tools download failed: ${res.status} ${res.statusText}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const partial = file + '.part';
  await require('node:stream/promises').pipeline(require('node:stream').Readable.fromWeb(res.body), fs.createWriteStream(partial));
  fs.renameSync(partial, file);
  return file;
}

function sha256(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buffer = Buffer.alloc(1 << 20);
  try {
    for (let n; (n = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0;) hash.update(buffer.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

function publish(platform, arch) {
  const gh = (...args) => execFileSync('gh', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const name = asset(platform, arch);
  let assets = [];
  try {
    assets = JSON.parse(gh('release', 'view', tag(), '--repo', REPO, '--json', 'assets')).assets.map(a => a.name);
  } catch {
    // No release yet. Another matrix job may be creating it at this moment.
    try {
      gh('release', 'create', tag(), '--repo', REPO, '--prerelease', '--target', process.env.GITHUB_SHA || 'main',
        '--title', `Video tools ${key()}`,
        '--notes', 'Downloaded by the DHVANI desktop app the first time it needs lip sync or the video tools. Not an app release.');
    } catch { gh('release', 'view', tag(), '--repo', REPO, '--json', 'id'); }
  }
  if (assets.includes(name)) return console.log(`${name} is already on ${tag()}`);
  const file = path.join(root, '.video-runtime', 'out', name);
  execFileSync(process.env.DHVANI_BUILD_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    ['scripts/build-video.py', platform, arch, file], { cwd: root, stdio: 'inherit', windowsHide: true });
  gh('release', 'upload', tag(), file, '--repo', REPO, '--clobber');
  console.log(`Uploaded ${name} (${fs.statSync(file).size} bytes, sha256 ${sha256(file)}) to ${tag()}`);
}

module.exports = { key, tag, asset, url, fetchArchive, sha256 };

if (require.main === module) {
  const [command, platform, arch] = process.argv.slice(2);
  if (command === 'key') console.log(key());
  else if (command === 'publish' && platform && arch) publish(platform, arch);
  else {
    console.error('usage: video-runtime.cjs key | publish <platform> <arch>');
    process.exit(1);
  }
}
