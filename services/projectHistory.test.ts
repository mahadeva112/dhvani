import test from 'node:test';
import assert from 'node:assert/strict';
import { catchUpProject,
  isAiStep,
  isAt,
  describeProjectChange,
  epochsIn,
  fromReviewHistory,
  HISTORY_STEP_LIMIT,
  historyEntries,
  historyLabels,
  keepRecentSyncs,
  moveTo,
  recordProjectStep,
  fromStoredHistory,
  isStoredHistory,
  shareWithHistory,
  sourceAtStep,
  stateAt,
  undoFloor,
  toStoredHistory,
  type HistoryState,
} from './projectHistory.ts';
import type { AudioSegment } from '../types';
import type { SyncBank, SyncBankLine } from './syncEditModel.ts';
import type { SyncReport } from './syncService.ts';
import type { SyncTake } from './syncTakes.ts';

const cue = (id: string, text: string, extra: Partial<AudioSegment> = {}): AudioSegment =>
  ({ id, startTime: 0, endTime: 1, duration: 1, textSource: '', textTarget: text, ...extra }) as AudioSegment;

const line = (key: string, bankStart: number, hash = `h${key}`): SyncBankLine =>
  ({ key, speaker: 'Speaker', bankStart, length: 10, startSample: 0, lead: 0, speech: 0.5, gain: 1, hash, cuts: [], crossfade: 0, dropped: 0, locked: false }) as SyncBankLine;

const bankOf = (lines: SyncBankLine[], bankId = 'b1'): SyncBank => ({ bankId, sampleRate: 1000, float: false, lines, speakerGains: {} });

const reportOf = (keys: string[]): SyncReport => ({ tolerance: 0.15, units: keys.map((key) => ({ key, text: `t${key}` })), summary: { lines: keys.length } }) as unknown as SyncReport;

const take = (id: string, bankStart: number, extra: Partial<SyncTake> = {}): SyncTake => ({
  id,
  kind: id === 'sync' ? 'sync' : 'line',
  bankStart,
  length: 10,
  lead: 0,
  speech: 0.5,
  gain: 1,
  hash: id,
  cutOff: false,
  cuts: [],
  crossfade: 0,
  dropped: 0,
  text: 't1',
  ...extra,
});

const synced = (epoch: string, extra: Partial<HistoryState> = {}): HistoryState => ({
  segments: [cue('1', 'one'), cue('2', 'two')],
  syncEpoch: epoch,
  syncBank: bankOf([line('1', 0), line('2', 10)]),
  syncBaseReport: reportOf(['1', '2']),
  syncEdits: null,
  syncTakes: null,
  ...extra,
});

test('every change is a step: undo and redo put the script and the dub back exactly', () => {
  const s0 = synced('e1');
  const s1: HistoryState = { ...s0, syncTakes: { '1': { takes: [take('sync', 0), take('t1', 20)], active: 'sync' } } };
  const s2: HistoryState = { ...s1, syncTakes: { '1': { takes: s1.syncTakes!['1'].takes, active: 't1' } }, syncBank: bankOf([line('1', 20, 't1'), line('2', 10)], 'b2') };
  const s3: HistoryState = { ...s2, segments: [cue('1', 'one!'), s2.segments![1]] };
  let h = recordProjectStep(null, s0, s1, { label: 'New take of line 1' });
  h = recordProjectStep(h, s1, s2, { label: 'Line 1: Take 1 in the dub' });
  h = recordProjectStep(h, s2, s3, { label: 'Edit line 1' });
  assert.deepEqual(historyEntries(h).map((e) => e.label), ['Before your first change', 'New take of line 1', 'Line 1: Take 1 in the dub', 'Edit line 1']);
  assert.deepEqual(historyLabels(h), { undo: 'Edit line 1', redo: null });

  const back = moveTo(h, 1)!;
  const { state, scriptOnly } = stateAt(back);
  assert.equal(scriptOnly, false);
  assert.deepEqual(state.syncTakes, s1.syncTakes);
  assert.deepEqual(state.segments, s1.segments);
  // The bank is put back without its id: the app gives it the id the server holds its samples under.
  assert.deepEqual({ ...state.syncBank, bankId: 'b1' }, s1.syncBank);
  assert.equal(state.syncBank?.bankId, undefined);
  assert.deepEqual(historyLabels(back), { undo: 'New take of line 1', redo: 'Line 1: Take 1 in the dub' });
  assert.deepEqual(stateAt(moveTo(back, 3)!).state.segments, s3.segments);
  assert.equal(moveTo(h, 3), null, 'already there');
  assert.equal(moveTo(h, 9), null);
});

test('a new change after undo drops the steps undone; one the history missed becomes "Other changes"', () => {
  const s0 = synced('e1');
  const s1 = { ...s0, segments: [cue('1', 'a'), s0.segments![1]] };
  const s2 = { ...s0, segments: [cue('1', 'b'), s0.segments![1]] };
  let h = recordProjectStep(null, s0, s1, { label: 'Edit line 1' });
  h = moveTo(h, 0)!;
  h = recordProjectStep(h, s0, s2, { label: 'Edit line 1 again' });
  assert.deepEqual(historyEntries(h).map((e) => e.label), ['Before your first change', 'Edit line 1 again']);
  const elsewhere = { ...s2, syncEdits: { '2': { locked: true, parts: [] } } };
  const s3 = { ...elsewhere, syncMarkers: [] };
  h = recordProjectStep(h, elsewhere, s3, { label: 'Markers' });
  assert.deepEqual(historyEntries(h).map((e) => e.label), ['Before your first change', 'Edit line 1 again', 'Other changes', 'Markers']);
  assert.deepEqual(stateAt(h, 2).state.syncEdits, elsewhere.syncEdits);
});

test('changes with the same key close together are one step, apart they are two', () => {
  const s0 = synced('e1');
  const at = (text: string) => ({ ...s0, segments: [cue('1', text), s0.segments![1]] });
  let h = recordProjectStep(null, s0, at('o'), { label: 'Edit line 1', key: 'text:1', now: 1000 });
  h = recordProjectStep(h, at('o'), at('on'), { label: 'Edit line 1', key: 'text:1', now: 1500 });
  h = recordProjectStep(h, at('on'), at('one'), { label: 'Edit line 1', key: 'text:1', now: 5000 });
  assert.equal(h.steps.length, 3);
  assert.equal((stateAt(h, 1).state.segments![0] as AudioSegment).textTarget, 'on');
});

test('one long run of work is one step, however far apart its parts are; the next run is its own', () => {
  const s0 = synced('e1');
  const at = (text: string) => ({ ...s0, segments: [cue('1', text), s0.segments![1]] });
  let h = recordProjectStep(null, s0, at('a'), { label: 'Voice changer', key: 'run:1', now: 1000 });
  h = recordProjectStep(h, at('a'), at('b'), { label: 'Voice changer', key: 'run:1', now: 90_000 });
  assert.equal(h.steps.length, 2);
  h = recordProjectStep(h, at('b'), at('c'), { label: 'Voice changer', key: 'run:2', now: 90_100 });
  assert.equal(h.steps.length, 3);
});

test('a thousand steps keep the first one, and the pool holds each version once', () => {
  let state = synced('e1');
  let h = recordProjectStep(null, state, state, { label: 'nothing' });
  for (let n = 0; n < HISTORY_STEP_LIMIT + 20; n++) {
    const next = { ...state, segments: [cue('1', `v${n}`), state.segments![1]] };
    h = recordProjectStep(h, state, next, { label: `Edit ${n}` });
    state = next;
  }
  assert.equal(h.steps.length, HISTORY_STEP_LIMIT);
  assert.equal(h.steps[0].label, 'Before your first change');
  assert.equal(h.steps.at(-1)!.label, `Edit ${HISTORY_STEP_LIMIT + 19}`);
  // Two cues per step, but the second is the same cue every time: about one new value per step.
  assert.ok(h.pool.length < HISTORY_STEP_LIMIT * 1.5 + 300, `pool ${h.pool.length}`);
  assert.deepEqual(stateAt(h, 0).state.segments, synced('e1').segments);
});

test('the Syncs before the last three keep only their script', () => {
  let state = synced('e1');
  let h = recordProjectStep(null, state, { ...state, syncMarkers: [] }, { label: 'Markers' });
  state = { ...state, syncMarkers: [] };
  for (const epoch of ['e2', 'e3', 'e4', 'e5']) {
    const next = { ...synced(epoch), syncMarkers: [] };
    h = recordProjectStep(h, state, next, { label: 'Sync again' });
    state = next;
  }
  assert.deepEqual(epochsIn(h), ['e1', 'e2', 'e3', 'e4', 'e5']);
  const kept = keepRecentSyncs(h, 'e5');
  assert.deepEqual(kept.dropped, ['e1']);
  assert.deepEqual(epochsIn(kept.history), ['e2', 'e3', 'e4', 'e5']);
  const old = stateAt(kept.history, 0);
  assert.equal(old.scriptOnly, true);
  assert.deepEqual(old.state, { segments: synced('e1').segments });
  assert.equal(historyEntries(kept.history)[0].scriptOnly, true);
  assert.equal(keepRecentSyncs(kept.history, 'e5').dropped.length, 0);
});

test("a project with only Review's history keeps its steps as script steps", () => {
  const a = [cue('1', 'x'), cue('2', 'y')];
  const b = [cue('1', 'x2'), a[1]];
  const review = { pool: [...a, b[0]], steps: [{ cues: [0, 1], label: 'the AI translation', time: 1 }, { cues: [2, 1], label: 'Edit line 1', time: 2 }], at: 1 };
  const h = fromReviewHistory(review, synced('e1', { segments: b }));
  assert.deepEqual(historyEntries(h).map((e) => [e.label, e.scriptOnly]), [['the AI translation', true], ['Edit line 1', false]]);
  assert.deepEqual(stateAt(h, 0).state.segments, a);
  assert.equal(stateAt(h, 1).state.syncEpoch, 'e1');
});

test('a change is named by what it did', () => {
  const s0 = synced('e1');
  assert.equal(describeProjectChange(s0, { ...s0 }), null);
  assert.equal(describeProjectChange(s0, synced('e2'))?.label, 'Sync again');
  assert.equal(describeProjectChange({ ...s0, syncBank: null, syncEpoch: null }, s0)?.label, 'Sync');
  const listed = { ...s0, syncTakes: { '2': { takes: [take('sync', 10), take('t1', 30)], active: 'sync' } } };
  assert.equal(describeProjectChange(s0, listed)?.label, 'New take of line 2');
  const picked = { ...listed, syncTakes: { '2': { takes: listed.syncTakes['2'].takes, active: 't1' } } };
  assert.equal(describeProjectChange(listed, picked)?.label, 'Line 2: Take 1 in the dub');
  const voiced = { ...picked, syncTakes: { '2': { takes: [...picked.syncTakes['2'].takes, take('voice-1', 40, { voiceId: 'v' })], active: 'voice-1' } } };
  assert.equal(describeProjectChange(picked, voiced)?.label, 'Voice change on line 2');
  const placed = { ...s0, segments: [s0.segments![0], cue('2', 'two', { dubPlace: { start: 3 } as AudioSegment['dubPlace'] })] };
  assert.deepEqual(describeProjectChange(s0, placed), { label: 'Move line 2 on the dub lane', key: 'place:2' });
  assert.deepEqual(describeProjectChange(s0, { ...s0, segments: [cue('1', 'uno'), s0.segments![1]] }), { label: 'Edit line 1', key: 'text:1' });
  assert.equal(describeProjectChange(s0, { ...s0, syncLineSeeds: { '1': 5 } })?.label, 'Retake line 1 at the next Sync');
  assert.equal(describeProjectChange(s0, { ...s0, syncEdits: { '1': { locked: true, parts: [] } } })?.label, 'Audio edit');
  assert.deepEqual(describeProjectChange(s0, { ...s0, syncSpeakerLevels: { Speaker: -2 } }), { label: 'Speaker level', key: 'levels' });
});

test('a history written to disk and read back undoes the same, each step sharing the pieces it has in common with the one before', () => {
  // 150 cues: three pieces of refs.
  const cues = Array.from({ length: 150 }, (_, i) => cue(String(i + 1), `line ${i + 1}`));
  const s0 = synced('e1', { segments: cues });
  const s1: HistoryState = { ...s0, segments: cues.map((c, i) => (i === 100 ? { ...c, textTarget: 'changed' } : c)) };
  const s2: HistoryState = { ...s1, syncTakes: { '2': { takes: [take('sync', 10), take('t1', 20)], active: 't1' } } };
  let h = recordProjectStep(null, s0, s1, { label: 'Edit line 101' });
  h = recordProjectStep(h, s1, s2, { label: 'Take' });
  const stored = toStoredHistory(h);
  assert.ok(isStoredHistory(stored));
  assert.ok(!isStoredHistory(h));
  const [a, b, c] = stored.steps.map((step) => step.segments);
  assert.equal(a.length, 3);
  assert.ok(a[0] instanceof Int32Array);
  // Line 101 is in the second piece: only that piece is new.
  assert.equal(b[0], a[0]);
  assert.notEqual(b[1], a[1]);
  assert.equal(b[2], a[2]);
  assert.deepEqual(c, b);
  assert.equal(stored.steps[1].dub?.bank?.lines[0], stored.steps[0].dub?.bank?.lines[0]);
  // The takes changed at the last step only.
  const s3: HistoryState = { ...s2, segments: s2.segments.map((c, i) => (i === 0 ? { ...c, textTarget: 'first' } : c)) };
  const stored3 = toStoredHistory(recordProjectStep(h, s2, s3, { label: 'Edit line 1' }));
  assert.equal(stored3.steps[3].dub?.takes, stored3.steps[2].dub?.takes);
  assert.notEqual(stored3.steps[2].dub?.takes, stored3.steps[1].dub?.takes);
  // As IndexedDB copies it: a piece held by two steps is still one piece.
  const copy = structuredClone(stored);
  assert.equal(copy.steps[1].segments[0], copy.steps[0].segments[0]);
  const back = fromStoredHistory(copy);
  assert.deepEqual(back, h);
  for (let i = 0; i < h.steps.length; i++) assert.deepEqual(stateAt(back, i), stateAt(h, i));
  // A step is cut once: the next save reuses it.
  assert.equal(toStoredHistory(h).steps[0], stored.steps[0]);
});

test('read from a project file, the script and dub share their objects with the step the project is at again', () => {
  const s0 = synced('e1', { syncTakes: { '1': { takes: [take('sync', 0), take('t1', 20)], active: 't1' } }, syncEdits: { '2': { parts: [] } as never } });
  const s1: HistoryState = { ...s0, segments: [cue('1', 'one!'), s0.segments[1]] };
  const h = recordProjectStep(null, s0, s1, { label: 'Edit line 1' });
  // A .dhvani file is JSON: the script and the history come back as copies of each other.
  const read = { state: JSON.parse(JSON.stringify(s1)) as HistoryState, history: JSON.parse(JSON.stringify(h)) as typeof h };
  const shared = shareWithHistory(read.state, read.history);
  const at = stateAt(read.history).state;
  assert.equal(shared.segments![0], at.segments![0]);
  assert.equal(shared.segments![1], at.segments![1]);
  assert.equal(shared.syncBank!.lines[1], at.syncBank!.lines[1]);
  assert.equal(shared.syncBaseReport!.units[0], at.syncBaseReport!.units[0]);
  assert.equal(shared.syncTakes!['1'], at.syncTakes!['1']);
  assert.equal(shared.syncEdits!['2'], at.syncEdits!['2']);
  assert.deepEqual({ ...read.state, ...shared }, read.state);
  // A cue changed since the step (a change the history missed) keeps its own object.
  const changed = { ...read.state, segments: [cue('1', 'other'), read.state.segments[1]] };
  const some = shareWithHistory(changed, read.history);
  assert.equal(some.segments![0], changed.segments[0]);
  assert.equal(some.segments![1], at.segments![1]);
  // Already shared: nothing to change.
  assert.deepEqual(shareWithHistory({ ...read.state, ...shared }, read.history), {});
});

test('Video edit, the captions and the Cast are steps too, a slider drag on one text is one step', () => {
  const textA = { id: 'a', text: 'Hello', start: 0, end: 2 } as unknown as NonNullable<HistoryState['videoTexts']>[number];
  const s0 = synced('e1');
  const s1: HistoryState = { ...s0, videoTexts: [textA] };
  assert.equal(describeProjectChange(s0, s1)?.label, 'Add text');
  const s2: HistoryState = { ...s1, videoTexts: [{ ...textA, x: 0.5 }] };
  const s3: HistoryState = { ...s2, videoTexts: [{ ...textA, x: 0.7 }] };
  assert.deepEqual(describeProjectChange(s1, s2), { label: 'Text', key: 'text:a' });
  // In time, each trim and move is a step of its own.
  assert.deepEqual(describeProjectChange(s1, { ...s1, videoTexts: [{ ...textA, start: 0.5 }] }), { label: 'Text timing' });
  const s4: HistoryState = { ...s3, cast: { Speaker: { voiceId: 'v2' } } as unknown as HistoryState['cast'] };
  assert.equal(describeProjectChange(s3, s4)?.label, 'Cast');

  let h = recordProjectStep(null, s0, s1, { label: 'Add text', now: 0 });
  h = recordProjectStep(h, s1, s2, { label: 'Text', key: 'text:a', now: 10_000 });
  h = recordProjectStep(h, s2, s3, { label: 'Text', key: 'text:a', now: 10_200 });
  h = recordProjectStep(h, s3, s4, { label: 'Cast', key: 'cast', now: 20_000 });
  assert.deepEqual(historyEntries(h).map((e) => e.label), ['Before your first change', 'Add text', 'Text', 'Cast']);

  assert.deepEqual(stateAt(moveTo(h, 2)!).state.videoTexts, s3.videoTexts);
  assert.equal(stateAt(moveTo(h, 2)!).state.cast, undefined);
  assert.deepEqual(stateAt(moveTo(h, 1)!).state.videoTexts, [textA]);
  // Before the first text there were none: unset, not an empty list.
  assert.equal(stateAt(moveTo(h, 0)!).state.videoTexts, undefined);
  // On disk and back.
  const back = fromStoredHistory(toStoredHistory(h));
  assert.deepEqual(stateAt(moveTo(back, 1)!).state.videoTexts, [textA]);
});

test('a step from before Video edit took part leaves it as it is, and the project still counts as at that step', () => {
  const s0 = synced('e1');
  const s1: HistoryState = { ...s0, segments: [cue('1', 'one!'), s0.segments![1]] };
  let h = recordProjectStep(null, s0, s1, { label: 'Edit line 1' });
  // As a project saved by an older version: no step knows the Video edit fields.
  h = { ...h, steps: h.steps.map((step) => ({ ...step, dub: step.dub && (({ extra: _extra, ...dub }) => dub)(step.dub) })) };
  const withTexts: HistoryState = { ...s1, videoTexts: [{ id: 'a', text: 'Hi', start: 0, end: 1 }] as unknown as HistoryState['videoTexts'] };
  const { state } = stateAt(moveTo(h, 0)!);
  assert.equal('videoTexts' in state, false);
  // Texts made since don't make the old step "Other changes": redo stays.
  const h2 = recordProjectStep(h, withTexts, { ...withTexts, segments: s0.segments }, { label: 'Edit line 1' });
  assert.deepEqual(historyEntries(h2).map((e) => e.label), ['Before your first change', 'Edit line 1', 'Edit line 1']);
});

test('a step from before the end slide counts as where the project is, so the first undo undoes; going back to it leaves no slide', () => {
  const words = (text: string) => synced('e1', { segments: [cue('1', text)] });
  let history = recordProjectStep(null, words('one'), words('two'), { label: 'A' });
  history = recordProjectStep(history, words('two'), words('three'), { label: 'B' });
  const old = { ...history, steps: history.steps.map((s) => ({ ...s, dub: { ...s.dub!, extra: Object.fromEntries(Object.entries(s.dub!.extra!).filter(([field]) => field !== 'endSlide')) } })) } as typeof history;
  assert.equal(isAt(old, words('three')), true);
  assert.equal(catchUpProject(old, words('three')), old);
  // One put on since is a change, and a step back takes it off.
  const slide = { ...words('three'), endSlide: { on: { setId: 's' } } } as unknown as HistoryState;
  assert.equal(isAt(old, slide), false);
  const { state } = stateAt(old, 1);
  assert.ok('endSlide' in state && state.endSlide === undefined);
});

test('Undo stops at the first dub, and at the first script before there is a dub', () => {
  const blank: HistoryState = { segments: [cue('1', ''), cue('2', '')], syncEpoch: null, syncBank: null, syncBaseReport: null, syncEdits: null, syncTakes: null } as unknown as HistoryState;
  const translated: HistoryState = { ...blank, segments: [cue('1', 'एक'), cue('2', 'दो')] };
  const edited: HistoryState = { ...translated, segments: [cue('1', 'एक!'), cue('2', 'दो')] };
  const dubbed: HistoryState = { ...edited, syncEpoch: 'sync-1' };
  const moved: HistoryState = { ...dubbed, segments: [cue('1', 'एक!!'), cue('2', 'दो')] };
  let h = recordProjectStep(null, blank, translated, { label: 'Translate' });
  h = recordProjectStep(h, translated, edited, { label: 'Edit line 1' });
  // steps: 0 transcript alone, 1 translated, 2 edited
  assert.equal(undoFloor(h, false), 1);
  assert.equal(historyLabels(moveTo(h, 1)!, 1).undo, null);
  h = recordProjectStep(h, edited, dubbed, { label: 'Sync' });
  h = recordProjectStep(h, dubbed, moved, { label: 'Edit line 1' });
  // steps: 3 the dub, 4 edited after it
  assert.equal(undoFloor(h, true), 3);
  assert.equal(historyLabels(h, 3).undo, 'Edit line 1');
  assert.equal(historyLabels(moveTo(h, 3)!, 3).undo, null);
  // Redo is still there from the floor.
  assert.equal(historyLabels(moveTo(h, 3)!, 3).redo, 'Edit line 1');
});

test('undoing the first words of a waiting transcript leaves it waiting again, and Redo gives the script back', () => {
  const state = (texts: string[]): HistoryState => ({ segments: texts.map((text, i) => cue(String(i), text)) }) as HistoryState;
  const h = recordProjectStep(null, state(['', '']), state(['one', 'two']), { label: 'Claude: 2 lines', key: 'ai-1' });
  assert.equal(h.steps.length, 2);
  const undone = moveTo(h, 0)!;
  const back = sourceAtStep('custom', stateAt(undone).state.segments!, false);
  assert.equal(back, 'pending');
  assert.equal(sourceAtStep(back, stateAt(moveTo(undone, 1)!).state.segments!, false), 'custom');
});

test('a step changes where the script comes from only when the script itself goes or comes', () => {
  const words = [cue('1', 'one'), cue('2', '')];
  const none = [cue('1', ''), cue('2', '')];
  assert.equal(sourceAtStep('custom', words, false), 'custom');
  assert.equal(sourceAtStep('translated', words, false), 'translated');
  assert.equal(sourceAtStep('translated', none, false), 'translated');
  // The dub stays (only the script went back): the project is not sent back to the transcript.
  assert.equal(sourceAtStep('custom', none, true), 'custom');
  assert.equal(sourceAtStep(undefined, none, false), undefined);
  assert.equal(sourceAtStep('pending', none, false), 'pending');
});

test('a step an AI app made is known by its key, a long run of work too', () => {
  assert.deepEqual(['ai-voices-1', 'run:ai-voice-changer-1', 'run:voice-changer-1', 'auto-fix-1', '', undefined].map(isAiStep), [true, true, false, false, false, false]);
});

test('captions: each trim, cut and join is a step of its own, words typed one after another are one', () => {
  const at = (...cues: { start: number; end: number; text: string; placed?: boolean }[]) => ({ subtitleEdits: { 'target:synced': { cues, basis: '' } } }) as never;
  const [a, b] = [{ start: 0, end: 2, text: 'a' }, { start: 2, end: 4, text: 'b' }];
  assert.equal(describeProjectChange(at(a, b), at({ ...a, end: 1.5 }, b))?.key, undefined);
  assert.equal(describeProjectChange(at(a, b), at(a, { ...b, end: 3 }, { ...b, start: 3 }))?.key, undefined);
  assert.equal(describeProjectChange(at(a, b), at(a))?.key, undefined);
  assert.equal(describeProjectChange({ subtitleEdits: null } as never, at({ ...a, placed: true }, b))?.key, undefined);
  assert.equal(describeProjectChange(at(a, b), at({ ...a, text: 'ab' }, b))?.key, 'captions');
});
