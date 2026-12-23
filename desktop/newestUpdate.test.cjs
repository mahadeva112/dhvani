const test = require('node:test');
const assert = require('node:assert/strict');
const { createNewest } = require('./newestUpdate.cjs');
const { isNewer } = require('./sideBySide.cjs');

const deferred = () => {
  const d = {};
  d.promise = new Promise((resolve, reject) => Object.assign(d, { resolve, reject }));
  return d;
};
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** An app running 1.6.17 with 1.6.18 waiting for a restart; `latest` is what the release list answers. */
const app = ({ latest = '1.6.19', findLatest, prepare, restartCheckMs = 50 } = {}) => {
  const a = { ready: '1.6.18', opened: [], prepared: [], looks: 0, leaving: false, state: { newer: null, restartAsked: false }, log: [] };
  a.latest = latest;
  a.newest = createNewest({
    findLatest:
      findLatest ||
      (async () => {
        a.looks += 1;
        return a.latest && { version: a.latest };
      }),
    isNewer,
    readyVersion: () => a.ready,
    prepare: async (release, onStage) => {
      a.prepared.push(release.version);
      if (prepare) await prepare(release, onStage);
      return `C:\\versions\\${release.version}\\DHVANI.exe`;
    },
    commit: (release) => {
      a.ready = release.version;
    },
    open: () => {
      a.opened.push(a.ready);
      a.leaving = true;
    },
    leaving: () => a.leaving,
    onChange: (patch) => Object.assign(a.state, patch),
    log: (line) => a.log.push(line),
    restartCheckMs,
  });
  return a;
};

test('while an update waits, a newer version takes its place without a restart', async () => {
  const a = app();
  assert.equal(await a.newest.refresh().done, true);
  assert.equal(a.ready, '1.6.19');
  assert.deepEqual(a.opened, []);
  assert.deepEqual(a.state, { newer: null, restartAsked: false });
  // And again, for as long as the restart waits.
  a.latest = '1.6.20';
  await a.newest.refresh().done;
  assert.equal(a.ready, '1.6.20');
});

test('nothing newer, an older one or no release changes nothing', async () => {
  for (const latest of ['1.6.18', '1.6.17', null]) {
    const a = app({ latest });
    assert.equal(await a.newest.refresh().done, false);
    assert.equal(a.ready, '1.6.18');
    assert.deepEqual(a.prepared, []);
  }
});

test('one look at a time', async () => {
  const a = app();
  const [one, two] = [a.newest.refresh(), a.newest.refresh()];
  assert.equal(one, two);
  await one.done;
  assert.equal(a.looks, 1);
  assert.deepEqual(a.prepared, ['1.6.19']);
});

test('a failed look or download keeps the version that waits, and the next look tries again', async () => {
  let fail = true;
  const offline = app({
    findLatest: async () => {
      if (fail) throw new Error('fetch failed');
      return { version: '1.6.19' };
    },
  });
  assert.equal(await offline.newest.refresh().done, false);
  assert.equal(offline.ready, '1.6.18');
  fail = false;
  await offline.newest.refresh().done;
  assert.equal(offline.ready, '1.6.19');

  const cutShort = app({
    prepare: async () => {
      throw new Error('The download was cut short. Try again.');
    },
  });
  assert.equal(await cutShort.newest.refresh().done, false);
  assert.equal(cutShort.ready, '1.6.18');
  assert.equal(cutShort.state.newer, null);
});

test('Restart now opens the version that waits when it is the newest', async () => {
  const a = app({ latest: '1.6.18' });
  await a.newest.restart();
  assert.deepEqual(a.opened, ['1.6.18']);
  assert.equal(a.looks, 1);
  assert.equal(a.state.restartAsked, false);
});

test('Restart now gets a version that just came out first, then opens it: one restart', async () => {
  const download = deferred();
  const a = app({ prepare: () => download.promise });
  const restarting = a.newest.restart();
  await settle();
  assert.equal(a.state.restartAsked, true);
  assert.equal(a.state.newer.version, '1.6.19');
  assert.deepEqual(a.opened, []);
  download.resolve();
  await restarting;
  assert.deepEqual(a.opened, ['1.6.19']);
});

test('Restart now joins a download already under way', async () => {
  const download = deferred();
  const a = app({ prepare: () => download.promise });
  a.newest.refresh();
  await settle();
  const restarting = a.newest.restart();
  await a.newest.restart(); // A second click does nothing.
  download.resolve();
  await restarting;
  assert.equal(a.looks, 1);
  assert.deepEqual(a.opened, ['1.6.19']);
});

test('Restart now does not wait for a server that does not answer', async () => {
  const answer = deferred();
  const a = app({ findLatest: () => answer.promise, restartCheckMs: 10 });
  await a.newest.restart();
  assert.deepEqual(a.opened, ['1.6.18']);
  // The late answer must not swap the version this copy is already opening.
  const { done } = a.newest.refresh();
  answer.resolve({ version: '1.6.19' });
  assert.equal(await done, false);
  assert.equal(a.ready, '1.6.18');
  assert.deepEqual(a.prepared, []);
});

test('Restart now offline, or with a download that fails, still opens the version that waits', async () => {
  const offline = app({ findLatest: () => Promise.reject(new Error('fetch failed')) });
  await offline.newest.restart();
  assert.deepEqual(offline.opened, ['1.6.18']);
  const damaged = app({ prepare: () => Promise.reject(new Error('damaged')) });
  await damaged.newest.restart();
  assert.deepEqual(damaged.opened, ['1.6.18']);
});

test('"Open now" does not wait for the download, and the download then changes nothing', async () => {
  const download = deferred();
  const a = app({ prepare: () => download.promise });
  const restarting = a.newest.restart();
  await settle();
  const { done } = a.newest.refresh();
  a.newest.decide('open');
  await restarting;
  assert.deepEqual(a.opened, ['1.6.18']);
  download.resolve();
  assert.equal(await done, false);
  assert.equal(a.ready, '1.6.18');
});

test('"Keep working" drops the restart, and the download carries on', async () => {
  const download = deferred();
  const a = app({ prepare: () => download.promise });
  const restarting = a.newest.restart();
  await settle();
  const { done } = a.newest.refresh();
  a.newest.decide('later');
  await restarting;
  assert.equal(a.state.restartAsked, false);
  download.resolve();
  assert.equal(await done, true);
  assert.equal(a.ready, '1.6.19');
  assert.deepEqual(a.opened, []);
  // The next click opens it.
  await a.newest.restart();
  assert.deepEqual(a.opened, ['1.6.19']);
});
