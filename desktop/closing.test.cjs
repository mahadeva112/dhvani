const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createClosing } = require('./closing.cjs');

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
};
const deferred = () => {
  const d = {};
  d.promise = new Promise((resolve, reject) => Object.assign(d, { resolve, reject }));
  return d;
};

/**
 * Dhvani with Electron's own order of events: a quit says "before-quit", then
 * closes the windows, and says "will-quit" only when none is left; a window
 * that refuses to close calls the quit off. `happened` is what a user or the
 * engine would notice, in order.
 */
const dhvani = ({ busy = '', mac = false, whenSaved = async () => {}, busyWork } = {}) => {
  const d = { happened: [], windows: [], busy, asked: [], exited: false };
  const app = new EventEmitter();
  let quitting = false;
  const allClosed = () => {
    if (d.windows.length > 0) return;
    if (quitting) {
      app.emit('will-quit');
      d.exited = true;
    } else if (!mac) app.quit(); // main.cjs, on window-all-closed.
  };
  app.quit = () => {
    if (quitting) return;
    quitting = true;
    app.emit('before-quit');
    for (const win of [...d.windows]) win.close();
    allClosed();
  };
  d.app = app;
  d.closing = createClosing({
    app,
    busyWork: busyWork || (async () => d.busy),
    askToLeave: (win, text) => {
      d.happened.push(`asked: ${text}`);
      const answer = deferred();
      d.asked.push(answer);
      return answer.promise;
    },
    whenSaved: async () => {
      await whenSaved();
      d.happened.push('saved');
    },
    stop: () => d.happened.push('engine stopped'),
  });
  d.open = () => {
    const win = new EventEmitter();
    let gone = false;
    win.isDestroyed = () => gone;
    win.close = () => {
      if (gone) return;
      let prevented = false;
      win.emit('close', { preventDefault: () => (prevented = true) });
      if (prevented) {
        quitting = false;
        return;
      }
      gone = true;
      d.windows.splice(d.windows.indexOf(win), 1);
      d.happened.push('window closed');
      if (!quitting) allClosed();
    };
    d.windows.push(win);
    d.closing.watch(win);
    return win;
  };
  d.win = d.open();
  return d;
};

test('Exit while videos are being made stops nothing until the user agrees', async () => {
  const d = dhvani({ busy: '2 videos' });
  d.app.quit();
  await settle();
  assert.deepEqual(d.happened, ['asked: 2 videos']);
  d.asked[0].resolve(true);
  await settle();
  assert.deepEqual(d.happened, ['asked: 2 videos', 'saved', 'window closed', 'engine stopped']);
  assert.ok(d.exited);
});

test('a user who stays keeps everything running, and is asked again next time', async () => {
  const d = dhvani({ busy: '1 video' });
  d.app.quit();
  await settle();
  d.asked[0].resolve(false);
  await settle();
  assert.deepEqual(d.happened, ['asked: 1 video']);
  assert.equal(d.windows.length, 1);

  d.app.quit();
  await settle();
  assert.equal(d.asked.length, 2);
  d.asked[1].resolve(true);
  await settle();
  assert.equal(d.happened.at(-1), 'engine stopped');
  assert.ok(d.exited);
});

test('the engine answers until the saves are done, then the app quits', async () => {
  const saving = deferred();
  const d = dhvani({ whenSaved: () => saving.promise });
  d.app.quit();
  await settle();
  assert.deepEqual(d.happened, []);
  saving.resolve();
  await settle();
  assert.deepEqual(d.happened, ['saved', 'window closed', 'engine stopped']);
});

test("the window's X asks, saves and quits in the same order", async () => {
  const d = dhvani({ busy: '1 video' });
  d.win.close();
  await settle();
  assert.deepEqual(d.happened, ['asked: 1 video']);
  d.asked[0].resolve(true);
  await settle();
  assert.deepEqual(d.happened, ['asked: 1 video', 'saved', 'window closed', 'engine stopped']);
  assert.ok(d.exited);
});

test('closing again while the question is open does not ask twice', async () => {
  const d = dhvani({ busy: '1 video' });
  d.win.close();
  await settle();
  d.app.quit();
  d.win.close();
  await settle();
  assert.equal(d.asked.length, 1);
  assert.deepEqual(d.happened, ['asked: 1 video']);
});

test('a restart into an update has saved already: no question, and the engine stops last', async () => {
  const d = dhvani({ busy: '1 video' });
  d.closing.savesDone();
  d.app.quit();
  assert.deepEqual(d.happened, ['window closed', 'engine stopped']);
  assert.ok(d.exited);
});

test('macOS: closing the window keeps the app and its engine; a new window saves for itself', async () => {
  const d = dhvani({ mac: true });
  d.win.close();
  await settle();
  assert.deepEqual(d.happened, ['saved', 'window closed']);
  assert.ok(!d.exited);

  d.open();
  d.app.quit();
  await settle();
  assert.deepEqual(d.happened, ['saved', 'window closed', 'saved', 'window closed', 'engine stopped']);
  assert.ok(d.exited);
});

test('macOS: with no window open, quitting stops the engine at once', async () => {
  const d = dhvani({ mac: true });
  d.win.close();
  await settle();
  d.app.quit();
  assert.equal(d.happened.at(-1), 'engine stopped');
  assert.ok(d.exited);
});

test('macOS: after staying, closing the window closes only the window', async () => {
  const d = dhvani({ mac: true, busy: '1 video' });
  d.app.quit();
  await settle();
  d.asked[0].resolve(false);
  await settle();
  d.busy = '';
  d.win.close();
  await settle();
  assert.deepEqual(d.happened, ['asked: 1 video', 'saved', 'window closed']);
  assert.ok(!d.exited);
});

test('a question that could not be shown leaves Dhvani open, and closing asks again', async () => {
  const d = dhvani({ busy: '1 video' });
  d.app.quit();
  await settle();
  d.asked[0].reject(new Error('no box'));
  await settle();
  assert.deepEqual(d.happened, ['asked: 1 video']);
  d.win.close();
  await settle();
  assert.equal(d.asked.length, 2);
});

test('every desktop file main.cjs needs goes into the packaged app', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8');
  const packed = read('../electron-builder.yml');
  const needed = [...read('main.cjs').matchAll(/require\('\.\/([\w.]+)'\)/g)].map((m) => m[1]);
  assert.ok(needed.includes('closing.cjs'));
  for (const file of needed) assert.match(packed, new RegExp(`^\\s*- desktop/${file.replace(/\./g, '\\.')}\\s*$`, 'm'), `${file} is missing from electron-builder.yml`);
});
