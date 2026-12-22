import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStrictPrompt, codeIssues, readInventory, strictShorter } from './strictWording.js';

const TEXT = 'मैं कल सुबह दस बजे बाज़ार बिल्कुल भी नहीं जाऊँगा';
const LINE = 'मैं कल सुबह दस बजे बाज़ार बिल्कुल नहीं जाऊँगा';
const request = { text: TEXT, sourceText: 'I will not go to the market at ten tomorrow morning at all.', language: 'Hindi', targetChars: 46 };

/** Wordings (a list a try), meaning checks and inventories answered in order; every prompt kept. */
const model = ({ lines, checks = [], lists = [] }) => {
  const seen = { write: [], check: [], list: [] };
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    const kind = prompt.includes('"wordings"') ? 'write' : prompt.includes('FIRST version') ? 'list' : 'check';
    seen[kind].push(prompt);
    const answer = kind === 'write' ? lines.shift() : (kind === 'list' ? lists : checks).shift();
    return { response: { text: typeof answer === 'string' ? answer : JSON.stringify(kind === 'write' ? { wordings: answer ?? [] } : answer) } };
  };
  return { generate, seen };
};
const same = { backTranslation: 'I will not go at all.', sameMeaning: true, issues: [] };
const kept = { things: [{ thing: 'not going', kept: 'yes' }], added: [] };

test('a wording is returned only after both checks passed', async () => {
  const { generate, seen } = model({ lines: [[LINE]], checks: [same], lists: [kept] });
  assert.deepEqual(await strictShorter(request, { generate }), { line: LINE, backTranslation: 'I will not go at all.', reason: null });
  assert.equal(seen.check.length, 1);
  assert.equal(seen.list.length, 1);
});

test('either check alone can refuse it, and a refused wording never comes back', async () => {
  const lost = { things: [{ thing: 'at all', kept: 'no' }], added: [] };
  const a = model({ lines: [[LINE], [LINE]], checks: [same, same], lists: [lost, lost] });
  assert.deepEqual(await strictShorter(request, { generate: a.generate }), { line: null, backTranslation: null, reason: 'meaning' });
  assert.match(a.seen.write[1], /leaves out: at all/);
  const no = { ...same, sameMeaning: false, issues: ['weaker'] };
  const b = model({ lines: [[LINE], [LINE]], checks: [no, no], lists: [kept, kept] });
  assert.equal((await strictShorter(request, { generate: b.generate })).line, null);
});

test('several wordings are checked side by side and the closest one that passes is taken', async () => {
  const other = 'कल सुबह दस बजे मैं बाज़ार बिल्कुल नहीं जाऊँगा';
  const { generate, seen } = model({ lines: [[LINE, other]], checks: [{ ...same, sameMeaning: false, issues: ['weaker'] }, same], lists: [kept, kept] });
  assert.equal((await strictShorter(request, { generate })).line, other);
  assert.equal(seen.write.length, 1);
});

test('an unreadable check counts as a failure', async () => {
  const { generate } = model({ lines: [[LINE], []], checks: [same], lists: ['not json'] });
  assert.equal((await strictShorter(request, { generate })).line, null);
});

test('an empty list is taken as the answer, with no check asked for', async () => {
  const { generate, seen } = model({ lines: [[]] });
  assert.equal((await strictShorter(request, { generate })).reason, 'none');
  assert.equal(seen.write.length, 1);
  assert.equal(seen.check.length + seen.list.length, 0);
});

test('a line that would lose over a third of itself is not asked for at all', async () => {
  const { generate, seen } = model({ lines: [] });
  assert.equal((await strictShorter({ ...request, targetChars: 20 }, { generate })).reason, 'deep');
  assert.equal(seen.write.length, 0);
});

test('a wording that is not short enough is told so and never checked', async () => {
  const { generate, seen } = model({ lines: [[`${TEXT} जी`], []] });
  await strictShorter(request, { generate });
  assert.match(seen.write[1], /too long/);
  assert.equal(seen.check.length, 0);
});

test('a lost "not", number, term or question is caught in code', () => {
  const issues = (candidate, over = {}) => codeIssues({ ...request, candidate, ...over });
  assert.deepEqual(issues(LINE), []);
  assert.match(issues('मैं कल सुबह दस बजे बाज़ार जाऊँगा').join(), /not/);
  assert.match(issues('वे 5 हैं', { text: 'वे 12 हैं', sourceText: 'They are 12.' }).join(), /12/);
  assert.match(issues('ये ध्यान है', { text: 'ये ईशा ध्यान है', sourceText: 'This is Isha.', keep: ['ईशा'] }).join(), /ईशा/);
  assert.match(issues('ये सही है।', { text: 'क्या ये सही है?', sourceText: 'Is this right?' }).join(), /question/);
});

test('the inventory passes only with things listed, all kept and none added', () => {
  assert.equal(readInventory(kept).ok, true);
  assert.equal(readInventory({ things: [], added: [] }).ok, false);
  assert.equal(readInventory({ things: kept.things }).ok, false);
  assert.equal(readInventory({ things: kept.things, added: ['a reason'] }).ok, false);
  assert.equal(readInventory({ things: [{ thing: 'x', kept: 'changed' }], added: [] }).ok, false);
});

test('the prompt puts meaning before length and allows no answer', () => {
  const prompt = buildStrictPrompt(request);
  assert.match(prompt, /meaning comes before the length/);
  assert.match(prompt, /empty list/);
});
