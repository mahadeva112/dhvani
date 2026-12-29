import test from 'node:test';
import assert from 'node:assert/strict';
import { runBridgeLoop, accessRefusal, applyLineEdits, autoFixForAi, glossaryTermFrom, lineTagsForAi, linesOf, linesWithoutDub, projectSummary, qaForAi, scriptFromLineEdits, syncForAi, tagEdits, takesForAi } from './appBridge.ts';
import { expressionLineKey } from './expressionTags.ts';
import type { QaReport } from './qaService.ts';
import type { AutoFixOutcome } from './autoDirector.ts';
import type { AudioSegment, BatchJob } from '../types';

const seg = (n: number, dub: string, speaker = 'Speaker 1'): AudioSegment =>
  ({ id: `c${n}`, startTime: n * 2, endTime: n * 2 + 1.5, duration: 1.5, speaker, textSource: `line ${n}`, textTarget: dub, targetText: dub, words: [] }) as AudioSegment;

const segments = [seg(1, 'एक'), seg(2, 'दो'), seg(3, 'तीन', 'Speaker 2')];
const job = { id: 'p1', createdAt: 0, updatedAt: 0, file: { name: 'talk.mp4' }, language: 'Hindi', segments } as unknown as BatchJob;

test('access: off refuses all, look only refuses changes, edit allows all', () => {
  assert.match(accessRefusal('off', 'list_projects') || '', /turned off/);
  assert.equal(accessRefusal('read', 'read_lines'), null);
  assert.match(accessRefusal('read', 'edit_lines') || '', /only look/);
  assert.equal(accessRefusal('edit', 'edit_lines'), null);
  // Tools that only look unless given a change: Look only lets the reading through.
  assert.equal(accessRefusal('read', 'clips'), null);
  assert.match(accessRefusal('read', 'clips', { change: { op: 'delete', clipId: 'a' } }) || '', /only look/);
  assert.equal(accessRefusal('read', 'captions', { action: 'read' }), null);
  assert.match(accessRefusal('read', 'captions', { linked: false }) || '', /only look/);
  assert.match(accessRefusal('read', 'add_clip') || '', /only look/);
  assert.equal(accessRefusal('read', 'track_clips', { trackId: 'a' }), null);
  assert.match(accessRefusal('read', 'track_clips', { changes: [{ op: 'remove', clipId: 'a' }] }) || '', /only look/);
  assert.match(accessRefusal('read', 'track_clips', { add: [] }) || '', /only look/);
  assert.equal(accessRefusal('read', 'edit_text', { textId: 'a', change: {} }), null);
  assert.match(accessRefusal('read', 'edit_text', { textId: 'a', change: { size: 9 } }) || '', /only look/);
  for (const [tool, args] of [['v1_pieces', { action: 'read' }], ['story', {}], ['v1_effects', {}], ['sound', {}], ['grammar', { lines: [1] }], ['learned', { action: 'check' }], ['clickup', { action: 'comments' }], ['archive', {}]] as const)
    assert.equal(accessRefusal('read', tool, args), null, tool);
  for (const [tool, args] of [['v1_pieces', { action: 'move' }], ['story', { action: 'make' }], ['v1_effects', { clear: true }], ['sound', { set: {} }], ['grammar', { fixes: [] }], ['learned', { action: 'learn' }], ['clickup', { action: 'comment' }], ['archive', { action: 'save' }], ['voice_changer', { action: 'change' }], ['import_link', {}], ['rename_project', {}], ['fill_clip', {}], ['say_it', {}]] as const)
    assert.match(accessRefusal('read', tool, args) || '', /only look/, tool);
});

test('a project and its lines as the AI app reads them', () => {
  const summary = projectSummary(job, { open: true });
  assert.equal(summary.name, 'talk.mp4');
  assert.equal(summary.lines, 3);
  assert.deepEqual(summary.speakers, ['Speaker 1', 'Speaker 2']);
  assert.equal(summary.transcribing, false);
  const read = linesOf(job, 2);
  assert.equal(read.total, 3);
  assert.deepEqual(read.lines.map((l) => [l.line, l.dub]), [[2, 'दो'], [3, 'तीन']]);
  assert.deepEqual(linesOf(job, 1, 1).lines.map((l) => l.line), [1]);
});

test('edits change only the text asked for, and keep times and words', () => {
  const { segments: next, changes, skipped } = applyLineEdits(segments, [
    { line: 2, text: '  नया   दो ' },
    { line: 3, speaker: 'Speaker 1' },
  ]);
  assert.equal(next[1].textTarget, 'नया दो');
  assert.equal(next[1].targetText, 'नया दो');
  assert.equal(next[1].startTime, segments[1].startTime);
  assert.equal(next[2].speaker, 'Speaker 1');
  assert.equal(next[0], segments[0]);
  assert.deepEqual(changes.map((c) => [c.line, c.before, c.after]), [[2, 'दो', 'नया दो'], [3, 'तीन', 'तीन']]);
  assert.equal(skipped.length, 0);
  // The cues given are never changed in place.
  assert.equal(segments[1].textTarget, 'दो');
});

test('a missing line, an empty text, a repeat, no change and the line being typed in are left alone', () => {
  const { changes, skipped } = applyLineEdits(
    segments,
    [{ line: 9, text: 'x' }, { line: 1, text: '' }, { line: 2, text: 'दो' }, { line: 3, text: 'a' }, { line: 3, text: 'b' }, { line: 1, text: 'y' }],
    new Set(['c1'])
  );
  assert.deepEqual(changes.map((c) => c.line), [3]);
  assert.deepEqual(
    skipped.map((s) => s.line),
    [9, 1, 2, 3, 1]
  );
  assert.match(skipped[1].reason, /typing/);
  assert.match(skipped[4].reason, /twice/);
});

test('look only refuses undo', () => {
  assert.match(accessRefusal('read', 'undo') || '', /only look/);
  assert.equal(accessRefusal('read', 'sync_report'), null);
  assert.equal(accessRefusal('read', 'qa_report'), null);
});

const unit = (key: string, cueIds: string[], extra: Record<string, unknown> = {}) => ({
  key, index: 0, cueIds, text: `dub ${key}`, sourceText: `src ${key}`, srcStart: 1, srcEnd: 2, placedStart: 1, placedEnd: 2,
  offset: 0, overrun: null, inSync: true, silent: false, exceeded: false, exceededBy: 0, short: false, shortBy: 0, speech: 1,
  targetChars: null, suggestion: null, pauseTrimmed: 0, late: false, joinAfter: null, tightJoin: false, ...extra,
});
const summary = { lines: 3, inSync: 1, exceeded: 1, short: 0, late: 0, silent: 1, tightJoins: 0, medianError: 0.1, p90Error: 0.2, maxError: 0.4 };

test('the sync report names the lines that do not fit, by Review line number, and what to do', () => {
  const dubbed = {
    ...job,
    syncBank: { lines: [] },
    syncPendingLines: ['c1'],
    syncReport: {
      duration: 10, summary,
      units: [
        unit('c1', ['c1']),
        unit('c2', ['c2', 'c3'], { inSync: false, exceeded: true, exceededBy: 0.734, targetChars: 20, suggestion: 'छोटा' }),
        unit('c9', ['c9'], { silent: true, inSync: false, placedStart: null, placedEnd: null, offset: null }),
      ],
    },
  } as unknown as BatchJob;
  const report = syncForAi(dubbed);
  assert.deepEqual(report.lines.map((l) => l.lines), [[1], [2, 3], []]);
  assert.deepEqual(report.lines[0].problems, ['changed_since_dub']);
  assert.match(report.lines[0].action || '', /dub & sync/);
  assert.deepEqual(report.lines[1].problems, ['too_long']);
  assert.equal(report.lines[1].tooLongBy, 0.73);
  assert.equal(report.lines[1].suggestion, 'छोटा');
  assert.deepEqual(report.lines[2].problems, ['silent']);
  assert.equal(report.lines[2].action, 'retake');
  assert.equal(report.summary.changedSinceDub, 1);
  assert.equal(syncForAi(dubbed, { only: 'all', limit: 1 }).more, 2);
});

test('the sync report needs a dub', () => {
  assert.throws(() => syncForAi(job), /no dub yet/);
});

test('the QA report gives findings by line', () => {
  const finding = (line: number, ruleId: string, severity: string) => ({ id: `${ruleId}:c${line}`, ruleId, severity, segmentId: `c${line}`, cueNumber: line, startTime: 0, endTime: 1, title: 't', detail: 'd' });
  const qa = {
    generatedAt: 0, language: 'Hindi', cueCount: 3,
    rules: [{ id: 'translation-coverage', label: 'l', description: 'd', severity: 'block', status: 'block', findingCount: 1, detail: '1 line' }],
    findings: [finding(2, 'translation-coverage', 'block'), { ...finding(3, 'script-purity', 'warn'), match: 'hello', fix: { label: 'f', nextTarget: 'हेलो' } }],
    counts: { pass: 0, warn: 1, block: 1, skipped: 0 }, blockingCount: 1, warningCount: 1,
  } as unknown as QaReport;
  const report = qaForAi(job, qa);
  assert.deepEqual(report.findings.map((f) => [f.line, f.rule]), [[2, 'translation-coverage'], [3, 'script-purity']]);
  assert.equal(report.findings[1].fix, 'हेलो');
  assert.equal(report.blocking, 1);
  assert.match(report.note, /Blocking/);
  assert.equal(qaForAi(job, qa, 1).more, 1);
});

test('glossary terms are checked before they are added', () => {
  assert.deepEqual(glossaryTermFrom({ source: ' Dhvani ' }), { term: { source: 'Dhvani', policy: 'keep' } });
  assert.match((glossaryTermFrom({ source: '' }) as { error: string }).error, /source/);
  assert.match((glossaryTermFrom({ source: 'x', policy: 'prefer' }) as { error: string }).error, /target/);
  assert.match((glossaryTermFrom({ source: 'x', policy: 'odd' }) as { error: string }).error, /policy/);
  assert.deepEqual(glossaryTermFrom({ source: 'app', policy: 'prefer', target: 'ऐप', forbidden: ['अनुप्रयोग', ' '], language: 'Hindi' }), {
    term: { source: 'app', policy: 'prefer', target: 'ऐप', forbidden: ['अनुप्रयोग'], language: 'Hindi' },
  });
});

test('line tags keep the words and are saved as the user\'s own', () => {
  const { entries, changed, skipped } = tagEdits(job, 'Hindi', undefined, [
    { line: 1, tagged: '[calm] एक' },
    { line: 2, tagged: '[calm] दो तीन' },
    { line: 7, tagged: 'x' },
  ]);
  assert.deepEqual(changed, [{ line: 1, tagged: '[calm] एक' }]);
  assert.deepEqual(skipped.map((s) => s.line), [2, 7]);
  assert.match(skipped[0].reason, /words must stay/);
  const key = expressionLineKey('Hindi', segments[0]);
  assert.deepEqual(entries[key], { text: '[calm] एक', mine: true });
  const read = lineTagsForAi(job, 'Hindi', entries);
  assert.deepEqual(read.lines.map((l) => [l.line, l.tagged, l.byHand]), [[1, '[calm] एक', true], [2, null, false], [3, null, false]]);
  assert.ok(read.allowedTags.includes('calm'));
});

test('takes are listed by Review line number with how each fits', () => {
  const lineOf = (key: string, startSample: number) => ({ key, bankStart: 0, length: 48000, lead: 0, speech: 1, gain: 1, startSample, cuts: [], crossfade: 0, dropped: 0 });
  const dubbed = {
    ...job,
    syncBank: { sampleRate: 48000, lines: [lineOf('c1', 96000), lineOf('c2', 192000)] },
    syncBaseReport: { tolerance: 0.2, units: [unit('c1', ['c1'], { srcStart: 2, srcEnd: 3.5 }), unit('c2', ['c2', 'c3'], { srcStart: 4, srcEnd: 7.5 })] },
    syncTakes: {
      c2: {
        active: 'sync',
        takes: [
          { id: 'sync', kind: 'sync', speech: 3.4, cutOff: false, text: 'दो' },
          { id: 't2', kind: 'line', direction: 'faster', speech: 3.3, cutOff: true, text: 'दो' },
        ],
      },
    },
  } as unknown as BatchJob;
  const [found] = takesForAi(dubbed, [3]);
  assert.deepEqual(found.lines, [2, 3]);
  assert.equal(found.playing, 'sync');
  assert.deepEqual(found.takes.map((t) => [t.takeId, t.fit, t.playing]), [['sync', 'fits', true], ['t2', 'cut', false]]);
  assert.equal(found.takes[1].direction, 'faster');
  assert.equal(takesForAi(dubbed, [1])[0].takes.length, 1);
  assert.throws(() => takesForAi(dubbed, []), /line numbers/);
  assert.throws(() => takesForAi(job, [1]), /no dub yet/);
});

test('Auto-fix is told to an AI app by Review’s line numbers, with what is left and why', () => {
  const job = { id: 'p', segments: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] } as unknown as Parameters<typeof autoFixForAi>[0];
  assert.equal(autoFixForAi(job, null, null).ran, false);
  const outcome = {
    at: 1,
    lines: 3,
    inSyncBefore: 1,
    inSyncAfter: 2,
    badBefore: 2,
    changes: [{ key: 'b', cueIds: ['b'], text: 'x', kind: 'move', move: -0.2, before: 'late 0.30 s', after: 'fits' }],
    left: [{ key: 'c', cueIds: ['c'], text: 'y', reason: 'too_long', label: '+0.6 s over', why: 'It needs fewer words.', suggestion: 'z' }],
    log: [],
  } as unknown as AutoFixOutcome;
  const told = autoFixForAi(job, { outcome }, { lines: 1, least: 40, most: 80, ceiling: 1000 }) as Record<string, any>;
  assert.deepEqual(told.changed, [{ lines: [2], before: 'late 0.30 s', after: 'fits', moved: -0.2 }]);
  assert.deepEqual(told.leftForUser, [{ lines: [3], now: '+0.6 s over', reason: 'too_long', why: 'It needs fewer words.', syncSuggestion: 'z' }]);
  assert.match(told.note, /dhvani_app_auto_retake reads 1 of them again in the same words \(about 40-80 credits\)/);
  assert.equal(accessRefusal('read', 'auto_fix') !== null, true);
  assert.equal(accessRefusal('read', 'auto_fix_report'), null);
});

test('the first dub words on a waiting transcript make them the user\'s script; a speaker alone does not', () => {
  const waiting = [seg(1, ''), seg(2, ''), seg(3, '', 'Speaker 2')];
  const pending = { targetSource: 'pending' as const };

  const speaker = applyLineEdits(waiting, [{ line: 3, speaker: 'Speaker 1' }]);
  assert.equal(speaker.changes.length, 1);
  assert.equal(scriptFromLineEdits(pending, speaker.segments, speaker.changes), null);

  const some = applyLineEdits(waiting, [{ line: 1, text: 'एक' }, { line: 3, text: 'तीन' }]);
  const made = scriptFromLineEdits(pending, some.segments, some.changes);
  assert.equal(made?.targetSource, 'custom');
  assert.equal(made?.reviewHistory?.steps.length, 1);
  assert.equal(made?.reviewHistory?.steps[0].label, 'your pasted script');
  assert.deepEqual(made?.reviewHistory?.pool, some.segments);
  // Lines not written yet stay empty, and are named.
  assert.deepEqual(linesWithoutDub(some.segments), [2]);

  // A project with a script keeps where it came from.
  assert.equal(scriptFromLineEdits({ targetSource: 'translated' }, some.segments, some.changes), null);
  assert.equal(scriptFromLineEdits({ targetSource: 'custom' }, some.segments, some.changes), null);
  assert.equal(scriptFromLineEdits({}, some.segments, some.changes), null);
});

test('a command whose answer was turned away is answered again, never done twice', async () => {
  const g = globalThis as Record<string, any>;
  const kept = { window: g.window, document: g.document, fetch: g.fetch };
  const events = { addEventListener() {}, removeEventListener() {} };
  g.window = events;
  g.document = { ...events, hasFocus: () => false, visibilityState: 'visible' };
  const command = { id: 'c1', tool: 'v1_pieces', args: {}, client: 'Claude' };
  const replies: unknown[] = [];
  const stop = new AbortController();
  let asked = 0;
  g.fetch = async (url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (String(url).includes('/reply/')) {
      // The first answer is turned away, as a full request limit does.
      if (replies.push(JSON.parse(String(init?.body))) === 1) return json({ error: { message: 'Too many', code: 'local_rate_limited' } }, 429);
      return json({ taken: true });
    }
    // The backend hands the same command out again before it is done with it.
    if (++asked <= 2) return json(command);
    stop.abort();
    return json(null);
  };
  let runs = 0;
  try {
    await runBridgeLoop(async () => ({ runs: ++runs }), () => true, stop.signal);
  } finally {
    Object.assign(g, kept);
  }
  assert.equal(runs, 1);
  assert.equal(replies.length, 3);
  assert.deepEqual(replies[2], { ok: true, result: { runs: 1 } });
});

test('a loop stopped in the middle of a command still answers it, and says its window is gone', async () => {
  const g = globalThis as Record<string, any>;
  const kept = { window: g.window, document: g.document, fetch: g.fetch };
  const events = { addEventListener() {}, removeEventListener() {} };
  g.window = events;
  g.document = { ...events, hasFocus: () => false, visibilityState: 'visible' };
  const stop = new AbortController();
  const asked: string[] = [];
  g.fetch = async (url: string) => {
    asked.push(String(url).replace(/[?].*/, '').replace('/api/agent/app/', ''));
    const next = String(url).includes('/next');
    return new Response(JSON.stringify(next ? { id: 'c9', tool: 'v1_cut', args: {}, client: 'Claude' } : {}), { headers: { 'Content-Type': 'application/json' } });
  };
  try {
    await runBridgeLoop(async () => stop.abort(), () => true, stop.signal);
  } finally {
    Object.assign(g, kept);
  }
  assert.deepEqual(asked, ['next', 'gone', 'reply/c9']);
});
