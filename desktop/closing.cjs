/**
 * Closing Dhvani, in the right order: the user is asked while videos are being
 * made, the page finishes its saves, and only then is anything stopped.
 *
 * Exit, Ctrl+Q and Cmd+Q reach the app as `before-quit`, which Electron sends
 * before it closes any window, so before the user was asked. Nothing may stop
 * there. `will-quit` comes once every window has really gone, however the quit
 * began (the menu, the last window's X, a restart into an update), so that is
 * where `stop` runs. A user who stays finds everything still running.
 *
 * - `busyWork()` answers what closing would stop, as a sentence; '' for nothing.
 * - `askToLeave(win, busy)` asks the user; true to close anyway.
 * - `whenSaved()` settles once the page has finished its saves.
 * - `stop()` stops what the app started (the engine).
 */
const createClosing = ({ app, busyWork, askToLeave, whenSaved, stop }) => {
  /** The page has finished its saves for this close, so the window may go. */
  let saved = false;
  /** The whole app is to quit, not only its window: they differ on macOS. */
  let quitting = false;

  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('will-quit', () => stop());

  /** Every close of `win` asks and saves first. */
  const watch = (win) => {
    // A window opened again (macOS keeps the app running) waits for its own saves.
    saved = false;
    let underWay = false;
    win.on('close', async (event) => {
      if (saved) return;
      event.preventDefault();
      if (underWay) return;
      underWay = true;
      try {
        const busy = await busyWork();
        if (busy && !win.isDestroyed() && !(await askToLeave(win, busy))) {
          quitting = false;
          return;
        }
        await whenSaved();
        saved = true;
        if (quitting) app.quit();
        else if (!win.isDestroyed()) win.close();
      } catch {
        // It could not be asked: Dhvani stays open, and closing it again asks again.
        quitting = false;
      } finally {
        underWay = false;
      }
    });
  };

  return {
    watch,
    /** An update that waited for the saves itself: the window goes without asking again. */
    savesDone: () => {
      saved = true;
    },
  };
};

module.exports = { createClosing };
