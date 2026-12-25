import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { aiWork, wholeShare, chipRows, doingOf, NAMED, phaseOf, REST_MS, secondsLeft, madeBeforeUndo } from './aiWork.ts';

const read = (file: string) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const work = () => aiWork.get().works.p;
const change = (id: string, at = 1) => ({ id, kind: 'text', title: id, what: 'Added', at, end: at + 1, was: null, picture: true, parts: [], time: 0 }) as any;
const noLines = () => null;

beforeEach(() => aiWork.clear());

test('Never done while something it started still runs', () => {
  aiWork.begin('p', 'P', 'Claude', 'Starting the MP4');
  aiWork.taskStarted('p', 'making the MP4');
  aiWork.end('p');
  aiWork.finish('p', 'All done');
  assert.equal(phaseOf(work(), Date.now() + 10 * REST_MS), 'making');
  aiWork.taskShare('p', 0.83);
  assert.equal(work().task?.share, 0.83);
  aiWork.taskEnded('p', { result: { path: 'C:/x.mp4' } });
  assert.equal(work().task?.path, 'C:/x.mp4');
  assert.equal(phaseOf(work()), 'done');
});

test('Between calls it is still working; after a while it rests, and is not called done', () => {
  aiWork.begin('p', 'P', 'Claude', 'Adding a text');
  aiWork.end('p');
  assert.equal(phaseOf(work()), 'working');
  assert.equal(phaseOf(work(), Date.now() + REST_MS + 1), 'resting');
});

test('Looking does not hide what it is doing, nor bring a finished work back', () => {
  aiWork.begin('p', 'P', 'Claude', 'Adding a text');
  aiWork.end('p');
  aiWork.finish('p', 'Done');
  aiWork.begin('p', 'P', 'Claude', null);
  assert.equal(work().doing, null);
  assert.equal(phaseOf(work()), 'done');
});

test('A plan: one step at a time, one the user skipped stays out', () => {
  aiWork.begin('p', 'P', 'Claude', null);
  aiWork.plan('p', 'Fit it', [{ what: 'Move line 5', line: 5 }, { what: 'Add a title', at: 3 }, { what: 'Make the MP4' }], ({ line }) => (line === 5 ? { start: 20, end: 24 } : null));
  assert.deepEqual(work().steps.map((s) => [s.id, s.at, s.end]), [[1, 20, 24], [2, 3, 3], [3, null, null]]);
  aiWork.skip('p', 2);
  assert.equal(aiWork.step('p', 1, 'It runs into line 6').state, 'now');
  assert.equal(work().why, 'It runs into line 6');
  assert.equal(aiWork.step('p', 2, '').state, 'skipped');
  aiWork.step('p', 3, '');
  assert.deepEqual(work().steps.map((s) => s.state), ['done', 'skipped', 'now']);
  assert.throws(() => aiWork.step('p', 9, ''), /1 to 3/);
  assert.throws(() => aiWork.plan('p', '', [], noLines), /Give steps/);
});

test('A change where a step said it would be does that step', () => {
  aiWork.begin('p', 'P', 'Claude', null);
  aiWork.plan('p', '', [{ what: 'A title', at: 3, end: 5 }, { what: 'Another', at: 30 }], noLines);
  aiWork.changed('p', 'P', 'Claude', [change('t', 3.2)]);
  assert.deepEqual(work().steps.map((s) => s.state), ['done', 'todo']);
});

test('A question waits, is answered once, and is gone after Keep', () => {
  aiWork.begin('p', 'P', 'Claude', null);
  assert.throws(() => aiWork.ask('p', { text: 'Read it again?', choices: ['Yes'] }), /two or three/);
  const q = aiWork.ask('p', { text: 'Read it again?', choices: ['Read again', 'Leave it'] });
  assert.equal(phaseOf(work()), 'asking');
  assert.deepEqual(aiWork.answerTo('p', q.id), { state: 'waiting' });
  aiWork.answer('p', 'Leave it');
  assert.deepEqual(aiWork.answerTo('p', q.id), { state: 'answered', answer: 'Leave it' });
  aiWork.keep('p');
  assert.deepEqual(aiWork.answerTo('p', q.id), { state: 'gone' });
});

test('Keep while the MP4 is made keeps its line', () => {
  aiWork.begin('p', 'P', 'Claude', null);
  aiWork.changed('p', 'P', 'Claude', [change('t')]);
  aiWork.taskStarted('p', 'making the MP4');
  aiWork.keep('p');
  assert.equal(work().changes.length, 0);
  assert.equal(phaseOf(work()), 'making');
});

test('What the user did meanwhile is told once', () => {
  aiWork.begin('p', 'P', 'Claude', null);
  aiWork.userChanged('p', ['Line 5']);
  aiWork.userChanged('p', ['Line 5', 'Line 7']);
  assert.deepEqual(aiWork.takeUserDid('p'), ['Line 5', 'Line 7']);
  assert.deepEqual(aiWork.takeUserDid('p'), []);
});

test('Time left is told once there is enough to tell it from', () => {
  const task = { kind: 'making the MP4', state: 'running' as const, startedAt: 0, share: 0.5 };
  assert.equal(secondsLeft(task, 30_000), 30);
  assert.equal(secondsLeft({ ...task, share: 0.01 }, 30_000), null);
  assert.equal(secondsLeft({ ...task, share: null }, 30_000), null);
  aiWork.begin('p', 'P', 'Claude', null);
  aiWork.taskStarted('p', 'making the MP4');
  aiWork.taskEnded('p');
  assert.equal(madeBeforeUndo(work(), Date.now() + 5), true);
  assert.equal(madeBeforeUndo(work(), null), false);
});

test('Every command the window knows has words of its own', () => {
  const app = read('App.tsx').split('const runAiCommand = async')[1];
  const known = [...app.split('AI_MORE[tool]')[0].matchAll(/^ {6}case '(\w+)'/gm)].map((m) => m[1]);
  const more = [...read('services/agentMore.ts').split('export const AI_MORE')[1].matchAll(/^ {2}(\w+)[:,]/gm)].map((m) => m[1]).filter((n) => n !== 'm');
  assert.ok(known.length > 50 && more.length >= 21);
  assert.deepEqual([...known, ...more].filter((tool) => !NAMED.has(tool)), []);
  assert.equal(doingOf('add_text', { text: 'Inner peace' }), 'Adding a text “Inner peace”');
  assert.equal(doingOf('retake_lines', { lines: [4, 5] }), 'Reading lines again · lines 4, 5');
});

test('Chips keep apart in up to three rows, a short one with room for its name', () => {
  const rows = (starts: number[], seconds: number) => chipRows(starts.map((start) => ({ start, end: start + 0.1 })), seconds).map((c) => c.row);
  assert.deepEqual(rows([0, 10, 20], 60), [0, 0, 0]);
  assert.deepEqual(rows([0, 1, 2, 3], 60), [0, 1, 2, 0]);
  assert.deepEqual(rows([0, 1], 10), [0, 0]);
});

test('An MP4 goes from nothing to whole once, whatever it is on', () => {
  const run = [['captions', 0], ['captions', 1], ['upload', 0.5], ['encode', 0], ['encode', 0.5], ['encode', 1]].map(([p, n]) => wholeShare(p as string, n as number));
  assert.deepEqual([...run].sort((a, b) => a - b), run);
  assert.equal(run.at(-1), 1);
});
