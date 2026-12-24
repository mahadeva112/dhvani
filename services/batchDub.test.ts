import test from 'node:test';
import assert from 'node:assert/strict';
import { batchSummary, clockText, dubCredits, dubShare, minutesText, plannedDubs, usualLimit, type Batch, type BatchDub, type BatchStore } from './batchDub.ts';

const dub = (patch: Partial<BatchDub>): BatchDub => ({ id: 'd', fileId: 'f1', language: 'Hindi', state: 'wait', progress: 0, count: null, voices: null, fit: null, flags: [], error: null, errorCode: null, failedAt: null, note: null, busy: null, folder: null, files: [], needsProject: false, projectId: null, ...patch });

test('estimates: credits by length, model and retakes; the usual limit is a little over', () => {
  assert.equal(dubCredits(60, { retake: false }), 1350);
  assert.equal(dubCredits(60, { retake: true, factor: 0.5 }), 743);
  assert.equal(dubCredits(0, { retake: true }), 0);
  assert.equal(usualLimit(0), 1000);
  assert.equal(usualLimit(10_000), 13_000);
});

test('times read as people say them', () => {
  assert.equal(minutesText(0.2), '1 min');
  assert.equal(minutesText(43), '45 min');
  assert.equal(minutesText(76), '1 h 15 min');
  assert.equal(minutesText(58), '1 h');
  assert.equal(clockText(760), '12:40');
  assert.equal(clockText(3725), '1:02:05');
});

test('a dub only ever goes forward through its steps', () => {
  const order = ['wait', 'translating', 'ask', 'queued', 'voicing', 'fitting', 'checking', 'writing', 'done'] as const;
  let last = -1;
  for (const state of order) {
    const from = dubShare({ state, progress: 0 });
    const to = dubShare({ state, progress: 1 });
    assert.ok(from >= last && to >= from && to <= 1, state);
    if (state !== 'ask') last = to;
  }
});

test('the batch in numbers leaves out what the user left out', () => {
  const flag = { key: '1', why: 'x', at: 0, from: 0, to: 1, dubFrom: 0, dubTo: 1, source: '', dub: '', read: null, ok: false };
  const batch = {
    lanes: 2,
    files: [{ id: 'f1', duration: 600 }],
    dubs: [dub({ state: 'done', flags: [flag, { ...flag, key: '2', ok: true }] }), dub({ state: 'voicing', progress: 0.5 }), dub({ state: 'skip' }), dub({ state: 'fail' })],
  } as unknown as Batch;
  const s = batchSummary(batch);
  assert.deepEqual([s.total, s.ready, s.failed, s.voicing, s.toHear], [3, 1, 1, 1, 1]);
  assert.ok(Math.abs(s.share - (1 + 0.5 + 1) / 3) < 1e-9);
  assert.ok(Math.abs(s.minutesLeft - (0.5 * 11) / 2) < 1e-9);
});

test('every ticked file and language is a dub, broken files are not', () => {
  const draft = (id: string, error: string | null = null) => ({ id, name: id, isVideo: true, path: id, duration: 60, coming: null, error });
  const store = { drafts: [draft('a'), draft('b'), draft('c', 'gone')], setup: { languages: ['Hindi', 'Tamil'] }, off: ['b:Tamil'] } as unknown as BatchStore;
  assert.deepEqual(plannedDubs(store).map((p) => `${p.draft.id}:${p.language}`), ['a:Hindi', 'a:Tamil', 'b:Hindi']);
});
