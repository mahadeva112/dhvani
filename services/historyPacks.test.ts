import test from 'node:test';
import assert from 'node:assert/strict';
import { packHistory, unpackHistory, isPackedHistory, type KnownPacks, type PackedHistory } from './historyPacks.ts';
import { HISTORY_FIELDS, HISTORY_STEP_LIMIT, moveTo, recordProjectStep, startProjectHistory, stateAt, type HistoryState, type ProjectHistory } from './projectHistory.ts';

const LINES = 150;
const none = Object.fromEntries(HISTORY_FIELDS.map((field) => [field, null])) as unknown as HistoryState;
const first = {
  ...none,
  syncEpoch: 'a',
  segments: Array.from({ length: LINES }, (_, i) => ({ id: i + 1, textTarget: `पंक्ति ${i} `.repeat(12) })),
  syncBank: { sampleRate: 48000, lines: Array.from({ length: LINES }, (_, i) => ({ key: String(i + 1), length: 100 + i })) },
  syncBaseReport: { units: Array.from({ length: LINES }, (_, i) => ({ key: String(i + 1), text: 'x'.repeat(400) })) },
  syncEdits: {},
} as unknown as HistoryState;
const edited = (state: HistoryState, n: number) =>
  ({ ...state, syncEdits: { ...state.syncEdits, [(n % LINES) + 1]: { parts: [{ id: `p${n}`, start: n, note: 'e'.repeat(300) }] } } }) as unknown as HistoryState;

/** A project edited `count` times more, one step each. */
const edit = (history: ProjectHistory, state: HistoryState, from: number, count: number) => {
  for (let n = from; n < from + count; n++) {
    const next = edited(state, n);
    history = recordProjectStep(history, state, next, { label: `Edit ${n}`, now: n });
    state = next;
  }
  return { history, state };
};
/** As the storage does it: the record copied, its files the same files. */
const disk = (stored: PackedHistory): PackedHistory => structuredClone(stored);
const same = async (stored: PackedHistory, history: ProjectHistory) => {
  const back = await unpackHistory(disk(stored));
  assert.deepEqual(back.history, history);
  return back;
};
const files = (known: KnownPacks) => [...known.pool, ...known.steps].map((k) => k.pack.file);

test('a history comes back exactly, most of it in packs that the next save uses again', async () => {
  const a = edit(startProjectHistory(first), first, 0, 600);
  const one = packHistory(a.history);
  assert.ok(isPackedHistory(one.stored));
  assert.ok(one.stored.pool.packs.length > 0 && one.stored.steps.packs.length > 0);
  await same(one.stored, a.history);
  const b = edit(a.history, a.state, 600, 1);
  const two = packHistory(b.history, one.known);
  assert.deepEqual(files(two.known), files(one.known), 'one more edit writes no pack again');
  assert.ok(two.stored.steps.rest.length < 200, 'and only the newest steps are in the record');
  await same(two.stored, b.history);
});

test('read back, its packs are used again too', async () => {
  const a = edit(startProjectHistory(first), first, 0, 600);
  const back = await same(packHistory(a.history).stored, a.history);
  const next = packHistory(back.history, back.known);
  assert.deepEqual(files(next.known), files(back.known));
  await same(next.stored, a.history);
});

test('with the most steps there can be, the oldest go and the packs stay', async () => {
  let { history, state } = edit(startProjectHistory(first), first, 0, HISTORY_STEP_LIMIT);
  let packs = packHistory(history);
  let made = 0;
  for (let n = 0; n < 300; n++) {
    ({ history, state } = edit(history, state, HISTORY_STEP_LIMIT + n, 1));
    const before = new Set(files(packs.known));
    packs = packHistory(history, packs.known);
    made += files(packs.known).filter((file) => !before.has(file)).length;
    if (n % 60 === 0) await same(packs.stored, history);
  }
  assert.equal(history.steps.length, HISTORY_STEP_LIMIT);
  assert.ok(made < 40, `${made} packs written over 300 edits`);
  const back = await same(packs.stored, history);
  assert.deepEqual(stateAt(back.history).state.syncEdits, state.syncEdits);
});

test('an edit after undoing far back drops the packs of the steps undone', async () => {
  const a = edit(startProjectHistory(first), first, 0, 600);
  const one = packHistory(a.history);
  const at = moveTo(a.history, 200)!;
  await same(packHistory(at, one.known).stored, at);
  const was = { ...first, ...stateAt(at).state } as HistoryState;
  const b = edit(at, was, 5000, 1);
  assert.equal(b.history.steps.length, 202);
  await same(packHistory(b.history, one.known).stored, b.history);
});

test("what JSON cannot hold stays in the record: a clip's file, a number that is none", async () => {
  const clip = new Blob(['video']);
  const state = { ...first, videoInserts: [{ id: 'c', file: clip, level: Number.NaN }] } as unknown as HistoryState;
  const a = edit(startProjectHistory(state), state, 0, 600);
  const { stored } = packHistory(a.history);
  assert.ok(stored.pool.packs.some((pack) => pack.odd?.length));
  const back = await unpackHistory(stored);
  const inserts = stateAt(back.history, 0).state.videoInserts as unknown as { file: Blob; level: number }[];
  assert.equal(inserts[0].file, clip);
  assert.ok(Number.isNaN(inserts[0].level));
});

test('a short history has no packs, and a pack that is not whole is told', async () => {
  const a = edit(startProjectHistory(first), first, 0, 3);
  const { stored } = packHistory(a.history);
  assert.equal(stored.steps.packs.length, 0);
  await same(stored, a.history);
  const b = packHistory(edit(startProjectHistory(first), first, 0, 600).history).stored;
  const broken = { ...b, steps: { ...b.steps, packs: [{ ...b.steps.packs[0], file: new Blob(['[]']) }] } };
  await assert.rejects(unpackHistory(broken), /not whole/);
});
