const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const { fork, execFile, spawn } = require('node:child_process');
const { app, BrowserWindow, shell, dialog, Menu, ipcMain, session, net: electronNet, contentTracing } = require('electron');
const { summarizeFreezeTrace, describeFreezeMemory, FREEZE_TRACE_CATEGORIES } = require('./freezeTrace.cjs');
const { DECODERS_SCRIPT, describeDecoders, describeGraphicsCards, videoNotes } = require('./videoReport.cjs');
const sbs = require('./sideBySide.cjs');
const { createNewest } = require('./newestUpdate.cjs');
const { createClosing } = require('./closing.cjs');
const aiApps = require('./aiApps.cjs');
const { downloadResumable } = require('./updateDownload.cjs');

/**
 * Dhvani desktop shell.
 *
 * Electron's only jobs here are to start the backend as a child process, point
 * a window at it, and shut it down cleanly. The app itself is the same Express
 * server and the same built frontend the other distributions use, so there is
 * no desktop-only code path to keep in sync.
 */

/**
 * The window always loads APP_URL, whatever port the engine really gets. The
 * page's saved data (localStorage) belongs to that exact origin, port and all,
 * so moving the page to another port would make it look lost. When APP_PORT
 * is taken (or reserved by Windows for Hyper-V/WSL/Docker), the engine starts
 * on a free port instead and requests to APP_URL are passed on to it.
 */
const APP_PORT = Number(process.env.PORT) || 8788; // Offset from the dev default.
const APP_URL = `http://127.0.0.1:${APP_PORT}`;
let enginePort = APP_PORT;
// DHVANI_RELEASES_API points a test copy at a local file in the same shape.
const RELEASES_API = process.env.DHVANI_RELEASES_API || 'https://api.github.com/repos/mahadeva112/dhvani/releases/latest';

/**
 * Where Windows updates are unpacked side by side (desktop/sideBySide.cjs).
 * DHVANI_VERSIONS_DIR moves it for testing, so a test copy never touches the
 * real install's.
 */
const VERSIONS_ROOT =
  process.env.DHVANI_VERSIONS_DIR || (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'DHVANI', 'versions') : null);
/** This copy was unpacked by an update, not put here by the installer. */
const runningFromVersions = () => process.platform === 'win32' && sbs.isInside(process.execPath, VERSIONS_ROOT);

/**
 * The app root, holding `server/`, `dist/` and `node_modules/`.
 *
 * Packaged, this file sits at `resources/app/desktop/main.cjs`; in development
 * it sits at `<repo>/desktop/main.cjs`. One level up is correct in both cases.
 */
const APP_ROOT = path.join(__dirname, '..');

let backend = null;
let mainWindow = null;
let backendReady = false; // Set once the engine answers; until then the window shows loading.html.
/** On the way out for good, or into an update: an engine that stops now is not started again. */
let isQuitting = false;

/**
 * Portable mode: keep keys, settings and logs next to the executable.
 *
 * Two shapes count as portable. The single-file `portable` target sets
 * PORTABLE_EXECUTABLE_DIR to the folder the .exe was launched from; the
 * unpacked zip has no such hint, so it opts in with a `dhvani-data` folder
 * sitting beside DHVANI.exe. Either way the data folder travels with the app
 * instead of living in AppData, which is the whole point of a portable build.
 *
 * Must run before the first `app.getPath('userData')` call below.
 */
const resolvePortableDataDir = () => {
  const beside = process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(app.getPath('exe'));
  if (!beside) return null;

  // An update unpacked beside the install is the installed app, keys in AppData.
  if (runningFromVersions()) return null;

  // The NSIS build ships the same `dhvani-data` folder, but an installed copy
  // must keep using AppData so an uninstall/reinstall cannot lose the keys.
  // Only the installer leaves an uninstaller beside the executable.
  if (fs.existsSync(path.join(beside, `Uninstall ${app.getName()}.exe`))) return null;

  const dataDir = path.join(beside, 'dhvani-data');
  const optedIn = Boolean(process.env.PORTABLE_EXECUTABLE_DIR) || fs.existsSync(dataDir);
  if (!optedIn) return null;

  // An app dropped in Program Files (or on read-only media) cannot write next
  // to itself. Falling back to AppData beats failing to start.
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.accessSync(dataDir, fs.constants.W_OK);
    return dataDir;
  } catch {
    return null;
  }
};

if (app.isPackaged) {
  const portableDataDir = resolvePortableDataDir();
  if (portableDataDir) app.setPath('userData', portableDataDir);
}
// A test copy keeps its own keys, projects and single-instance lock.
if (process.env.DHVANI_TEST_USER_DATA) app.setPath('userData', process.env.DHVANI_TEST_USER_DATA);

// Every copy (the installed one and each one an update unpacked) shows as the
// same app on the taskbar, so a pinned Dhvani stays one button.
if (process.platform === 'win32') app.setAppUserModelId('studio.dhvani.app');

const logFile = path.join(app.getPath('userData'), 'backend.log');

const appendLog = (line) => {
  try {
    fs.appendFileSync(logFile, line);
  } catch {
    // Logging must never take the app down.
  }
};

/** The Windows install that came from the installer (it has the uninstaller beside it). */
const isInstalledCopy = () =>
  fs.existsSync(path.join(path.dirname(app.getPath('exe')), `Uninstall ${app.getName()}.exe`));

/**
 * Windows updates go side by side: unpacked into their own folder while the
 * app runs, then opened by a restart (desktop/sideBySide.cjs). The installed
 * copy and every copy an update unpacked take part; the portable builds don't.
 */
const sideBySide = (() => {
  if (process.platform !== 'win32' || !VERSIONS_ROOT) return false;
  if (process.env.DHVANI_RELEASES_API) return true; // A local test of the whole flow.
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) return false;
  return runningFromVersions() || isInstalledCopy();
})();
const selfCopy = { version: app.getVersion(), exe: process.execPath };

/**
 * First thing on every launch: when an update has been unpacked, the installed
 * copy opens it and steps aside, before taking the single-instance lock. Every
 * shortcut keeps pointing at the installed copy.
 */
const handOffToCurrent = () => {
  if (!sideBySide || process.argv.includes('--dhvani-stay')) return false;
  try {
    const state = sbs.readState(VERSIONS_ROOT);
    const plan = sbs.planLaunch(state, selfCopy);
    if (!plan.handoff) {
      if (state.current && !sbs.samePath(state.current.exe, selfCopy.exe)) appendLog(`[update] staying on ${selfCopy.version}: ${plan.reason}\n`);
      return false;
    }
    sbs.noteHandoff(VERSIONS_ROOT, state);
    const child = spawn(plan.handoff.exe, process.argv.slice(1), {
      cwd: path.dirname(plan.handoff.exe),
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    return true;
  } catch (err) {
    appendLog(`[update] could not open the updated copy: ${err?.stack || err}\n`);
    return false;
  }
};
const handedOff = handOffToCurrent();
if (handedOff) app.exit(0);

/**
 * App updates from GitHub Releases, driven from the page.
 *
 * The Windows install updates side by side (see prepareSideBySide): a newer
 * release is downloaded and unpacked beside the running copy on its own, and
 * the user picks when to restart into it, which takes seconds. However long
 * that restart waits, it opens the newest version (desktop/newestUpdate.cjs).
 * Everywhere else the user chooses when to download and when to restart into it.
 *
 * Only the Windows installer and the Linux AppImage can replace themselves.
 * The zip and the single-file portable cannot be swapped in place (the updater
 * would install a second, separate copy), and unsigned macOS builds are
 * refused by Squirrel. Those builds still learn about a new version from the
 * releases API, and download the matching file into Downloads from inside the
 * app. Nothing the user sees names or links to where releases are hosted.
 */
const canSelfUpdate = () => {
  if (sideBySide) return false; // Windows updates itself without the installer; see prepareSideBySide.
  if (process.env.DHVANI_UPDATE_FEED_URL) return true; // Local update testing; see setupAutoUpdates.
  if (!app.isPackaged) return false;
  if (process.platform === 'linux') return Boolean(process.env.APPIMAGE);
  if (process.platform !== 'win32') return false;
  return fs.existsSync(path.join(path.dirname(app.getPath('exe')), `Uninstall ${app.getName()}.exe`));
};

/**
 * Windows looks often, as it gets each version ready by itself. Not more often:
 * the release host answers 60 of these an hour for one internet connection,
 * which a whole office can share.
 */
const UPDATE_CHECK_INTERVAL_MS = sideBySide ? 30 * 60 * 1000 : 4 * 60 * 60 * 1000;
/** A look for a newer version gives up after this long. */
const UPDATE_CHECK_TIMEOUT_MS = 20_000;
const INSTALL_NOTICE_MS = 1500;
/** The longest the window waits for the page to finish saving projects before it closes anyway. */
const SAVE_WAIT_MS = 60_000;

/** What the page is still making that closing would stop (the render queue), as a sentence; '' for nothing. */
const pageBusyWork = async () => {
  const contents = mainWindow?.webContents;
  if (!contents || contents.isDestroyed()) return '';
  try {
    const said = await Promise.race([
      contents.executeJavaScript('window.__dhvaniBusyWork ? window.__dhvaniBusyWork() : ""', true),
      new Promise((resolve) => setTimeout(() => resolve(''), 2000)),
    ]);
    return typeof said === 'string' ? said : '';
  } catch {
    return '';
  }
};

/**
 * Waits until the page has finished writing projects to this computer
 * (services/pendingSaves.ts), so closing or installing an update never cuts a
 * save short. A page without the hook (the loading screen) has nothing to save.
 */
const waitForPageSaves = async () => {
  const contents = mainWindow?.webContents;
  if (!contents || contents.isDestroyed()) return;
  const started = Date.now();
  let timer;
  try {
    const finished = await Promise.race([
      contents.executeJavaScript('window.__dhvaniWhenSaved ? window.__dhvaniWhenSaved() : true', true).then(() => true),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(false), SAVE_WAIT_MS);
      }),
    ]);
    const waited = Date.now() - started;
    if (!finished) appendLog(`[close] projects were still saving after ${SAVE_WAIT_MS / 1000} s; closing anyway
`);
    else if (waited > 300) appendLog(`[close] waited ${waited} ms for projects to finish saving
`);
  } catch (err) {
    appendLog(`[close] could not ask the page about its saves: ${err?.message || err}
`);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Closing, quitting and restarting into an update (desktop/closing.cjs): the
 * engine is stopped only once every window has gone, never while the user is
 * still being asked or a project is still being saved.
 */
const closing = createClosing({
  app,
  busyWork: pageBusyWork,
  askToLeave: async (win, busy) => {
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      buttons: ['Keep making them', 'Close anyway'],
      defaultId: 0,
      cancelId: 0,
      title: 'Dhvani',
      message: busy,
      detail: 'Closing stops the one being made; the rest wait in the queue for next time.',
    });
    return response === 1;
  },
  whenSaved: waitForPageSaves,
  stop: () => {
    isQuitting = true;
    unzipChild?.kill();
    // Windows stops it at once; elsewhere it finishes what it is answering, within 5 s (server/index.js).
    backend?.kill('SIGTERM');
  },
});

let autoUpdater = null;

/** What the page renders. Every change is pushed to it whole. */
let updateState = {
  status: 'idle', // idle | checking | available | not-available | downloading | unpacking | downloaded | installing | error
  canInstall: false,
  // Windows: the update is unpacked beside this copy while it runs, and a restart opens it.
  sideBySide,
  // The installer (or the restart into an unpacked update) relaunches the app with --updated.
  justUpdated: process.argv.includes('--updated'),
  // This launch is "Go back" reopening the version before an update.
  wentBack: process.argv.includes('--went-back'),
  // The version "Go back" returns to, while it is kept (Windows side-by-side only).
  goBackVersion: null,
  currentVersion: app.getVersion(),
  version: null,
  releaseNotes: '',
  releaseDate: null,
  percent: 0,
  transferred: 0,
  total: 0,
  error: null,
  // The offer is the Apple Silicon build for an Intel build running on Rosetta.
  nativeBuild: false,
  // Windows, while `version` waits for a restart: a still newer one being got ready
  // to take its place ({ version, stage: 'downloading' | 'unpacking', percent }).
  newer: null,
  // Restart was clicked, and waits to hear about (or for) that newer one.
  restartAsked: false,
};

const setUpdateState = (patch) => {
  updateState = { ...updateState, ...patch };
  mainWindow?.webContents.send('updates:state', updateState);
  if (updateState.status === 'downloading') mainWindow?.setProgressBar(updateState.percent / 100);
  else if (updateState.status === 'installing' || updateState.status === 'unpacking') mainWindow?.setProgressBar(2, { mode: 'indeterminate' });
  // Nobody waits for a version that is got ready quietly, until a restart does.
  else if (updateState.restartAsked && updateState.newer?.stage === 'downloading') mainWindow?.setProgressBar(updateState.newer.percent / 100);
  else if (updateState.restartAsked) mainWindow?.setProgressBar(2, { mode: 'indeterminate' });
  else mainWindow?.setProgressBar(-1);
};

/**
 * Release notes arrive as HTML or Markdown; the page shows plain text, without
 * the links, contributor handles and changelog footer the release host adds.
 */
const plainNotes = (notes) =>
  (Array.isArray(notes) ? notes.map((n) => n.note || '').join('\n') : notes || '')
    .replace(/<a\b[^>]*>(.*?)<\/a>/gi, '$1')
    .replace(/<\/(p|li|h\d)>|<br\s*\/?>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/^.*(full changelog|new contributors|made their first contribution).*$/gim, '')
    .replace(/\s+by @[\w-]+/g, '')
    .replace(/\s+in\s+https?:\/\/\S+/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\bgithub\b/gi, '')
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 4000);

/** Updater errors can quote the release host's URLs; the page gets a short plain message. */
const plainError = (err) => {
  appendLog(`[updater] ${err?.stack || err}\n`);
  const text = String(err?.message || err || '')
    .split('\n')[0]
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\bgithub\b/gi, 'the update server')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return text.slice(0, 160) || 'Unknown error';
};

/**
 * The Intel build running on an Apple Silicon Mac, through Rosetta. Everything
 * runs several times slower there, and process.arch says x64, so without this
 * every update would fetch the Intel build again (a 2026-11-09 M4 report).
 */
const translatedOnMac = () => process.platform === 'darwin' && app.runningUnderARM64Translation === true;

/** The file in a release that replaces this build, for builds that cannot install. */
const pickAsset = (assets) => {
  const files = (assets || []).filter((a) => a?.name && a?.browser_download_url);
  const find = (re) => files.find((a) => re.test(a.name));
  if (process.platform === 'win32') {
    return process.env.PORTABLE_EXECUTABLE_DIR ? find(/-Portable-x64\.exe$/i) : find(/-Portable-x64\.zip$/i);
  }
  if (process.platform === 'darwin') return find(process.arch === 'arm64' || translatedOnMac() ? /-arm64\.dmg$/i : /-x64\.dmg$/i);
  if (process.platform === 'linux') return find(/\.AppImage$/i);
  return null;
};

let releaseAsset = null; // { name, url, size } of the newer release's file, from the API check.
let downloadedFile = null; // Where that file was saved.

/** 1.2.10 is newer than 1.2.9. Pre-release suffixes are ignored. */
const isNewer = (candidate, current) => {
  const parts = (v) => String(v).replace(/^v/, '').split(/[.-]/).slice(0, 3).map((n) => Number(n) || 0);
  const [a, b] = [parts(candidate), parts(current)];
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  const motion = v => /-motion\.(\d+)$/.exec(String(v));
  if(motion(candidate)&&motion(current))return Number(motion(candidate)[1])>Number(motion(current)[1]);
  return /-motion\.\d+$/.test(String(current)) && /^v?\d+\.\d+\.\d+$/.test(String(candidate));
};

/** The newest published release, with the file for this computer (null when it has none). Null when nothing is published yet. */
const latestRelease = async () => {
  const response = await fetch(RELEASES_API, {
    headers: { Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(UPDATE_CHECK_TIMEOUT_MS),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`The update server answered ${response.status}`);
  const release = await response.json();
  const asset = pickAsset(release.assets);
  return {
    version: String(release.tag_name).replace(/^v/, ''),
    notes: plainNotes(release.body),
    date: release.published_at || null,
    asset: asset ? { name: asset.name, url: asset.browser_download_url, size: asset.size || 0, digest: asset.digest || null } : null,
  };
};

/** The user went back from this version, so it is not offered again. */
const wentBackFrom = (version) => {
  if (!sideBySide || !sbs.readState(VERSIONS_ROOT).skipped.includes(version)) return false;
  appendLog(`[update] ${version} is not offered again: Dhvani went back from it\n`);
  return true;
};

/** Builds that cannot install still deserve to hear about a new version. */
const checkReleasesApi = async () => {
  setUpdateState({ status: 'checking', error: null });
  try {
    const release = await latestRelease();
    if (!release) {
      setUpdateState({ status: 'not-available' });
      return;
    }
    // A release is published in parts (the macOS files join it later): until
    // the file for this computer is there, there is nothing to offer.
    if (!release.asset) {
      appendLog(`[update] ${release.version} has no file for this computer yet; looking again later\n`);
      setUpdateState({ status: 'not-available' });
      return;
    }
    // On Rosetta the Apple Silicon build is offered even at the same version.
    const nativeBuild = translatedOnMac();
    if ((isNewer(release.version, app.getVersion()) && !wentBackFrom(release.version)) || nativeBuild) {
      releaseAsset = release.asset;
      setUpdateState({
        status: 'available',
        version: release.version,
        releaseNotes: release.notes,
        releaseDate: release.date,
        nativeBuild,
      });
      if (sideBySide) prepareSideBySide();
    } else {
      setUpdateState({ status: 'not-available' });
    }
  } catch (err) {
    setUpdateState({ status: 'error', error: plainError(err) });
  }
};

/**
 * Downloads `asset` to `target` with progress on the update state (or to
 * `report`), through a .part file. A connection that turns slow or stops is
 * swapped for a fresh one that carries on from the saved bytes
 * (desktop/updateDownload.cjs).
 */
const downloadAsset = (asset, target, report = setUpdateState) => {
  let lastPush = 0;
  return downloadResumable(asset, target, {
    log: appendLog,
    onProgress: ({ transferred, total }) => {
      if (Date.now() - lastPush < 200) return;
      lastPush = Date.now();
      report({ transferred, total, percent: total ? (transferred / total) * 100 : 0 });
    },
  });
};

/** Retries a rename a few times: a virus scan can hold a fresh folder for a moment. */
const renameWithRetry = async (from, to) => {
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      if (attempt >= 20) throw err;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
};

/** The unpacking in progress, stopped if the app quits halfway (the next start tidies up). */
let unzipChild = null;

/** Unpacks a zip with Windows' own tar, at low priority so the app stays smooth. */
const unzip = (zip, dir) =>
  new Promise((resolve, reject) => {
    const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    const child = fs.existsSync(tar)
      ? spawn(tar, ['-xf', zip, '-C', dir], { windowsHide: true, stdio: 'ignore' })
      : spawn(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dir.replace(/'/g, "''")}' -Force`],
          { windowsHide: true, stdio: 'ignore' }
        );
    unzipChild = child;
    try {
      os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {
      // Normal priority works too, a little less smoothly.
    }
    child.on('error', reject);
    child.on('exit', () => {
      if (unzipChild === child) unzipChild = null;
    });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`Unpacking the update failed (code ${code}).`))));
  });

/** Electron's own `fs` takes an .asar file for a folder and cannot delete one; this one does not. */
const plainFs = require('original-fs');

/** Names in the versions folder an update is writing right now, so cleanup leaves them. */
let unpackingNames = [];
let preparing = false;

/**
 * Windows: gets a release ready beside this copy while the app keeps running.
 * Downloads its zip, unpacks it into versions\<version> and checks it. Nothing
 * on this copy is touched, and no launch opens it until state.json says so.
 * `onStage({ stage, percent, transferred, total })` follows it; answers its exe.
 */
const getReadyBeside = async ({ version, asset }, onStage) => {
  if (preparing) throw new Error('Another version is being got ready.');
  preparing = true;
  const exeName = path.basename(process.execPath);
  const dir = sbs.versionDir(VERSIONS_ROOT, version);
  const zip = path.join(VERSIONS_ROOT, `${version}.zip`);
  const temp = path.join(VERSIONS_ROOT, `${version}.tmp`);
  unpackingNames = [`${version}.zip`, `${version}.zip.part`, `${version}.tmp`];
  const started = Date.now();
  try {
    if (!sbs.isReady(VERSIONS_ROOT, version, exeName)) {
      fs.mkdirSync(VERSIONS_ROOT, { recursive: true });
      onStage({ stage: 'downloading', percent: 0, transferred: 0, total: asset.size });
      if (!fs.existsSync(zip)) await downloadAsset(asset, zip, (progress) => onStage({ stage: 'downloading', ...progress }));
      const downloaded = Date.now();
      onStage({ stage: 'unpacking', percent: 100 });
      fs.rmSync(temp, { recursive: true, force: true });
      fs.mkdirSync(temp, { recursive: true });
      await unzip(zip, temp);
      // The zip opts into portable mode with this folder; an installed copy keeps its data in AppData.
      fs.rmSync(path.join(temp, 'dhvani-data'), { recursive: true, force: true });
      const pkg = JSON.parse(fs.readFileSync(path.join(temp, 'resources', 'app', 'package.json'), 'utf8'));
      if (!fs.existsSync(path.join(temp, exeName)) || pkg.version !== version) {
        throw new Error(`The update's files are not Dhvani ${version}.`);
      }
      fs.writeFileSync(path.join(temp, sbs.READY_MARK), `${version}\n`);
      fs.rmSync(dir, { recursive: true, force: true });
      await renameWithRetry(temp, dir);
      fs.rmSync(zip, { force: true });
      appendLog(
        `[update] ${version} is ready beside ${selfCopy.version}: download ${Math.round((downloaded - started) / 1000)} s, unpack ${Math.round((Date.now() - downloaded) / 1000)} s\n`
      );
    }
    return path.join(dir, exeName);
  } catch (err) {
    fs.rmSync(temp, { recursive: true, force: true });
    // A damaged download is not kept for the next try.
    if (/damaged|cut short|not Dhvani|Unpacking/.test(String(err?.message))) fs.rmSync(zip, { force: true });
    throw err;
  } finally {
    preparing = false;
    unpackingNames = [];
  }
};

/** Windows: gets the offered version ready and makes it current, so the next launch (or Restart now) opens it at once. */
const prepareSideBySide = async () => {
  if (preparing || !releaseAsset || !updateState.version) return;
  const version = updateState.version;
  try {
    const exe = await getReadyBeside({ version, asset: releaseAsset }, ({ stage, ...progress }) =>
      setUpdateState({ status: stage, ...progress, error: null })
    );
    sbs.noteInstalled(VERSIONS_ROOT, selfCopy, version, exe);
    setUpdateState({ status: 'downloaded', percent: 100, error: null, goBackVersion: null });
  } catch (err) {
    setUpdateState({ status: 'available', error: plainError(err) });
  }
};

/**
 * Removes version folders and leftovers that no launch needs any more (see
 * planCleanup). Each is renamed first: Windows refuses that while a program
 * still runs from the folder (an AI app keeps Dhvani's server going from the
 * version it was started with), and then it stays whole until a later start
 * instead of losing its files under that program.
 */
const removeOldVersions = (names) => {
  const state = sbs.readState(VERSIONS_ROOT);
  for (const name of sbs.planCleanup(names, VERSIONS_ROOT, state, selfCopy, Date.now(), unpackingNames)) {
    const from = path.join(VERSIONS_ROOT, name);
    const going = name.endsWith('.old') ? from : `${from}.old`;
    try {
      if (going !== from) plainFs.renameSync(from, going);
    } catch (err) {
      if (err?.code !== 'ENOENT') appendLog(`[update] left old ${name} for later, it is still in use: ${err.message}\n`);
      continue;
    }
    plainFs.rm(going, { recursive: true, force: true, maxRetries: 3 }, (err) => {
      appendLog(err ? `[update] could not remove old ${name}: ${err.message}\n` : `[update] removed old ${name}\n`);
    });
  }
};

/** Set once this copy is on its way out to open another one: which one that is must not change any more. */
let openingAnother = false;

/**
 * Closes this copy and opens `exe` in its place, once every project has
 * finished saving. `flag` tells the new copy why it opened.
 */
const restartInto = async (exe, flag) => {
  isQuitting = true;
  openingAnother = true;
  setUpdateState({ status: 'installing' });
  await waitForPageSaves();
  closing.savesDone();
  const args = process.argv.slice(1).filter((a) => !['--updated', '--went-back', '--dhvani-stay'].includes(a));
  app.relaunch({ execPath: exe, args: [...args, flag] });
  app.quit();
};

/** Windows: closes this copy and opens the update that waits. */
const openReadyVersion = () => {
  if (updateState.status !== 'downloaded') return;
  const state = sbs.readState(VERSIONS_ROOT);
  const target = state.current;
  if (!target || sbs.samePath(target.exe, selfCopy.exe) || !fs.existsSync(target.exe)) {
    setUpdateState({ status: 'available', error: 'The update is not on this computer any more. Download it again.' });
    return;
  }
  sbs.noteHandoff(VERSIONS_ROOT, state);
  restartInto(target.exe, '--updated');
};

/** Windows: while an update waits for its restart, a still newer one takes its place (desktop/newestUpdate.cjs). */
const newest = createNewest({
  findLatest: async () => {
    const release = await latestRelease();
    // A release without its file yet is looked at again next time.
    return release?.asset && !wentBackFrom(release.version) ? release : null;
  },
  isNewer: sbs.isNewer,
  readyVersion: () => updateState.version,
  prepare: getReadyBeside,
  commit: (release, exe) => {
    const waited = updateState.version;
    sbs.noteInstalled(VERSIONS_ROOT, selfCopy, release.version, exe);
    releaseAsset = release.asset;
    setUpdateState({
      status: 'downloaded',
      version: release.version,
      releaseNotes: release.notes,
      releaseDate: release.date,
      percent: 100,
      total: release.asset.size,
      error: null,
      goBackVersion: null,
    });
    removeOldVersions([waited]);
  },
  open: openReadyVersion,
  leaving: () => openingAnother,
  onChange: setUpdateState,
  log: appendLog,
});

/** Startup, once the engine answers: this copy started properly, and old copies can go. */
const settleSideBySide = () => {
  if (!sideBySide) return;
  try {
    let state = sbs.noteStarted(VERSIONS_ROOT, selfCopy);
    state = sbs.expirePrevious(VERSIONS_ROOT, state);
    setUpdateState({ goBackVersion: sbs.goBackTarget(state, selfCopy)?.version || null });
  } catch (err) {
    appendLog(`[update] could not record this start: ${err?.message || err}\n`);
  }
  // Later, so removing a few hundred MB never slows the start.
  setTimeout(() => {
    try {
      removeOldVersions(fs.existsSync(VERSIONS_ROOT) ? fs.readdirSync(VERSIONS_ROOT) : []);
    } catch (err) {
      appendLog(`[update] cleanup failed: ${err?.message || err}\n`);
    }
  }, 60_000).unref();
};

/** Saves the newer release's file into Downloads, with progress, for builds that cannot install. */
const downloadReleaseAsset = async () => {
  if (!releaseAsset) {
    setUpdateState({ error: 'This version has no download for this computer yet.' });
    return;
  }
  setUpdateState({ status: 'downloading', percent: 0, transferred: 0, total: releaseAsset.size, error: null });
  // The single-file portable goes beside the old one, so it finds the same
  // dhvani-data folder and keeps the keys; anything else goes to Downloads.
  const besideOld = process.env.PORTABLE_EXECUTABLE_DIR;
  let folder = app.getPath('downloads');
  try {
    if (besideOld) {
      fs.accessSync(besideOld, fs.constants.W_OK);
      folder = besideOld;
    }
  } catch {
    // Read-only location: Downloads it is.
  }
  const target = path.join(folder, releaseAsset.name);
  try {
    const { transferred, total } = await downloadAsset(releaseAsset, target);
    downloadedFile = target;
    setUpdateState({ status: 'downloaded', percent: 100, transferred, total });
  } catch (err) {
    setUpdateState({ status: 'available', error: plainError(err) });
  }
};

const checkForUpdates = () => {
  // Windows: the update that waits for a restart is kept the newest one.
  if (sideBySide && updateState.status === 'downloaded') {
    newest.refresh();
    return;
  }
  if (['checking', 'downloading', 'unpacking', 'downloaded', 'installing'].includes(updateState.status)) return;
  if (!autoUpdater) {
    checkReleasesApi();
    return;
  }
  setUpdateState({ status: 'checking', error: null });
  autoUpdater.checkForUpdates().catch(() => {}); // Reported through 'error'.
};

/**
 * The app's size (Tools and settings → App size, or View → Zoom): the window's
 * zoom, as a screen's scaling would set it, so words, buttons and the timeline
 * all grow or shrink together and canvases stay sharp. Kept across restarts.
 */
const APP_SIZES = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
const zoomFile = () => path.join(app.getPath('userData'), 'app-zoom.json');
const validZoom = (value) => {
  const factor = Math.round(Number(value) * 100) / 100;
  return factor >= 0.5 && factor <= 2 ? factor : null;
};
const readAppZoom = () => {
  try {
    return validZoom(JSON.parse(fs.readFileSync(zoomFile(), 'utf8')).factor) ?? 1;
  } catch {
    return 1;
  }
};
/*
 * The smallest the window may be made, as DaVinci's: 1024 × 700 is checked to keep
 * every page whole (nothing cut, nothing on top of anything, 2026-12-19). A larger
 * App size makes the page's own room smaller, so the window's least size grows with it.
 */
const MIN_WINDOW = { w: 1024, h: 700 };
const fitMinimumSize = (factor) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const k = Math.max(1, factor || 1);
  mainWindow.setMinimumSize(Math.round(MIN_WINDOW.w * k), Math.round(MIN_WINDOW.h * k));
};
const setAppZoom = (value) => {
  const factor = validZoom(value);
  if (factor === null) return null;
  mainWindow?.webContents.setZoomFactor(factor);
  fitMinimumSize(factor);
  mainWindow?.webContents.send('view:zoom', factor);
  try {
    fs.writeFileSync(zoomFile(), JSON.stringify({ factor }));
  } catch (err) {
    console.warn(`Could not keep the app size: ${err.message}`);
  }
  return factor;
};
/** View → Zoom In / Out step through the same sizes as App size; Actual Size goes back to 100%. */
const stepAppZoom = (direction) => {
  const now = mainWindow?.webContents.getZoomFactor() ?? 1;
  if (direction === 0) return setAppZoom(1);
  const next = direction > 0 ? APP_SIZES.find((size) => size > now + 0.001) : [...APP_SIZES].reverse().find((size) => size < now - 0.001);
  return setAppZoom(next ?? now);
};
const audioHostExe=path.join(process.env.LOCALAPPDATA||app.getPath('userData'),'DHVANI','audio-host','Scripts','python.exe')
const chosenEffects=new Map()
ipcMain.handle('audio:choose-vst3',async event=>{
  if(event.senderFrame!==mainWindow?.webContents.mainFrame)throw Error('Open from the main window.')
  if(!fs.existsSync(audioHostExe))throw Error('Install the optional Windows audio host first.')
  const selection=await dialog.showOpenDialog(mainWindow,{title:'Choose a trusted VST3 effect to run on export',properties:['openFile'],filters:[{name:'VST3',extensions:['vst3']}]})
  const file=selection.filePaths[0]
  if(!file||path.extname(file).toLowerCase()!=='.vst3')return null
  const id=require('node:crypto').randomUUID()
  chosenEffects.clear()
  chosenEffects.set(id,file)
  return {id,name:path.basename(file)}
})
ipcMain.handle('audio:render-vst3',async(event,id,data,wet)=>{
  const plugin=chosenEffects.get(id)
  if(!plugin||event.senderFrame!==mainWindow?.webContents.mainFrame||!(data instanceof Uint8Array)||data.length>268435456||!Number.isFinite(wet)||wet<0||wet>1)throw Error('Invalid effect or input larger than 256 MiB.')
  const dir=await fs.promises.mkdtemp(path.join(os.tmpdir(),'dhvani-vst-'))
  const input=path.join(dir,'input.wav'),output=path.join(dir,'output.wav')
  try{
    await fs.promises.writeFile(input,data)
    await new Promise((resolve,reject)=>execFile(audioHostExe,['-I',path.join(__dirname,'audioHost.py'),plugin,input,output,String(wet)],{windowsHide:true,timeout:300000},(error,stdout,stderr)=>error?reject(Error(stderr.slice(-500)||'VST3 processing failed')):resolve()))
    if((await fs.promises.stat(output)).size>536870912)throw Error('Effect output exceeds 512 MiB.')
    return await fs.promises.readFile(output)
  }finally{await fs.promises.rm(dir,{recursive:true,force:true})}
})

ipcMain.handle('view:get-zoom', () => mainWindow?.webContents.getZoomFactor() ?? readAppZoom());
ipcMain.handle('view:set-zoom', (_event, factor) => setAppZoom(factor));

/** Export for DaVinci: the folder picker. Answers a folder path, or null when the user cancels. */
ipcMain.handle('files:pick-folder', async (_event, start) => {
  const result = await dialog.showOpenDialog(mainWindow ?? undefined, {
    title: 'Export for DaVinci Resolve',
    defaultPath: typeof start === 'string' && start ? start : undefined,
    properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
  });
  return result.canceled ? null : result.filePaths[0] || null;
});

/** Export MP4: the Save dialog. Answers the path picked, or null when the user cancels. */
ipcMain.handle('files:pick-save', async (_event, options) => {
  const result = await dialog.showSaveDialog(mainWindow ?? undefined, {
    title: typeof options?.title === 'string' ? options.title : 'Save',
    defaultPath: typeof options?.defaultPath === 'string' && options.defaultPath ? options.defaultPath : undefined,
    filters: Array.isArray(options?.filters) ? options.filters : undefined,
    properties: ['createDirectory', 'showOverwriteConfirmation'],
  });
  return result.canceled ? null : result.filePath || null;
});

/**
 * Use from AI apps: the `dhvani` MCP server in Claude Desktop, Antigravity,
 * Codex and Cursor, started by this executable as plain Node.
 */
const aiAppPaths = () => ({ execPath: process.execPath, serverPath: path.join(APP_ROOT, 'mcp', 'server.js') });
const aiAppsAnswer = (run) => {
  try {
    run();
    return { ok: true, apps: aiApps.listConnections(aiAppPaths()) };
  } catch (err) {
    return { ok: false, error: err.message, apps: aiApps.listConnections(aiAppPaths()) };
  }
};
ipcMain.handle('ai-apps:list', () => aiAppsAnswer(() => {}));
ipcMain.handle('ai-apps:connect', (_event, id) => aiAppsAnswer(() => aiApps.connect(String(id), aiAppPaths())));
ipcMain.handle('ai-apps:disconnect', (_event, id) => aiAppsAnswer(() => aiApps.disconnect(String(id))));
ipcMain.handle('ai-apps:show-file', (_event, file) => {
  const known = aiApps.listConnections(aiAppPaths()).some((app) => app.file === file);
  if (known && typeof file === 'string' && fs.existsSync(file)) shell.showItemInFolder(file);
});
/** An update or a move puts Dhvani somewhere else: the entries it wrote follow it. */
const refreshAiApps = () => {
  if (!app.isPackaged) return; // A dev run must not take over the installed app's entries.
  try {
    const changed = aiApps.refreshConnections(aiAppPaths());
    if (changed.length) appendLog(`[ai-apps] pointed ${changed.join(', ')} at ${process.execPath}\n`);
  } catch (err) {
    appendLog(`[ai-apps] could not refresh: ${err.message}\n`);
  }
};

const setupAutoUpdates = () => {
  ipcMain.handle('updates:get-state', () => updateState);
  ipcMain.handle('updates:check', () => checkForUpdates());
  ipcMain.handle('updates:download', () => {
    if (updateState.status !== 'available') return;
    if (sideBySide) {
      prepareSideBySide();
      return;
    }
    if (!autoUpdater) {
      downloadReleaseAsset();
      return;
    }
    setUpdateState({ status: 'downloading', percent: 0, transferred: 0, error: null });
    autoUpdater.downloadUpdate().catch(() => {}); // Reported through 'error'.
  });
  ipcMain.handle('updates:install', () => {
    if (sideBySide) {
      if (updateState.status === 'downloaded') newest.restart();
      return;
    }
    if (!autoUpdater || updateState.status !== 'downloaded') return;
    isQuitting = true;
    setUpdateState({ status: 'installing' });
    // Silent reinstall into the same folder, then relaunch. The pause lets the
    // page show that Dhvani is about to close; the installer shows its own
    // "Updating Dhvani" box until the new version opens (desktop/installer.nsh).
    // Every project the page is still writing is finished first.
    setTimeout(async () => {
      await waitForPageSaves();
      closing.savesDone();
      autoUpdater.quitAndInstall(true, true);
    }, INSTALL_NOTICE_MS);
  });
  // While a restart waits for a newer version: 'open' the one that is ready, or 'later'.
  ipcMain.handle('updates:restart-choice', (_event, choice) => newest.decide(choice));
  ipcMain.handle('updates:show-download', () => downloadedFile && shell.showItemInFolder(downloadedFile));
  // Windows: back to the version before the last update, which is kept for a week.
  ipcMain.handle('updates:go-back', () => {
    if (!sideBySide || isQuitting) return;
    const target = sbs.goBackTarget(sbs.readState(VERSIONS_ROOT), selfCopy);
    if (!target) return;
    sbs.noteGoBack(VERSIONS_ROOT);
    appendLog(`[update] going back from ${selfCopy.version} to ${target.version}\n`);
    restartInto(target.exe, '--went-back');
  });

  if (sideBySide) setUpdateState({ canInstall: true });

  if (canSelfUpdate()) {
    try {
      ({ autoUpdater } = require('electron-updater'));
    } catch (err) {
      appendLog(`[updater] unavailable: ${err.message}\n`);
    }
  }

  if (autoUpdater) {
    autoUpdater.logger = {
      info: (m) => appendLog(`[updater] ${m}\n`),
      warn: (m) => appendLog(`[updater] warn: ${m}\n`),
      error: (m) => appendLog(`[updater] error: ${m}\n`),
      debug: () => {},
    };
    // The user decides when to download; "Install when I close" covers the rest.
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;

    // For trying an update end to end without publishing a release: point the
    // app at a folder served over HTTP holding latest.yml and the installer.
    if (process.env.DHVANI_UPDATE_FEED_URL) {
      autoUpdater.forceDevUpdateConfig = !app.isPackaged;
      autoUpdater.setFeedURL({ provider: 'generic', url: process.env.DHVANI_UPDATE_FEED_URL });
    }

    setUpdateState({ canInstall: true });

    autoUpdater.on('update-available', (info) =>
      setUpdateState({
        status: 'available',
        version: info.version,
        releaseNotes: plainNotes(info.releaseNotes),
        releaseDate: info.releaseDate || null,
      })
    );
    autoUpdater.on('update-not-available', () => setUpdateState({ status: 'not-available' }));
    autoUpdater.on('download-progress', (p) =>
      setUpdateState({ status: 'downloading', percent: p.percent, transferred: p.transferred, total: p.total })
    );
    autoUpdater.on('update-downloaded', (info) =>
      setUpdateState({ status: 'downloaded', version: info.version, percent: 100 })
    );
    autoUpdater.on('error', (err) => {
      // A failed download leaves the update on offer, so Retry is one click.
      const wasDownloading = updateState.status === 'downloading';
      setUpdateState({
        status: wasDownloading ? 'available' : 'error',
        error: plainError(err),
      });
    });
  }

  // Give the engine and window a moment before touching the network.
  setTimeout(checkForUpdates, 10_000);
  setInterval(checkForUpdates, UPDATE_CHECK_INTERVAL_MS).unref();
};

/** Help → Check for Updates… opens the page's update window and checks. */
const checkForUpdatesFromMenu = () => {
  mainWindow?.webContents.send('updates:open');
  checkForUpdates();
};

/** `PROXY host:port; DIRECT` → `http://host:port`. Null for DIRECT or SOCKS. */
const proxyUrlFrom = (rule) => {
  const first = String(rule || '').split(';')[0].trim();
  const match = first.match(/^(PROXY|HTTPS)\s+(\S+)$/i);
  if (!match) return null;
  return `${match[1].toUpperCase() === 'HTTPS' ? 'https' : 'http'}://${match[2]}`;
};

/** URLs the user saved in Settings: their own gateway or regional hosts. */
const savedEndpoints = () => {
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'config.json'), 'utf8'));
    return ['llmGatewayUrl', 'geminiBaseUrl', 'elevenLabsBaseUrl', 'cartesiaBaseUrl']
      .map((field) => saved?.[field])
      .filter((value) => typeof value === 'string' && /^https?:\/\//i.test(value));
  } catch {
    return [];
  }
};

/**
 * The proxy Windows (or macOS) is set to use, for the engine.
 *
 * The engine is plain Node, and Node connects directly unless it is told about
 * a proxy. Chrome, curl and Python's urllib all follow the system setting, so
 * on an office network they work while a direct connection is blocked. Asking
 * Chromium covers manual proxies, PAC scripts and auto-detect alike.
 *
 * Hosts the system reaches directly (a gateway on the LAN, for one) go in
 * NO_PROXY so they are not sent through a proxy that cannot reach them.
 */
const systemProxyEnv = async () => {
  // A proxy set by hand in the environment wins.
  if (process.env.HTTPS_PROXY || process.env.https_proxy) return { NODE_USE_ENV_PROXY: '1' };

  try {
    const proxy = proxyUrlFrom(await session.defaultSession.resolveProxy('https://api.elevenlabs.io'));
    if (!proxy) return {};

    const direct = ['localhost', '127.0.0.1', '::1'];
    for (const endpoint of savedEndpoints()) {
      if (!proxyUrlFrom(await session.defaultSession.resolveProxy(endpoint))) {
        direct.push(new URL(endpoint).hostname);
      }
    }

    appendLog(`[network] system proxy ${proxy}; direct for ${direct.join(', ')}\n`);
    return {
      NODE_USE_ENV_PROXY: '1',
      HTTPS_PROXY: proxy,
      HTTP_PROXY: proxy,
      NO_PROXY: [...new Set([process.env.NO_PROXY, ...direct].filter(Boolean))].join(','),
    };
  } catch (err) {
    appendLog(`[network] could not read the system proxy: ${err.message}\n`);
    return {};
  }
};

/**
 * Resolves true when the port can be listened on. False also covers a port
 * nobody holds but Windows has reserved (an "excluded port range").
 */
const portIsFree = (port) =>
  new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });

/** A port the OS says is free right now. */
const anyFreePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

/** Runs a command and resolves its stdout, or '' if it fails. */
const run = (file, args) =>
  new Promise((resolve) => {
    execFile(file, args, { timeout: 10_000, windowsHide: true }, (err, stdout) =>
      resolve(err ? '' : String(stdout).trim())
    );
  });

/**
 * The process listening on the port, as { pid, name, path, command }, or null
 * when it cannot be found out.
 */
const portOwner = async (port) => {
  if (process.platform === 'win32') {
    const script =
      `$c = Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; ` +
      `if ($c) { $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"; ` +
      `[pscustomobject]@{ pid = [int]$c.OwningProcess; name = $p.Name; path = $p.ExecutablePath; command = $p.CommandLine } | ConvertTo-Json -Compress }`;
    // Encoded, so the quotes in the script survive Windows argument quoting.
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded]);
    try {
      return out ? JSON.parse(out) : null;
    } catch {
      return null;
    }
  }

  // macOS and Linux: lsof prints "p<pid>" and "c<name>" lines.
  const out = await run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpc']);
  const pid = Number(/^p(\d+)/m.exec(out)?.[1]);
  return pid ? { pid, name: /^c(.+)/m.exec(out)?.[1] || null, path: null, command: null } : null;
};

/** True when a Dhvani engine (of any copy) answers on the port. */
const dhvaniAnswers = async (port) => {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) });
    return (await response.json())?.service === 'dhvani-backend';
  } catch {
    return false;
  }
};

const waitForPortFree = async (port, ms) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await portIsFree(port)) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return portIsFree(port);
};

const stopProcess = async (pid, port) => {
  try {
    process.kill(pid);
  } catch (err) {
    appendLog(`[startup] could not stop PID ${pid}: ${err.message}\n`);
  }
  return waitForPortFree(port, 5000);
};

/**
 * Picks the engine's port. APP_PORT when it is free. An engine left behind by
 * an earlier run of this same copy of Dhvani is stopped without asking (the
 * single-instance lock means no window is using it). Anything else holding
 * APP_PORT, including a Windows port reservation that no program owns, is
 * left alone and the engine takes another free port; routeToEngine() keeps
 * the window on APP_URL, so nothing the user saved moves.
 */
const pickEnginePort = async () => {
  if (await portIsFree(APP_PORT)) return APP_PORT;

  const owner = await portOwner(APP_PORT);
  const isDhvani = await dhvaniAnswers(APP_PORT);
  appendLog(
    `[startup] port ${APP_PORT} is in use by ${owner ? `${owner.name} (PID ${owner.pid}) ${owner.command || owner.path || ''}` : 'no program (reserved by Windows, or unknown)'}\n`
  );

  // This copy, or another copy of the same install (the one before an update, or one an update unpacked).
  const state = sideBySide ? sbs.readState(VERSIONS_ROOT) : { current: null, previous: null };
  const ownCopy = (p) =>
    sbs.samePath(p, process.execPath) ||
    (sideBySide && (sbs.isInside(p, VERSIONS_ROOT) || sbs.samePath(p, state.current?.exe) || sbs.samePath(p, state.previous?.exe)));
  const leftover = owner && isDhvani && owner.path && ownCopy(owner.path);
  if (leftover) {
    appendLog(`[startup] stopping an engine left behind by an earlier run\n`);
    if (await stopProcess(owner.pid, APP_PORT)) return APP_PORT;
  }

  const port = await anyFreePort();
  appendLog(`[startup] the engine uses port ${port}; the window stays on ${APP_URL}\n`);
  return port;
};

/**
 * When the engine is not on APP_PORT, passes the window's requests for
 * APP_URL on to the engine's real port. Every other http request goes out
 * unchanged.
 */
const routeToEngine = () => {
  if (enginePort === APP_PORT) return;
  session.defaultSession.protocol.handle('http', (request) => {
    const url = new URL(request.url);
    if (url.origin !== APP_URL) return electronNet.fetch(request, { bypassCustomProtocolHandlers: true });
    url.port = String(enginePort);
    const headers = new Headers(request.headers);
    // Uncompressed: a gzipped partial (Range) response cannot be decoded on
    // its own, which broke seeking, and loopback gains nothing from gzip.
    headers.set('Accept-Encoding', 'identity');
    // With an Origin, net.fetch runs a CORS check the engine only answers on
    // /api, so the page's own scripts and styles failed. The page is already
    // same-origin; the engine allows requests without an Origin.
    headers.delete('Origin');
    return electronNet.fetch(url.href, {
      method: request.method,
      headers,
      body: request.body,
      duplex: 'half',
      bypassCustomProtocolHandlers: true,
    });
  });
};

/** When the engine stopped on its own lately, so one that keeps dying is reported, not restarted in a loop. */
let engineStops = [];

/**
 * Starts the engine again when it stops on its own, as the watchdog does for
 * the auto-started backend: the window keeps its project, and the app's
 * requests wait for the engine to answer again and are sent once more.
 */
const restartBackend = async (code) => {
  appendLog(`\n--- The Dhvani engine stopped (exit code ${code}) - starting it again ---\n`);
  const now = Date.now();
  engineStops = engineStops.filter((at) => now - at < 5 * 60_000);
  engineStops.push(now);
  if (engineStops.length > 3) {
    dialog.showErrorBox(
      'Dhvani stopped unexpectedly',
      `The Dhvani engine stopped ${engineStops.length} times in a few minutes (last exit code ${code}).\n\nDetails were written to:\n${logFile}`
    );
    app.quit();
    return;
  }
  try {
    await startBackend();
  } catch (err) {
    if (isQuitting) return;
    dialog.showErrorBox('Dhvani could not restart', `${err.message}\n\nDetails were written to:\n${logFile}`);
    app.quit();
  }
};

/** Starts the Express backend as a child Node process. */
const startBackend = async () => {
  const proxyEnv = await systemProxyEnv();

  return new Promise((resolve, reject) => {
    let settled = false;
    const succeed = () => {
      settled = true;
      resolve();
    };
    const fail = (err) => {
      settled = true;
      reject(err);
    };
    const serverEntry = path.join(APP_ROOT, 'server', 'index.js');

    if (!fs.existsSync(serverEntry)) {
      fail(new Error(`Backend not found at ${serverEntry}`));
      return;
    }

    backend = fork(serverEntry, [], {
      cwd: APP_ROOT,
      env: {
        ...process.env,
        ...proxyEnv,
        NODE_ENV: 'production',
        PORT: String(enginePort),
        HOST: '127.0.0.1',
        DHVANI_DESKTOP: 'true',
        // Keys and settings live in the OS user-data folder, not next to the
        // installed binary, so an app update never wipes them.
        DHVANI_CONFIG_DIR: app.getPath('userData'),
        CORS_ORIGIN: APP_URL,
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });

    backend.stdout?.on('data', (chunk) => appendLog(chunk.toString()));
    backend.stderr?.on('data', (chunk) => appendLog(chunk.toString()));

    backend.on('error', fail);

    backend.on('exit', (code) => {
      backend = null;
      // Exiting before it answered is a failed start, whatever the code (the
      // engine exits 0 on an uncaught error), so say so now, not after the timeout.
      if (!settled) {
        fail(new Error(`The Dhvani engine stopped while starting (exit code ${code}).`));
        return;
      }
      if (!isQuitting) restartBackend(code);
    });

    // Poll the health endpoint rather than guessing a fixed startup delay.
    const deadline = Date.now() + 30_000;
    const probe = async () => {
      if (settled) return;
      // Only our engine counts: another server on the port must not pass for it.
      if (await dhvaniAnswers(enginePort)) {
        succeed();
        return;
      }

      if (Date.now() > deadline) {
        fail(new Error('The Dhvani engine did not start within 30 seconds.'));
        return;
      }
      setTimeout(probe, 250);
    };

    probe();
  });
};

/** A page that hasn't answered a ping for this long is frozen. */
const FREEZE_AFTER_MS = 5000;
/** While a page stays frozen, its call stack is logged again this often. */
const FREEZE_RELOG_MS = 10_000;
/**
 * The ping a page answers: its script memory and what it has open
 * (window.__dhvaniStatus, set by the app: lengths and counts, never names or
 * text), kept so a freeze note can say what the page held just before.
 */
const STATUS_PING = `(() => {
  try {
    const status = typeof window.__dhvaniStatus === 'function' ? window.__dhvaniStatus() : {};
    return { ...status, heap: performance.memory ? performance.memory.usedJSHeapSize : 0 };
  } catch {
    return {};
  }
})()`;

/**
 * Logs a frozen page with the script it is stuck in, so a freeze can be
 * traced. The page is pinged every 2 s, so a freeze is caught whether or not
 * the user clicks; Chromium's own unresponsive event needs input to fire.
 */
const watchForFreezes = (win) => {
  const contents = win.webContents;
  let pingSent = 0;
  let frozenSince = 0;
  let lastLogged = 0;
  /*
   * From the first freeze note until the page answers, a Chromium trace runs,
   * and what the page was busy with goes in the log: the call stack alone is
   * empty when the page is busy outside script. At most one trace at a time,
   * and never longer than a minute.
   */
  let tracing = null;
  const startTrace = () => {
    if (tracing) return;
    tracing = contentTracing
      .startRecording({ included_categories: FREEZE_TRACE_CATEGORIES, excluded_categories: ['*'] })
      .then(() => setTimeout(() => stopTrace('still frozen after a minute'), 60_000))
      .catch((err) => {
        appendLog(`[hang] the freeze could not be traced: ${err?.message || err}\n`);
        tracing = null;
        return null;
      });
  };
  const stopTrace = async (why) => {
    const started = tracing;
    if (!started) return;
    tracing = null;
    const timer = await started;
    if (timer === null) return;
    clearTimeout(timer);
    try {
      const file = await contentTracing.stopRecording(path.join(app.getPath('temp'), `dhvani-freeze-${process.pid}.json`));
      const lines = summarizeFreezeTrace(JSON.parse(fs.readFileSync(file, 'utf8')));
      fs.rm(file, { force: true }, () => {});
      appendLog(`[hang] while it was frozen (${why}) the page spent its time on:\n${lines.map((line) => `  ${line}`).join('\n')}\n`);
    } catch (err) {
      appendLog(`[hang] the freeze trace could not be read: ${err?.message || err}\n`);
    }
  };
  // What the page last said it held, and when.
  let lastStatus = null;
  /** Memory now and what the page last had open, as [hang] lines so the problem report's summary keeps them. */
  const memoryLines = () => {
    try {
      const os = require('node:os');
      return describeFreezeMemory({
        metrics: app.getAppMetrics(),
        pagePid: contents.getOSProcessId(),
        freeBytes: os.freemem(),
        totalBytes: os.totalmem(),
        status: lastStatus?.status,
        ageMs: lastStatus ? Date.now() - lastStatus.at : 0,
      })
        .map((line) => `[hang]   ${line}\n`)
        .join('');
    } catch (err) {
      return `[hang]   memory could not be read: ${err?.message || err}\n`;
    }
  };
  const logStack = async (seconds) => {
    try {
      const stack = await contents.mainFrame.collectJavaScriptCallStack();
      appendLog(`[hang] ${new Date().toISOString()} the page has not answered for ${seconds} s; it is running:\n${memoryLines()}${stack || '(not available)'}\n`);
    } catch (err) {
      appendLog(`[hang] ${new Date().toISOString()} the page has not answered for ${seconds} s; its call stack could not be read: ${err?.message || err}\n${memoryLines()}`);
    }
  };
  const timer = setInterval(() => {
    if (contents.isDestroyed() || contents.isLoading()) return;
    const now = Date.now();
    if (!pingSent) {
      pingSent = now;
      contents
        .executeJavaScript(STATUS_PING, false)
        .then((status) => {
          lastStatus = { status, at: Date.now() };
          if (frozenSince) {
            appendLog(`[hang] ${new Date().toISOString()} the page answers again after ${Math.round((Date.now() - frozenSince) / 1000)} s\n`);
            stopTrace('until it answered');
          }
          pingSent = 0;
          frozenSince = 0;
        })
        .catch(() => {
          pingSent = 0;
        });
      return;
    }
    if (now - pingSent < FREEZE_AFTER_MS || now - lastLogged < FREEZE_RELOG_MS) return;
    frozenSince ||= pingSent;
    lastLogged = now;
    logStack(Math.round((now - pingSent) / 1000));
    startTrace();
  }, 2000);
  win.on('closed', () => {
    clearInterval(timer);
    stopTrace('until the window closed');
  });
};

const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: MIN_WINDOW.w,
    minHeight: MIN_WINDOW.h,
    backgroundColor: '#020617', // Matches the app's dark slate, so no white flash.
    show: false,
    title: 'Dhvani',
    icon: path.join(__dirname, 'icons', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      // The window only ever loads our own local server, and the page has no
      // need for Node. Keeping the renderer sandboxed is the safe default.
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      // Exposes the update controls (window.dhvaniUpdates) and nothing else.
      preload: path.join(__dirname, 'preload.cjs'),
      spellcheck: true,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  // Every page it loads (the start page, then the app, and after a reload) opens at the size picked.
  mainWindow.webContents.on('did-finish-load', () => {
    const factor = readAppZoom();
    mainWindow?.webContents.setZoomFactor(factor);
    fitMinimumSize(factor);
  });

  // The page's own process died (out of memory, a graphics fault): a blank window otherwise. It opens again
  // by itself; dying again within a minute, the user is asked, so it never goes round and round.
  let diedAt = 0;
  mainWindow.webContents.on('render-process-gone', async (_event, details) => {
    if (details.reason === 'clean-exit' || !mainWindow || mainWindow.isDestroyed()) return;
    appendLog(`[desktop] ${new Date().toISOString()} the window's page stopped: ${details.reason} (${details.exitCode})\n`);
    const again = Date.now() - diedAt < 60_000;
    diedAt = Date.now();
    if (again) {
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Dhvani',
        message: 'Dhvani stopped again',
        detail: 'Your projects are kept. If it goes on, close other heavy apps and open a smaller project first.',
        buttons: ['Open again', 'Close Dhvani'],
        defaultId: 0,
        cancelId: 1,
      });
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (response === 1) {
        mainWindow.destroy();
        return;
      }
    }
    mainWindow.webContents.reload();
  });

  // Anything that is not our local app opens in the user's real browser.
  mainWindow.webContents.setWindowOpenHandler(({ url, frameName }) => {
    // The review video in a window of its own: a blank page the app fills
    // itself. It stays over Dhvani (not over other apps) and closes with it.
    // No system frame: it draws the same title bar as the box inside the app,
    // so it looks and works the same over the app or anywhere outside it.
    if (url === 'about:blank' && frameName.startsWith('dhvani-review-video')) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          parent: mainWindow,
          frame: false,
          backgroundColor: '#020617',
          autoHideMenuBar: true,
          minWidth: 200,
          minHeight: 140,
          icon: path.join(__dirname, 'icons', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
        },
      };
    }
    if (!url.startsWith(APP_URL)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.webContents.on('did-create-window', (child, { frameName }) => {
    if (frameName.startsWith('dhvani-review-video')) child.setMenu(null);
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(APP_URL)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  watchForFreezes(mainWindow);

  // Closing (or quitting, or installing an update on close) asks first while the render queue is making
  // videos, then waits for projects still being saved.
  closing.watch(mainWindow);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Until the engine answers, show a "Starting Dhvani" page so the window can
  // open at once rather than leaving the screen blank (most noticeable right
  // after an update, when the installer's box has just closed).
  if (backendReady) mainWindow.loadURL(APP_URL);
  else mainWindow.loadFile(path.join(__dirname, 'loading.html'), { query: startupQuery() });
};

/**
 * What the loading page says under "Starting Dhvani": "Updated to X" on the
 * first start after an update, else the version. The last version that ran is
 * kept in the user-data folder.
 */
const startupQuery = () => {
  const version = app.getVersion();
  const marker = path.join(app.getPath('userData'), 'last-version');
  let previous = null;
  try {
    previous = fs.readFileSync(marker, 'utf8').trim();
  } catch {
    // First run, or the file was removed.
  }
  try {
    if (previous !== version) fs.writeFileSync(marker, version);
  } catch {
    // Not worth failing the start over.
  }
  return { version, updated: previous && previous !== version ? '1' : '0' };
};

// The system message box is white whatever the app looks like, so About is a
// small window of our own (about.html) in the app's colours.
let aboutWindow = null;
const showAbout = () => {
  if (aboutWindow) {
    aboutWindow.focus();
    return;
  }
  aboutWindow = new BrowserWindow({
    parent: mainWindow || undefined,
    modal: Boolean(mainWindow),
    width: 600,
    height: 716,
    useContentSize: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    backgroundColor: '#0f172a',
    show: false,
    title: 'About Dhvani',
    icon: path.join(__dirname, 'icons', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  aboutWindow.setMenu(null);
  aboutWindow.once('ready-to-show', () => aboutWindow.show());
  aboutWindow.on('closed', () => (aboutWindow = null));
  aboutWindow.loadFile(path.join(__dirname, 'about.html'), { query: { version: app.getVersion() } });
};

// Each version's changes in short lines (whatsnew.html), inside the app.
let whatsNewWindow = null;
const showWhatsNew = () => {
  if (whatsNewWindow) {
    whatsNewWindow.focus();
    return;
  }
  whatsNewWindow = new BrowserWindow({
    parent: mainWindow || undefined,
    width: 520,
    height: 560,
    useContentSize: true,
    minWidth: 420,
    minHeight: 360,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    backgroundColor: '#0f172a',
    show: false,
    title: 'What’s New in Dhvani',
    icon: path.join(__dirname, 'icons', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  whatsNewWindow.setMenu(null);
  whatsNewWindow.once('ready-to-show', () => whatsNewWindow.show());
  whatsNewWindow.on('closed', () => (whatsNewWindow = null));
  whatsNewWindow.loadFile(path.join(__dirname, 'whatsnew.html'), { query: { version: app.getVersion() } });
};

/**
 * Sleep, wake and a locked screen go into backend.log: a sleeping laptop cuts
 * a long Sync's connection, and the problem report should say so.
 */
const logPowerEvents = () => {
  const { powerMonitor } = require('electron');
  const note = (what) => () => appendLog(`[power] ${new Date().toISOString()} ${what}\n`);
  powerMonitor.on('suspend', note('the computer is going to sleep'));
  powerMonitor.on('resume', note('the computer woke up'));
  powerMonitor.on('lock-screen', note('the screen was locked'));
  powerMonitor.on('unlock-screen', note('the screen was unlocked'));
};

/** How much of the end of backend.log goes into a problem report. */
const REPORT_LOG_BYTES = 1024 * 1024;

/** The last `bytes` of a file, starting at a whole line. */
const readTail = (file, bytes) => {
  const size = fs.statSync(file).size;
  const start = Math.max(0, size - bytes);
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const text = buf.toString('utf8');
    return start > 0 ? text.slice(text.indexOf('\n') + 1) : text;
  } finally {
    fs.closeSync(fd);
  }
};

/** Keys, tokens and the user's own name in paths stay out of a report people send on. */
const redact = (text) => {
  const home = require('node:os').homedir();
  let out = text
    .replace(/\bsk_[A-Za-z0-9]{16,}/g, 'sk_[hidden]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}/g, 'AIza[hidden]')
    .replace(/(Bearer\s+)[^\s"']+/gi, '$1[hidden]')
    .replace(/((?:xi-api-key|api[_-]?key|token|secret|password)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1[hidden]')
    .replace(/([?&](?:key|token)=)[^&\s"']+/gi, '$1[hidden]');
  if (home) out = out.split(home).join('~');
  return out;
};

const mb = (bytes) => `${Math.round(bytes / (1024 * 1024))} MB`;
const gb = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

/** Matches LOW_DISK_BYTES in server/lib/diskSpace.js. */
const LOW_DISK_BYTES = 2 * 1024 ** 3;

/** "C: 1.2 GB free of 238.0 GB — ALMOST FULL" for the drive holding `dir`; '' when it cannot be read. */
const describeDisk = async (dir) => {
  try {
    const stats = await fs.promises.statfs(dir);
    const free = Number(stats.bavail) * Number(stats.bsize);
    const total = Number(stats.blocks) * Number(stats.bsize);
    const root = path.parse(path.resolve(dir)).root;
    const drive = /^[A-Za-z]:/.test(root) ? root.slice(0, 2).toUpperCase() : root;
    const warning = free < LOW_DISK_BYTES ? ' — ALMOST FULL: big audio cannot be saved' : '';
    return `${drive} ${gb(free)} free of ${gb(total)}${warning}`;
  } catch (err) {
    return `could not be read (${err?.code || err?.message || err})`;
  }
};

/** The size of the app's own data folder (projects, audio, logs); stops counting after 3 s. */
const folderSize = async (dir) => {
  const stopAt = Date.now() + 3000;
  let total = 0;
  let complete = true;
  const walk = async (folder) => {
    let entries;
    try {
      entries = await fs.promises.readdir(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (Date.now() > stopAt) {
        complete = false;
        return;
      }
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) total += (await fs.promises.stat(full).catch(() => ({ size: 0 }))).size;
    }
  };
  await walk(dir);
  return `${gb(total)}${complete ? '' : ' or more (still counting after 3 s)'}`;
};

/** Plain lines about the computer, enough to tell which Macs or PCs a freeze happens on. */
const describeComputer = async () => {
  const os = require('node:os');
  const { screen } = require('electron');
  const isMac = process.platform === 'darwin';
  const lines = [];
  const add = (label, value) => value !== '' && value != null && lines.push(`${label}: ${value}`);

  add('Dhvani', `${app.getVersion()}${app.isPackaged ? '' : ' (development)'}`);
  add('Built for', process.arch);
  // An Intel build on an Apple Silicon Mac (or an x64 build on Windows on Arm) runs translated, much slower.
  add('Running translated (Rosetta)', app.runningUnderARM64Translation ? 'YES — this is the Intel build on an Apple Silicon Mac' : 'no');
  if (isMac) {
    add('Mac model', await run('sysctl', ['-n', 'hw.model']));
    add('macOS', `${process.getSystemVersion()} (${os.release()})`);
    add('Low Power Mode', (await run('pmset', ['-g'])).match(/lowpowermode\s+1/) ? 'on' : '');
  } else {
    add('System', `${os.type()} ${process.getSystemVersion()} (${os.release()})`);
  }
  add('Chip', os.cpus()[0]?.model?.trim());
  add('Cores', os.cpus().length);
  add('Memory', `${mb(os.totalmem())} total, ${mb(os.freemem())} free now`);
  // A full drive breaks big audio in the page ("Failed to fetch", "Failed to write blobs") while all else looks fine.
  add('Free disk space', await describeDisk(app.getPath('userData')));
  add('Dhvani data', await folderSize(app.getPath('userData')));
  if (isMac) {
    // "free" is low on a healthy Mac too; pressure and swap say whether it is short of memory.
    add('Memory pressure', (await run('memory_pressure', ['-Q'])).replace(/^.*?:\s*/, 'free ').trim());
    add('Swap', await run('sysctl', ['-n', 'vm.swapusage']));
  }
  // What the page holds, decoded audio included. A frozen page never answers, so this waits 2 s at most.
  const heap = await Promise.race([
    mainWindow && !mainWindow.isDestroyed()
      ? mainWindow.webContents.executeJavaScript('performance.memory ? performance.memory.usedJSHeapSize : 0', false).catch(() => 0)
      : 0,
    new Promise((resolve) => setTimeout(() => resolve(-1), 2000)),
  ]);
  add('Page memory', heap > 0 ? mb(heap) : heap === -1 ? 'the page did not answer' : '');
  add(
    'Screens',
    screen
      .getAllDisplays()
      .map((d) => `${d.size.width}×${d.size.height} at ${d.scaleFactor}x`)
      .join(', ')
  );
  const gpu = app.getGPUFeatureStatus();
  add('Graphics', `canvas ${gpu['2d_canvas']}, compositing ${gpu.gpu_compositing}, webgl ${gpu.webgl}, video decode ${gpu.video_decode}`);
  // Which part plays a video: a picture the processor has to decode by itself is the one that stutters. 2 s at most each.
  const soon = (work) => Promise.race([Promise.resolve(work).catch(() => null), new Promise((resolve) => setTimeout(() => resolve(null), 2000))]);
  add('Graphics card', describeGraphicsCards(await soon(app.getGPUInfo('basic'))));
  add(
    'Video decoded by',
    describeDecoders(await soon(mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.executeJavaScript(DECODERS_SCRIPT, false) : null)) || 'the page did not answer'
  );
  add('Electron', `${process.versions.electron} (Chrome ${process.versions.chrome})`);
  add('App running for', `${Math.round(process.uptime() / 60)} min`);
  add('Engine', backend ? `running (pid ${backend.pid}, port ${enginePort})` : 'not running');
  const metrics = app.getAppMetrics();
  add(
    'App memory',
    metrics.map((m) => `${m.type} ${mb(m.memory.workingSetSize * 1024)}`).join(', ')
  );
  return lines;
};

/**
 * Help → Save problem report…: one text file in Downloads with the computer's
 * details and the end of backend.log ([hang] stacks included), for the user to
 * send on. Nothing is uploaded; the user decides where it goes.
 */
const saveProblemReport = async () => {
  try {
    const stamp = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
    const file = path.join(app.getPath('downloads'), `DHVANI-problem-report-${stamp}.txt`);
    const log = fs.existsSync(logFile) ? readTail(logFile, REPORT_LOG_BYTES) : '(no log yet)';
    const hangs = log.split('\n').filter((l) => l.startsWith('[hang]'));
    const videos = videoNotes(log);
    const report = [
      'Dhvani problem report',
      `Saved ${new Date().toString()}`,
      '',
      ...(await describeComputer()),
      '',
      `Freeze notes in this log: ${hangs.filter((l) => l.includes('has not answered')).length}`,
      ...hangs.slice(-20),
      '',
      `Video notes in this log: ${videos.length}`,
      ...videos.slice(-20),
      '',
      `--- End of backend.log (last ${mb(REPORT_LOG_BYTES)} at most) ---`,
      log,
    ].join('\n');
    fs.writeFileSync(file, redact(report));
    shell.showItemInFolder(file);
    const where = process.platform === 'darwin' ? 'Finder' : 'the folder';
    dialog.showMessageBox(mainWindow ?? undefined, {
      type: 'info',
      message: 'Problem report saved',
      detail: `${path.basename(file)} is in Downloads and is shown in ${where}.\n\nSend this file to whoever is helping you. Keys and your user name are left out of it, and nothing was sent anywhere.`,
      buttons: ['OK'],
    });
  } catch (err) {
    dialog.showErrorBox('The problem report could not be saved', String(err?.message || err));
  }
};

const buildMenu = () => {
  const isMac = process.platform === 'darwin';

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isMac ? [{ role: 'appMenu' }] : []),
      {
        label: 'File',
        submenu: [isMac ? { role: 'close' } : { role: 'quit' }],
      },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { role: 'forceReload' },
          { type: 'separator' },
          { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => stepAppZoom(0) },
          { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: () => stepAppZoom(1) },
          { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => stepAppZoom(-1) },
          { type: 'separator' },
          { role: 'togglefullscreen' },
          { role: 'toggleDevTools' },
        ],
      },
      { role: 'windowMenu' },
      {
        role: 'help',
        submenu: [
          {
            label: 'What’s New',
            click: showWhatsNew,
          },
          {
            label: 'Check for Updates…',
            click: checkForUpdatesFromMenu,
          },
          {
            label: 'Save Problem Report…',
            click: saveProblemReport,
          },
          {
            label: `Version ${app.getVersion()}`,
            enabled: false,
          },
          { type: 'separator' },
          {
            label: 'About Dhvani',
            click: showAbout,
          },
        ],
      },
    ])
  );
};

// A second launch should focus the running window rather than start a second
// backend on the same port.
if (handedOff) {
  // The updated copy is opening; this one has already exited.
} else if (!app.requestSingleInstanceLock()) {
  if (sideBySide) {
    try {
      sbs.forgetTry(VERSIONS_ROOT, selfCopy); // It did not fail to start; Dhvani was already open.
    } catch (err) {
      appendLog(`[update] could not take back a try: ${err?.message || err}\n`);
    }
  }
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      appendLog(`\n--- Dhvani desktop started ${new Date().toISOString()} ---\n`);
      if (app.runningUnderARM64Translation) {
        appendLog('[rosetta] This is the Intel build running translated on an Apple Silicon Mac; it is much slower than the native build.\n');
      }
      buildMenu();
      logPowerEvents();
      createWindow(); // Shows the loading page while the engine starts.
      setupAutoUpdates();
      enginePort = await pickEnginePort();
      routeToEngine();
      await startBackend();
      backendReady = true;
      mainWindow?.loadURL(APP_URL);
      settleSideBySide();
      refreshAiApps();
    } catch (err) {
      if (isQuitting) return; // Closed while it was starting: the engine was stopped on purpose.
      if (err.silent) {
        app.quit();
        return;
      }
      dialog.showErrorBox(
        'Dhvani could not start',
        `${err.message}\n\nDetails were written to:\n${logFile}`
      );
      app.quit();
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
