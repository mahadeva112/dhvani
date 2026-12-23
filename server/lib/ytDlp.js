import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { CONFIG_DIR } from '../env.js';
import { ApiError } from '../errors.js';
import { logger } from '../logger.js';

/*
 * yt-dlp, the program that fetches YouTube videos. The app gets its own copy
 * the first time it is needed (from its makers' releases, checked against
 * their checksums) and keeps it in the settings folder, so nobody installs
 * anything by hand. One already on the computer is used as it is. YouTube
 * changes often enough to break an old copy, so a failed read refreshes the
 * app's own and tries once more (see linkImport.js).
 */

const RELEASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';
const toolDir = () => path.join(CONFIG_DIR, 'tools');
const ownCopy = () => path.join(toolDir(), process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');

/** The release file for this computer. */
export const assetFor = (platform = process.platform, arch = process.arch) => {
  if (platform === 'win32') return arch === 'arm64' ? 'yt-dlp_arm64.exe' : 'yt-dlp.exe';
  if (platform === 'darwin') return 'yt-dlp_macos';
  return arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
};

/** The checksum of `asset` in a SHA2-256SUMS file, or null. */
export const checksumIn = (sums, asset) => {
  for (const line of String(sums).split(/\r?\n/)) {
    const m = /^([0-9a-f]{64})\s+\*?(\S+)$/i.exec(line.trim());
    if (m && m[2] === asset) return m[1].toLowerCase();
  }
  return null;
};

/** What every yt-dlp run is given: YouTube needs a JavaScript engine, and this app's own Node is one. */
export const ytDlpBase = () => ['--ignore-config', '--no-warnings', '--js-runtimes', `node:${process.execPath}`];

const probe = (bin) =>
  new Promise((resolve) => {
    // The app's own file is a one-file program: unpacking it the first time can take a while.
    const child = spawn(bin, ['--version'], { stdio: 'ignore', windowsHide: true, timeout: 60000 });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
  });

let found = null;

/** yt-dlp on this computer (the app's own copy, else wherever winget, scoop, Homebrew or pip put it), or null. */
export const findYtDlp = async () => {
  if (found && (found === 'yt-dlp' || fs.existsSync(found))) return found;
  const home = os.homedir();
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const places = [
    process.env.YT_DLP_PATH,
    ownCopy(),
    path.join(local, 'Microsoft', 'WinGet', 'Links', 'yt-dlp.exe'),
    path.join(home, 'scoop', 'shims', 'yt-dlp.exe'),
    '/opt/homebrew/bin/yt-dlp',
    '/usr/local/bin/yt-dlp',
  ].filter(Boolean);
  found = null;
  for (const bin of places) if (fs.existsSync(bin) && (await probe(bin))) return (found = bin);
  return (found = (await probe('yt-dlp')) ? 'yt-dlp' : null);
};

const download = async (name, timeout) => {
  const res = await fetch(`${RELEASE}/${name}`, { signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${name}`);
  return Buffer.from(await res.arrayBuffer());
};

let installing = null;
/** Puts the newest yt-dlp in the app's own folder. Two callers share one download. */
export const installYtDlp = () => {
  installing ??= (async () => {
    const asset = assetFor();
    const [sums, bytes] = await Promise.all([download('SHA2-256SUMS', 60000), download(asset, 300000)]);
    const wanted = checksumIn(sums.toString('utf8'), asset);
    if (!wanted || createHash('sha256').update(bytes).digest('hex') !== wanted) throw new Error(`${asset} does not match its checksum`);
    await fs.promises.mkdir(toolDir(), { recursive: true });
    const target = ownCopy();
    const part = `${target}.${process.pid}.new`;
    await fs.promises.writeFile(part, bytes, { mode: 0o755 });
    try {
      await fs.promises.rename(part, target);
    } catch (err) {
      // Windows keeps a running program's file: the copy there still works, so it stays.
      await fs.promises.rm(part, { force: true });
      if (!fs.existsSync(target)) throw err;
    }
    found = (await probe(target)) ? target : null;
    if (!found) throw new Error('the new copy does not start');
    logger.info(`yt-dlp is ready in ${toolDir()}`);
    return found;
  })().finally(() => (installing = null));
  return installing;
};

/** yt-dlp, fetched first when this computer has none. */
export const ensureYtDlp = async () => {
  const bin = await findYtDlp();
  if (bin) return bin;
  try {
    return await installYtDlp();
  } catch (err) {
    logger.warn(`yt-dlp could not be fetched: ${err?.message || err}`);
    throw new ApiError('The part that reads YouTube could not be downloaded. Check the internet connection, then try again.', {
      status: 502,
      code: 'yt_dlp_missing',
    });
  }
};

const REFRESH_MS = 12 * 60 * 60 * 1000;
/** Gets a newer copy when the one in use is not from today; true when there is now another to try. */
export const refreshYtDlp = async () => {
  try {
    const own = await fs.promises.stat(ownCopy()).catch(() => null);
    if (own && Date.now() - own.mtimeMs < REFRESH_MS) return false;
    await installYtDlp();
    return true;
  } catch (err) {
    logger.warn(`yt-dlp could not be refreshed: ${err?.message || err}`);
    return false;
  }
};
