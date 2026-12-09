import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TURBO_PAGES, turboDot, turboInEditor, turboLockedWhy, turboNextPage, turboPageOf, turboStepOf, type TurboState } from './turboMode.ts';

const state = (patch: Partial<TurboState>): TurboState => ({
  hasProject: true,
  transcribed: false,
  transcribing: false,
  scriptReady: false,
  synced: false,
  dubbing: false,
  canEditVideo: false,
  openUpTo: 1,
  ...patch,
});

test('the page on screen follows the step and the windows open', () => {
  assert.equal(turboPageOf(1, false, false, null), 'media');
  assert.equal(turboPageOf(1, false, false, 'voices'), 'voices');
  assert.equal(turboPageOf(2, false, false, 'voices'), 'script');
  assert.equal(turboPageOf(3, false, false, null), 'dub');
  assert.equal(turboPageOf(3, true, false, null), 'edit');
  assert.equal(turboPageOf(3, true, true, null), 'deliver');
  // Inside Video edit the left panel says the page: Media Pool, Script, or Effects (and none) for Edit.
  assert.equal(turboPageOf(3, true, false, null, 'media'), 'media');
  assert.equal(turboPageOf(3, true, false, null, 'script'), 'script');
  assert.equal(turboPageOf(3, true, false, null, 'effects'), 'edit');
  assert.equal(turboPageOf(3, true, false, null, null), 'edit');
  assert.equal(turboPageOf(3, true, true, null, 'script'), 'deliver');
  assert.equal(turboPageOf(3, true, false, null, 'voices'), 'voices');
  assert.equal(turboPageOf(3, true, false, null, 'dub'), 'dub');
});

test('every page moves into Video edit once the dub can be edited there', () => {
  assert.equal(turboInEditor('script', false), false);
  assert.equal(turboInEditor('voices', false), false);
  assert.equal(turboInEditor('dub', false), false);
  for (const page of ['media', 'script', 'voices', 'dub', 'edit', 'deliver'] as const) assert.equal(turboInEditor(page, true), true);
  assert.equal(turboInEditor('edit', false), true);
});

test('every page lives on one of Pro steps', () => {
  assert.deepEqual(TURBO_PAGES.map((p) => turboStepOf(p.page)), [1, 2, 1, 3, 3, 3]);
});

test('a page opens only once the work before it is done', () => {
  assert.equal(turboLockedWhy('media', state({ hasProject: false })), null);
  assert.match(turboLockedWhy('script', state({ hasProject: false }))!, /Add a file/);
  assert.match(turboLockedWhy('voices', state({})), /Transcribe/);
  assert.equal(turboLockedWhy('voices', state({ transcribed: true })), null);
  assert.equal(turboLockedWhy('script', state({ openUpTo: 2 })), null);
  assert.match(turboLockedWhy('dub', state({ openUpTo: 2 }))!, /script/);
  assert.match(turboLockedWhy('edit', state({ openUpTo: 3 }))!, /Dub & sync/);
  assert.match(turboLockedWhy('deliver', state({ openUpTo: 3, synced: true }))!, /video/);
  assert.equal(turboLockedWhy('edit', state({ openUpTo: 3, synced: true, canEditVideo: true })), null);
});

test('the dots say what is done and what runs', () => {
  assert.equal(turboDot('media', state({ transcribing: true })), 'run');
  assert.equal(turboDot('media', state({ transcribed: true })), 'done');
  assert.equal(turboDot('script', state({ scriptReady: true })), 'done');
  assert.equal(turboDot('dub', state({ dubbing: true, synced: true })), 'run');
  assert.equal(turboDot('dub', state({ synced: true })), 'done');
  assert.equal(turboDot('edit', state({ synced: true })), null);
});

test('Next walks the pages in order and stops at Deliver', () => {
  assert.equal(turboNextPage('media'), 'script');
  assert.equal(turboNextPage('edit'), 'deliver');
  assert.equal(turboNextPage('deliver'), null);
});
