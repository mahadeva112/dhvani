import test from 'node:test';
import assert from 'node:assert/strict';
import { allFindings, checkedLines, checkParts, chosenWords, openFindings, pauseFindings, runScriptCheck, withDismissed, withMovedWords } from './scriptCheck.ts';
import { runQa } from './qaService.ts';
import { qaForAi, scriptCheckForAi } from './appBridge.ts';

const seg = (id: number, start: number, end: number, source: string, target: string): any => ({ id, startTime: start, endTime: end, textSource: source, textTarget: target });
const SCRIPT = [
  seg(1, 0, 3, 'He is revered.', 'उनकी पूजा होती है।'),
  seg(2, 4, 7, 'It also falls within Margazhi,', 'ये भी तमिल महीने मार्गज़ि'),
  seg(3, 7.6, 10, 'the sacred month.', 'में ही पड़ता है।'),
  seg(4, 11, 13, 'We rest.', 'हम आराम करते हैं।'),
];
const edited = (list: any[], id: number, text: string) => list.map((s) => (s.id === id ? { ...s, textTarget: text } : s));
const answer = {
  checked: ['1', '2', '3', '4'],
  findings: [{ ids: ['1'], says: 'He is worshipped.', problems: [{ kind: 'meaning' as const, what: 'revered became worshipped' }], lines: [{ id: '1', text: 'उनका बहुत सम्मान है।' }] }],
  unread: 0,
};
const all = new Set(['1', '2', '3', '4']);
const read = () => runScriptCheck(SCRIPT, all, { language: 'Hindi', ask: async () => answer });

test('a line counts as checked only while it says what was read', async () => {
  const { check, lines } = await read();
  assert.equal(lines, 4);
  assert.equal(checkedLines(check, SCRIPT, 'Hindi').size, 4);
  const changed = checkedLines(check, edited(SCRIPT, 4, 'हम सोते हैं।'), 'Hindi');
  assert.deepEqual([...changed].sort(), ['1', '2', '3']);
  // The other way back: the words that were read are checked again.
  assert.equal(checkedLines(check, edited(edited(SCRIPT, 4, 'x'), 4, 'हम आराम करते हैं।'), 'Hindi').size, 4);
  // Another dub language was never read.
  assert.equal(checkedLines(check, SCRIPT, 'Bengali').size, 0);
});

test('taking the fix closes the finding and keeps the line checked; other words do not', async () => {
  const { check } = await read();
  assert.equal(openFindings(check, SCRIPT, 'Hindi').length, 1);
  const fixed = edited(SCRIPT, 1, 'उनका बहुत सम्मान है।');
  assert.equal(openFindings(check, fixed, 'Hindi').length, 0);
  assert.ok(checkedLines(check, fixed, 'Hindi').has('1'));
  const own = edited(SCRIPT, 1, 'वे बड़े हैं।');
  assert.equal(openFindings(check, own, 'Hindi').length, 0);
  assert.ok(!checkedLines(check, own, 'Hindi').has('1'));
});

test('"Looks right" holds for a finding and for a pause, until the words change', async () => {
  const { check } = await read();
  const [meaning, pause] = allFindings(check, SCRIPT, 'Hindi');
  assert.equal(pause.problems[0].kind, 'pause');
  const waved = withDismissed(withDismissed(check, meaning, 'Hindi'), pause, 'Hindi');
  assert.equal(allFindings(waved, SCRIPT, 'Hindi').length, 0);
  assert.equal(allFindings(waved, edited(SCRIPT, 2, 'ये भी पवित्र महीने मार्गज़ि'), 'Hindi').length, 1);
  assert.equal(allFindings(withDismissed(waved, pause, 'Hindi', false), SCRIPT, 'Hindi').length, 1);
});

test('a pause fix moves words and loses none', () => {
  const [found] = pauseFindings(SCRIPT, 'Hindi');
  assert.deepEqual(found.lines.map((l) => l.id), ['2', '3']);
  assert.equal(found.lines.map((l) => l.after).join(' '), found.lines.map((l) => l.before).join(' '));
});

test('words moved over a pause keep lines checked, there and back; a changed word does not', async () => {
  const { check } = await read();
  const [found] = pauseFindings(SCRIPT, 'Hindi');
  const moved = found.lines.reduce((list, l) => edited(list, Number(l.id), l.after as string), SCRIPT);
  assert.equal(checkedLines(check, moved, 'Hindi').size, 2);
  const kept = withMovedWords(check, SCRIPT, moved, 'Hindi');
  assert.equal(checkedLines(kept, moved, 'Hindi').size, 4);
  assert.equal(checkedLines(kept, SCRIPT, 'Hindi').size, 4);
  const other = edited(moved, 3, 'आता है।');
  assert.equal(withMovedWords(check, SCRIPT, other, 'Hindi'), check);
  // Lines nobody read are not read by moving their words.
  assert.equal(withMovedWords({ ...check, checked: {} }, SCRIPT, moved, 'Hindi')?.checked['2'], undefined);
});

test('parts hold whole sentences with context, and a part that fails keeps what was read', async () => {
  const long = Array.from({ length: 70 }, (_, i) => seg(i + 1, i * 3, i * 3 + 2.8, i % 2 ? 'end of it.' : 'the start', `पंक्ति ${i + 1}`));
  const parts = checkParts(long, new Set(long.map((s) => String(s.id))));
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 60));
  assert.equal(parts.flatMap((p) => p.filter((l) => !l.context)).length, 70);
  assert.ok(parts.every((p) => p.filter((l) => !l.context).at(-1)!.sourceText.endsWith('.')));
  // One line picked mid-sentence is read with the rest of its sentence only.
  assert.deepEqual(checkParts(long, new Set(['6']))[0].filter((l) => !l.context).map((l) => l.id), ['5', '6']);

  let calls = 0;
  let kept: any = null;
  await assert.rejects(
    runScriptCheck(long, new Set(long.map((s) => String(s.id))), {
      language: 'Hindi',
      onPart: (check) => (kept = check),
      ask: async (body: any) => {
        calls += 1;
        if (calls === 2) throw new Error('budget');
        return { checked: body.lines.filter((l: any) => !l.context).map((l: any) => l.id), findings: [], unread: 0 };
      },
    }),
    /budget/
  );
  assert.ok(checkedLines(kept, long, 'Hindi').size >= 20);
});

test('QA never calls an unread script right, and says which rule nobody checked', async () => {
  const before = runQa(SCRIPT, { language: 'Hindi' });
  const rule = (report: any, id: string) => report.rules.find((r: any) => r.id === id);
  assert.equal(rule(before, 'meaning').status, 'unchecked');
  assert.equal(rule(before, 'natural-flow').status, 'unchecked');
  assert.equal(rule(before, 'phrase-pauses').status, 'warn');
  assert.equal(before.uncheckedLines, 4);
  assert.equal(before.blockingCount, 0);
  assert.match(qaForAi({ id: 'p', segments: SCRIPT } as any, before).note, /4 line\(s\) have not been checked/);

  const { check } = await read();
  const after = runQa(SCRIPT, { language: 'Hindi', scriptCheck: check });
  assert.equal(rule(after, 'meaning').status, 'warn');
  assert.equal(rule(after, 'natural-flow').status, 'pass');
  assert.equal(after.uncheckedLines, 0);
});

test('a doubt the translation left is a meaning warning until the line is read again', async () => {
  const doubts = [{ id: 'd', cueIds: [4], problem: 'rest or sleep?' }] as any;
  const own = (report: any) => report.findings.filter((f: any) => f.ruleId === 'meaning' && f.cueNumber === 4).length;
  assert.equal(own(runQa(SCRIPT, { language: 'Hindi', doubts })), 1);
  assert.equal(own(runQa(SCRIPT, { language: 'Hindi', doubts, scriptCheck: (await read()).check })), 0);
});

test('an AI app gets line numbers and the fix by line', async () => {
  const { check } = await read();
  const given = scriptCheckForAi({ id: 'p', segments: SCRIPT } as any, allFindings(check, SCRIPT, 'Hindi'), 0);
  assert.deepEqual(given.findings[0].fix, [{ line: 1, text: 'उनका बहुत सम्मान है।' }]);
  assert.deepEqual(given.findings[1].lines, [2, 3]);
});

test('only the glossary words of this dub language are always right', () => {
  assert.deepEqual(chosenWords([{ source: 'Isha' }, { source: 'yoga', target: 'योग', language: 'Hindi' }, { source: 'yoga', target: 'যোগ', language: 'Bengali' }], 'Hindi'), ['Isha', 'योग']);
});
