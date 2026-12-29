import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceLines, dubLetterRate } from './lineBalance.ts';
import type { AudioSegment } from '../types';

const seg = (id: number, startTime: number, endTime: number, textTarget: string, textSource = `Source ${id}`, extra = {}) =>
  ({ id: String(id), startTime, endTime, textTarget, textSource, speaker: 'A', ...extra }) as unknown as AudioSegment;
const words = (segments: AudioSegment[], edits: { line: number; after: string }[]) => {
  const to = new Map(edits.map((e) => [e.line, e.after]));
  return segments.map((s, i) => to.get(i + 1) ?? s.textTarget ?? '').join(' ').split(/\s+/).filter(Boolean);
};

test('the end of a sentence left at the head of the next line goes back to its own', () => {
  const lines = [
    seg(1, 0, 3, 'सूर्य का पुनर्जन्म सूर्योदय पर', 'The sun is not reborn at sunrise.'),
    seg(2, 3.6, 7, 'नहीं होता। जब पहली किरणें दिखती हैं, तब तक', 'By the time the first rays appear,'),
    seg(3, 7.6, 10.6, 'प्रक्रिया शुरू हो चुकी होती है।', 'the process has begun.'),
  ];
  const { edits, brokenBefore, brokenAfter } = balanceLines(lines);
  assert.deepEqual(edits.map((e) => [e.line, e.after]), [
    [1, 'सूर्य का पुनर्जन्म सूर्योदय पर नहीं होता।'],
    [2, 'जब पहली किरणें दिखती हैं,'],
    [3, 'तब तक प्रक्रिया शुरू हो चुकी होती है।'],
  ]);
  assert.deepEqual([brokenBefore, brokenAfter], [1, 0]);
  assert.deepEqual(words(lines, edits), words(lines, []));
});

test('lines that already end their clause are left alone, and an end never moves onto a bare word', () => {
  const clean = [seg(1, 0, 2, 'पहला वाक्य यह है।'), seg(2, 2.5, 5, 'दूसरा वाक्य यह है।')];
  assert.deepEqual(balanceLines(clean).edits, []);
  const bare = [seg(1, 0, 2, 'एक दो तीन चार'), seg(2, 2.5, 5, 'पाँच छह सात आठ')];
  assert.deepEqual(balanceLines(bare).edits, []);
});

test('two sentences on a line stay where the original says two there', () => {
  const lines = [seg(1, 0, 3, 'यह एक है।', 'This is one.'), seg(2, 3.2, 7, 'नहीं। यह दो है।', 'No. This is two.')];
  assert.deepEqual(balanceLines(lines).edits, []);
});

test('words never cross a speaker, an empty line, a pause mark, a kept line or a place set by hand', () => {
  const broken = (extra: object, second = 'नहीं होता। जब किरणें दिखती हैं।') => [seg(1, 0, 3.4, 'सूर्य का पुनर्जन्म सूर्योदय पर'), seg(2, 4.2, 7.6, second, 'x', extra)];
  assert.ok(balanceLines(broken({})).edits.length > 0);
  assert.deepEqual(balanceLines(broken({ speaker: 'B' })).edits, []);
  assert.deepEqual(balanceLines(broken({ dubPlace: { start: 3 } })).edits, []);
  assert.deepEqual(balanceLines(broken({}, 'नहीं होता। ‖ जब किरणें दिखती हैं।')).edits, []);
  assert.deepEqual(balanceLines(broken({}), { keep: [2] }).edits, []);
  assert.deepEqual(balanceLines(broken({}), { from: 2 }).edits, []);
  const [a, b] = broken({});
  assert.deepEqual(balanceLines([a, seg(9, 3.5, 3.9, ''), b]).edits, []);
});

test('a line is not filled past its time, and words don\'t go far from where they are said', () => {
  const full = [seg(1, 0, 1, 'सूर्य का पुनर्जन्म सूर्योदय पर'), seg(2, 1.1, 6, 'बिल्कुल कभी किसी हाल में नहीं होता। जब किरणें दिखती हैं।')];
  assert.deepEqual(balanceLines(full, { rate: 12 }).edits, []);
  const far = [seg(1, 0, 3, 'सूर्य का पुनर्जन्म'), seg(2, 6.9, 15, 'नहीं होता बिल्कुल भी किसी हाल में। जब किरणें दिखती हैं।')];
  for (const edit of balanceLines(far, { rate: 30 }).edits) assert.fail(JSON.stringify(edit));
});

test('any script comes back word for word, no line emptied', () => {
  let n = 7;
  const random = () => ((n = (n * 16807) % 2147483647) / 2147483647);
  for (let round = 0; round < 60; round++) {
    let at = 0;
    const lines = Array.from({ length: 30 }, (_, i) => {
      const start = at + random();
      at = start + 1 + random() * 4;
      return seg(i, start, at, Array.from({ length: 1 + Math.floor(random() * 9) }, (_, k) => `w${i}x${k}${['', '', '', ',', '।', '.'][Math.floor(random() * 6)]}`).join(' '));
    });
    const { edits } = balanceLines(lines);
    assert.deepEqual(words(lines, edits), words(lines, []));
    assert.ok(edits.every((edit) => edit.after.trim()));
  }
});

test('a script much shorter than the original is not taken for a slow voice; a dub heard says the real speed', () => {
  const lines = [seg(1, 0, 2.4, 'सूर्य का पुनर्जन्म सूर्योदय पर', 'The sun is not reborn at sunrise.'), seg(2, 3.6, 7.7, 'नहीं होता। जब किरणें दिखती हैं,', 'By the time the first rays appear,')];
  assert.equal(balanceLines(lines).edits[0]?.after, 'सूर्य का पुनर्जन्म सूर्योदय पर नहीं होता।');
  assert.deepEqual(balanceLines(lines, { rate: 4 }).edits, []);
  const unit = { text: 'सूर्य का', read: 0.5, speech: 0.4 };
  assert.equal(dubLetterRate([unit, unit]), undefined);
  assert.equal(dubLetterRate(Array(6).fill(unit)), 8);
});

test('with the language known, a crowded line gives words up at the end of a phrase, never between an adjective and its noun', () => {
  const lines = [
    seg(1, 0, 2.3, 'तब तक दुआत के गहरे अंधकार में पुनर्जन्म की प्रक्रिया पहले ही', 'the process of regeneration has already'),
    seg(2, 3, 7.9, 'शुरू हो चुकी होती है।', 'begun to take place deep within the darkness of Duat.'),
  ];
  assert.deepEqual(balanceLines(lines, { rate: 9 }).edits, []);
  assert.deepEqual(balanceLines(lines, { rate: 9, language: 'Hindi' }).edits.map((e) => e.after), [
    'तब तक दुआत के गहरे अंधकार में',
    'पुनर्जन्म की प्रक्रिया पहले ही शुरू हो चुकी होती है।',
  ]);
});

test('no line that fits the voice is made too long, in any language', () => {
  const pool = 'में है की और एक सूर्य चाँद, ध्यान। করে থেকে আমার জন্য மற்றும் ஒரு'.split(' ');
  let n = 5;
  const random = () => ((n = (n * 16807) % 2147483647) / 2147483647);
  for (let round = 0; round < 80; round++) {
    let at = 0;
    const lines = Array.from({ length: 20 }, (_, i) => {
      const start = at + random();
      at = start + 0.6 + random() * 4;
      return seg(i, start, at, Array.from({ length: 1 + Math.floor(random() * 12) }, () => pool[Math.floor(random() * pool.length)]).join(' '));
    });
    const { edits } = balanceLines(lines, { rate: 9, language: ['Hindi', 'Bengali', 'Tamil'][round % 3] });
    assert.deepEqual(words(lines, edits), words(lines, []));
    const over = (text: string, s: AudioSegment) => Math.max(0, (text.match(/[\p{L}\p{N}]/gu) || []).length / 9 - (s.endTime - s.startTime + 0.3));
    for (const edit of edits) assert.ok(over(edit.after, lines[edit.line - 1]) <= over(edit.before, lines[edit.line - 1]) + 1e-6, JSON.stringify(edit));
  }
});
