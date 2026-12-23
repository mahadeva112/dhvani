/**
 * Keeps a waiting Windows update the newest one.
 *
 * An update is unpacked beside the running copy and then waits for a restart,
 * which can be days away. Without this, a version that came out meanwhile was
 * only found after that restart, and needed a second one. So while an update
 * waits, the release list is still looked at, a newer version is got ready
 * without a word, and it takes the waiting one's place. "Restart now" looks one
 * last time first.
 *
 * The rules:
 * - The waiting version stays usable until the newer one is completely ready. A
 *   failed look or download changes nothing.
 * - A restart never waits long for an answer from the server (`restartCheckMs`),
 *   and while it waits for a download the user can still open the version that
 *   is ready, or go on working.
 *
 * No Electron and no files here: desktop/main.cjs supplies the parts, so the
 * order of things can be tested.
 */

/** How long a restart waits to hear whether there is a newer version. */
const RESTART_CHECK_MS = 4000;

/**
 * @param {object} parts
 * @param {() => Promise<{version: string}|null>} parts.findLatest  the newest release this copy may be offered
 * @param {(a: string, b: string) => boolean} parts.isNewer
 * @param {() => string|null} parts.readyVersion  the version that waits for a restart
 * @param {(release: object, onStage: (s: object) => void) => Promise<string>} parts.prepare  gets it ready; answers its exe
 * @param {(release: object, exe: string) => void} parts.commit  makes it the version a restart opens
 * @param {() => void} parts.open  restarts into the version that is ready
 * @param {() => boolean} parts.leaving  this copy is already closing to open another one
 * @param {(patch: {newer?: object|null, restartAsked?: boolean}) => void} parts.onChange
 * @param {(line: string) => void} [parts.log]
 * @param {number} [parts.restartCheckMs]
 */
const createNewest = ({ findLatest, isNewer, readyVersion, prepare, commit, open, leaving, onChange, log = () => {}, restartCheckMs = RESTART_CHECK_MS }) => {
  /** The look under way: `found` answers a newer release or null, `done` whether it took the waiting one's place. */
  let job = null;
  /** Set while a restart that was asked for waits; takes 'open' or 'later'. */
  let choose = null;

  /** Looks for a version newer than the one that waits, and gets it ready. One at a time; never throws. */
  const refresh = () => {
    if (job) return job;
    const found = Promise.resolve()
      .then(findLatest)
      .then((latest) => (latest && isNewer(latest.version, readyVersion()) ? latest : null))
      .catch((err) => {
        log(`[update] could not look for a version newer than ${readyVersion()}: ${err?.message || err}\n`);
        return null;
      });
    const done = found
      .then(async (release) => {
        if (!release || leaving()) return false;
        const show = (stage) => onChange({ newer: { version: release.version, ...stage } });
        show({ stage: 'downloading', percent: 0 });
        const exe = await prepare(release, show);
        // The restart is already on its way into the version that was ready: that one must stay.
        if (leaving()) return false;
        const waited = readyVersion();
        commit(release, exe);
        log(`[update] ${release.version} takes the place of ${waited}, which was never opened\n`);
        return true;
      })
      .catch((err) => {
        log(`[update] a version newer than ${readyVersion()} could not be got ready: ${err?.message || err}\n`);
        return false;
      })
      .finally(() => {
        job = null;
        onChange({ newer: null });
      });
    job = { found, done };
    return job;
  };

  /** "Restart now": the newest version, or the one that is ready when that takes too long to find out. */
  const restart = async () => {
    if (choose) return;
    const choice = new Promise((resolve) => {
      choose = resolve;
    });
    onChange({ restartAsked: true });
    const current = refresh();
    let timer;
    const patience = new Promise((resolve) => {
      timer = setTimeout(() => resolve('open'), restartCheckMs);
    });
    let next = await Promise.race([current.found.then((release) => (release ? 'newer' : 'open')), patience, choice]);
    clearTimeout(timer);
    if (next === 'newer') next = await Promise.race([current.done.then(() => 'open'), choice]);
    choose = null;
    if (next === 'open') open();
    onChange({ restartAsked: false });
  };

  /** While a restart waits for a download: open what is ready ('open'), or go on working ('later'). */
  const decide = (choice) => choose?.(choice === 'open' ? 'open' : 'later');

  return { refresh, restart, decide };
};

module.exports = { createNewest, RESTART_CHECK_MS };
