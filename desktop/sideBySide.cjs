const path = require('node:path');
const fs = require('node:fs');

/**
 * Side-by-side updates for the Windows install.
 *
 * The installer puts Dhvani in its own folder once (the "base" copy, the one the
 * shortcuts and the uninstaller belong to). After that, each update is unpacked
 * from the release's portable zip into a folder of its own,
 * `%LOCALAPPDATA%\DHVANI\versions\<version>`, while the app keeps running, so
 * nothing has to close and be replaced file by file. `state.json` beside those
 * folders says which copy is current; the base copy reads it first thing and
 * hands over to a newer one, and "Restart" only has to open the new copy.
 *
 *   state.json = {
 *     current:  { version, exe, tries, ok },  the copy every launch should run
 *     previous: { version, exe, since },      the one before it, for "Go back"
 *     skipped:  [version, ...]                versions the user went back from
 *   }
 *
 * Everything here works on plain paths and objects so it can be tested without
 * Electron; desktop/main.cjs supplies the paths.
 */

/** A copy that was opened this many times without ever finishing its start is passed over. */
const MAX_TRIES = 3;
/** How long the version before an update stays, so "Go back" has something to go back to. */
const KEEP_PREVIOUS_MS = 7 * 24 * 60 * 60 * 1000;
/** Written into a version folder last, once it is fully unpacked and checked. */
const READY_MARK = '.dhvani-ready';

const versionParts = (v) =>
  String(v || '')
    .replace(/^v/, '')
    .split(/[.-]/)
    .slice(0, 3)
    .map((n) => Number(n) || 0);

/** 1.2.10 is newer than 1.2.9. Pre-release suffixes are ignored. */
const isNewer = (candidate, current) => {
  const [a, b] = [versionParts(candidate), versionParts(current)];
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  const motion = v => /-motion\.(\d+)$/.exec(String(v));
  if(motion(candidate)&&motion(current))return Number(motion(candidate)[1])>Number(motion(current)[1]);
  return /-motion\.\d+$/.test(String(current)) && /^v?\d+\.\d+\.\d+$/.test(String(candidate));
};

/** Windows paths compare without regard to case or slashes. */
const samePath = (a, b) => Boolean(a && b) && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

const isInside = (child, parent) => {
  if (!child || !parent) return false;
  const rel = path.relative(path.resolve(parent).toLowerCase(), path.resolve(child).toLowerCase());
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
};

const stateFile = (root) => path.join(root, 'state.json');

const readState = (root) => {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(root), 'utf8'));
    return {
      current: raw?.current?.exe ? raw.current : null,
      previous: raw?.previous?.exe ? raw.previous : null,
      skipped: Array.isArray(raw?.skipped) ? raw.skipped.map(String) : [],
    };
  } catch {
    return { current: null, previous: null, skipped: [] };
  }
};

/** Written to a side file and renamed over, so a crash never leaves half a state behind. */
const writeState = (root, state) => {
  fs.mkdirSync(root, { recursive: true });
  const file = stateFile(root);
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(state, null, 2));
  fs.renameSync(temp, file);
};

const versionDir = (root, version) => path.join(root, String(version));
const versionExe = (root, version, exeName = 'DHVANI.exe') => path.join(versionDir(root, version), exeName);
const isReady = (root, version, exeName) =>
  fs.existsSync(path.join(versionDir(root, version), READY_MARK)) && fs.existsSync(versionExe(root, version, exeName));

/**
 * What a launch of `self` ({ version, exe }) should do: open another copy
 * (`{ handoff: target }`) or carry on itself. Pure: `exists` says whether a file is there.
 */
const planLaunch = (state, self, exists = fs.existsSync) => {
  const target = state.current;
  if (!target || samePath(target.exe, self.exe)) return { handoff: null, reason: 'this copy is current' };
  if (!isNewer(target.version, self.version)) {
    // An older copy is only ever current after "Go back", and then the base
    // copy is the one gone back to, so this is a stale pointer.
    return { handoff: null, reason: `current ${target.version} is not newer than ${self.version}` };
  }
  if (!exists(target.exe)) return { handoff: null, reason: `current ${target.version} is missing` };
  if (!target.ok && (target.tries || 0) >= MAX_TRIES) {
    return { handoff: null, reason: `current ${target.version} failed to start ${target.tries} times` };
  }
  return { handoff: target, reason: `opening ${target.version}` };
};

/** Counts one more try of the current copy, so one that never starts is given up on. */
const noteHandoff = (root, state) => {
  if (!state.current) return state;
  const next = { ...state, current: { ...state.current, tries: (state.current.tries || 0) + 1 } };
  writeState(root, next);
  return next;
};

/**
 * Takes back the try counted for `self` when it only stepped aside for a copy
 * already running (a click on the desktop icon while Dhvani is open). Without
 * this, three such clicks while an update waits would pass it over as broken.
 */
const forgetTry = (root, self) => {
  const state = readState(root);
  if (!state.current?.tries || state.current.ok || !samePath(state.current.exe, self.exe)) return state;
  const next = { ...state, current: { ...state.current, tries: state.current.tries - 1 } };
  writeState(root, next);
  return next;
};

/**
 * Called once a copy has started properly (its engine answered). Marks it good,
 * and settles the state when this copy is newer than what state.json says, which
 * happens after the full installer has put a newer version in the base folder.
 */
const noteStarted = (root, self, now = Date.now()) => {
  const state = readState(root);
  let next = state;
  if (state.current && samePath(state.current.exe, self.exe)) {
    if (state.current.ok && !state.current.tries) return state;
    next = { ...state, current: { ...state.current, ok: true, tries: 0 } };
  } else if (!state.current || isNewer(self.version, state.current.version)) {
    next = { current: { version: self.version, exe: self.exe, ok: true, tries: 0 }, previous: null, skipped: state.skipped };
  } else {
    return state; // Opened by hand from another folder: leave the pointer alone.
  }
  if (next.previous && !next.previous.since) next = { ...next, previous: { ...next.previous, since: now } };
  writeState(root, next);
  return next;
};

/** A freshly unpacked version becomes current; the copy running now is kept as "previous". */
const noteInstalled = (root, self, version, exe, now = Date.now()) => {
  const state = readState(root);
  const next = {
    current: { version, exe, ok: false, tries: 0 },
    previous: { version: self.version, exe: self.exe, since: now },
    skipped: state.skipped.filter((v) => v !== version),
  };
  writeState(root, next);
  return next;
};

/** "Go back": the previous copy is current again, and the version left is not offered again. */
const noteGoBack = (root) => {
  const state = readState(root);
  if (!state.previous) return null;
  const left = state.current?.version;
  const next = {
    current: { version: state.previous.version, exe: state.previous.exe, ok: true, tries: 0 },
    previous: null,
    skipped: left ? [...new Set([...state.skipped, String(left)])] : state.skipped,
  };
  writeState(root, next);
  return next;
};

/** The previous copy, while "Go back" can still reach it. */
const goBackTarget = (state, self, exists = fs.existsSync, now = Date.now()) => {
  const prev = state.previous;
  if (!prev || !state.current || !samePath(state.current.exe, self.exe)) return null;
  if (!exists(prev.exe)) return null;
  if (prev.since && now - prev.since > KEEP_PREVIOUS_MS) return null;
  return prev;
};

/**
 * Which entries of the versions folder can go: version folders that are neither
 * current, previous (while kept), nor the running copy, plus downloads and
 * half-unpacked folders that no running update is using. Pure over the names.
 */
const planCleanup = (names, root, state, self, now = Date.now(), busy = []) => {
  const keep = new Set();
  const keepDirOf = (exe) => {
    if (exe && isInside(exe, root)) keep.add(path.relative(root, exe).split(/[\\/]/)[0].toLowerCase());
  };
  keepDirOf(state.current?.exe);
  keepDirOf(self.exe);
  if (state.previous && !(state.previous.since && now - state.previous.since > KEEP_PREVIOUS_MS)) keepDirOf(state.previous.exe);
  for (const name of busy) keep.add(String(name).toLowerCase());
  return names.filter((name) => {
    const lower = name.toLowerCase();
    if (lower === 'state.json' || lower.endsWith('.json.tmp') || keep.has(lower)) return false;
    return /^\d+\.\d+\.\d+/.test(name); // version folders, <v>.tmp, <v>.zip, <v>.zip.part
  });
};

/** The previous copy is forgotten once it has been kept long enough. */
const expirePrevious = (root, state, now = Date.now()) => {
  if (!state.previous?.since || now - state.previous.since <= KEEP_PREVIOUS_MS) return state;
  const next = { ...state, previous: null };
  writeState(root, next);
  return next;
};

module.exports = {
  MAX_TRIES,
  KEEP_PREVIOUS_MS,
  READY_MARK,
  isNewer,
  samePath,
  isInside,
  readState,
  writeState,
  versionDir,
  versionExe,
  isReady,
  planLaunch,
  noteHandoff,
  forgetTry,
  noteStarted,
  noteInstalled,
  noteGoBack,
  goBackTarget,
  planCleanup,
  expirePrevious,
};
