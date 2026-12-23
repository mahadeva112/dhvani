const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sbs = require('./sideBySide.cjs');

const tempRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-sbs-'));
const base = { version: '1.5.113', exe: 'C:\\Programs\\DHVANI\\DHVANI.exe' };
const always = () => true;

test('the base copy hands over to a newer current copy', () => {
  const v114 = { version: '1.5.114', exe: 'C:\\L\\versions\\1.5.114\\DHVANI.exe', tries: 0 };
  const plan = sbs.planLaunch({ current: v114, previous: null, skipped: [] }, base, always);
  assert.equal(plan.handoff, v114);
});

test('no hand-over to itself, to an older copy, to a missing copy, or to one that keeps failing', () => {
  const self = { current: { ...base, exe: base.exe.toUpperCase() } };
  assert.equal(sbs.planLaunch(self, base, always).handoff, null);
  const older = { current: { version: '1.5.112', exe: 'C:\\L\\versions\\1.5.112\\DHVANI.exe' } };
  assert.equal(sbs.planLaunch(older, base, always).handoff, null);
  const newer = { current: { version: '1.5.114', exe: 'C:\\L\\versions\\1.5.114\\DHVANI.exe' } };
  assert.equal(sbs.planLaunch(newer, base, () => false).handoff, null);
  const failing = { current: { ...newer.current, tries: sbs.MAX_TRIES, ok: false } };
  assert.equal(sbs.planLaunch(failing, base, always).handoff, null);
  // Once it has started properly, earlier tries no longer count.
  assert.ok(sbs.planLaunch({ current: { ...failing.current, ok: true } }, base, always).handoff);
});

test('install, start, go back and start again keep the pointer straight', () => {
  const root = tempRoot();
  const exe114 = sbs.versionExe(root, '1.5.114');
  sbs.noteStarted(root, base, 1000);
  assert.equal(sbs.readState(root).current.exe, base.exe);

  sbs.noteInstalled(root, base, '1.5.114', exe114, 2000);
  let state = sbs.readState(root);
  assert.equal(state.current.version, '1.5.114');
  assert.equal(state.current.ok, false);
  assert.deepEqual(state.previous, { version: base.version, exe: base.exe, since: 2000 });

  state = sbs.noteHandoff(root, state);
  assert.equal(sbs.readState(root).current.tries, 1);
  const v114 = { version: '1.5.114', exe: exe114 };
  sbs.noteStarted(root, v114, 3000);
  state = sbs.readState(root);
  assert.equal(state.current.ok, true);
  assert.equal(state.current.tries, 0);

  assert.equal(sbs.goBackTarget(state, v114, always, 4000).version, base.version);
  assert.equal(sbs.goBackTarget(state, base, always, 4000), null, 'only the current copy offers Go back');
  assert.equal(sbs.goBackTarget(state, v114, always, 2000 + sbs.KEEP_PREVIOUS_MS + 1), null);

  sbs.noteGoBack(root);
  state = sbs.readState(root);
  assert.equal(state.current.exe, base.exe);
  assert.equal(state.previous, null);
  assert.deepEqual(state.skipped, ['1.5.114']);
  assert.equal(sbs.planLaunch(state, base, always).handoff, null);

  // A later version installed over it clears the skip for that version only.
  sbs.noteInstalled(root, base, '1.5.114', exe114, 5000);
  assert.deepEqual(sbs.readState(root).skipped, []);
});

test('a newer full install in the base folder takes over from the versions folder', () => {
  const root = tempRoot();
  sbs.noteInstalled(root, { version: '1.5.113', exe: base.exe }, '1.5.114', sbs.versionExe(root, '1.5.114'), 1000);
  const newBase = { version: '1.5.120', exe: base.exe };
  assert.equal(sbs.planLaunch(sbs.readState(root), newBase, always).handoff, null);
  sbs.noteStarted(root, newBase, 2000);
  const state = sbs.readState(root);
  assert.equal(state.current.version, '1.5.120');
  assert.equal(state.previous, null);
});

test('cleanup keeps current, previous, the running copy and busy downloads', () => {
  const root = path.join(os.tmpdir(), 'dhvani-versions');
  const state = {
    current: { version: '1.5.115', exe: sbs.versionExe(root, '1.5.115') },
    previous: { version: '1.5.114', exe: sbs.versionExe(root, '1.5.114'), since: 1000 },
  };
  const names = ['state.json', '1.5.112', '1.5.113.tmp', '1.5.114', '1.5.115', '1.5.116.zip.part', 'notes.txt'];
  assert.deepEqual(sbs.planCleanup(names, root, state, { exe: base.exe }, 2000, ['1.5.116.zip.part']), ['1.5.112', '1.5.113.tmp']);
  // Past the keeping time the previous copy goes too.
  assert.deepEqual(
    sbs.planCleanup(names, root, state, { exe: base.exe }, 1000 + sbs.KEEP_PREVIOUS_MS + 1),
    ['1.5.112', '1.5.113.tmp', '1.5.114', '1.5.116.zip.part']
  );
});

test('versions compare by number', () => {
  assert.ok(sbs.isNewer('1.5.113', '1.5.112'));
  assert.ok(sbs.isNewer('v1.10.0', '1.9.99'));
  assert.ok(sbs.isNewer('1.6.8','1.6.8-motion.1'));
  assert.ok(!sbs.isNewer('1.6.8-motion.1','1.6.8'));
  assert.ok(!sbs.isNewer('1.5.112', '1.5.112'));
});

test('clicks on the desktop icon while Dhvani is open do not pass an update over', () => {
  const root = tempRoot();
  const v114 = { version: '1.5.114', exe: sbs.versionExe(root, '1.5.114') };
  sbs.noteInstalled(root, base, v114.version, v114.exe, 1000);
  for (let click = 0; click < sbs.MAX_TRIES + 2; click++) {
    // The base copy hands over, and the updated copy finds Dhvani already open.
    const plan = sbs.planLaunch(sbs.readState(root), base, always);
    assert.ok(plan.handoff, plan.reason);
    sbs.noteHandoff(root, sbs.readState(root));
    sbs.forgetTry(root, v114);
  }
  assert.equal(sbs.readState(root).current.tries, 0);
  // A start that really fails still counts, and another copy's click takes nothing back.
  sbs.noteHandoff(root, sbs.readState(root));
  sbs.forgetTry(root, base);
  assert.equal(sbs.readState(root).current.tries, 1);
});

test('an update never opened goes once a newer one takes its place; the running copy stays', () => {
  const root = tempRoot();
  const running = { version: '1.5.113', exe: sbs.versionExe(root, '1.5.113') };
  sbs.noteInstalled(root, running, '1.5.114', sbs.versionExe(root, '1.5.114'), 1000);
  sbs.noteInstalled(root, running, '1.5.115', sbs.versionExe(root, '1.5.115'), 2000);
  const state = sbs.readState(root);
  assert.equal(state.current.version, '1.5.115');
  assert.equal(state.previous.version, '1.5.113');
  assert.deepEqual(sbs.planCleanup(['1.5.113', '1.5.114', '1.5.115'], root, state, running, 3000), ['1.5.114']);
});
