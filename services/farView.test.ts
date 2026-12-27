import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leastPassage, nearness, passageIds, passageRuns, passageSeams, usualLine, type Span } from './farView.ts';

let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const talk = (n: number): Span[] => {
  let t = 0;
  return Array.from({ length: n }, () => {
    const from = t + 0.05 + rnd() * 1.4;
    t = from + 0.4 + rnd() * 9;
    return { from, to: t };
  });
};
const spansOf = (lines: Span[], ids: number[]) => {
  const out = new Map<number, Span>();
  lines.forEach((l, i) => {
    const s = out.get(ids[i]);
    out.set(ids[i], s ? { from: Math.min(s.from, l.from), to: Math.max(s.to, l.to) } : { ...l });
  });
  return [...out.values()];
};

test('from afar no passage is shorter than asked, and every line is in one', () => {
  const lines = talk(530);
  const seams = passageSeams(lines);
  for (const least of [3, 20, 72]) {
    const ids = passageIds(seams, least);
    assert.ok(ids.every((id) => Number.isInteger(id)));
    const passages = spansOf(lines, ids);
    assert.ok(passages.length > 1);
    assert.ok(passages.every((p) => p.to - p.from >= least), `least ${least}`);
  }
});

test('zooming in only opens seams: no passage ever crosses one that was there', () => {
  const lines = talk(200);
  const seams = passageSeams(lines);
  const open = (least: number) => new Set(passageIds(seams, least).flatMap((id, i, all) => (i > 0 && all[i - 1] !== id ? [i] : [])));
  let before = open(200);
  for (const least of [90, 40, 12, 4, 0]) {
    const now = open(least);
    for (const at of before) assert.ok(now.has(at), `seam ${at} at ${least}`);
    before = now;
  }
  assert.equal(before.size, lines.length - 1);
});

test('a short line joins the neighbour across the smaller pause', () => {
  const seams = passageSeams([{ from: 0, to: 10 }, { from: 10.2, to: 10.8 }, { from: 14, to: 24 }]);
  assert.deepEqual(passageIds(seams, 5), [0, 0, 1]);
});

test('lines out of order in the list keep their own places', () => {
  const ids = passageIds(passageSeams([{ from: 14, to: 24 }, { from: 0, to: 10 }]), 0);
  assert.deepEqual(ids, [1, 0]);
});

test('a gap wide enough to see stays open inside a passage, and so does a change of kind', () => {
  const items = [{ from: 0, to: 4, k: '' }, { from: 4.2, to: 8, k: '' }, { from: 32, to: 36, k: '' }, { from: 36.1, to: 40, k: 'muted' }];
  const runs = passageRuns(items, () => 0, 6, (i) => i.k);
  assert.deepEqual(runs.map((r) => [r.from, r.to]), [[0, 8], [32, 36], [36.1, 40]]);
});

test('a line inside a longer one does not shorten the run', () => {
  assert.deepEqual(passageRuns([{ from: 0, to: 9 }, { from: 2, to: 3 }], () => 0, 1).map((r) => r.to), [9]);
});

test('a whole hour is far, half a minute is near, and a short clip is never joined', () => {
  assert.equal(nearness(5, 3441, 1600), 0);
  assert.equal(nearness(5, 45, 1600), 1);
  assert.equal(nearness(5, 30, 900), 1);
  assert.equal(leastPassage(1, 45, 1600), 0);
  assert.equal(nearness(5, 100, 0), 1);
  assert.equal(usualLine([]), 5);
});

test('no lines, one line', () => {
  assert.deepEqual(passageIds(passageSeams([]), 10), []);
  assert.deepEqual(passageIds(passageSeams([{ from: 1, to: 2 }]), 10), [0]);
});
