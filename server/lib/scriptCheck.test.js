import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScriptCheckPrompt, checkScript, fixProblem } from './scriptCheck.js';

const LINES = [
  { id: '1', sourceText: 'Kalabhairava is revered as the master of time.', text: 'कालभैरव को समय के स्वामी के रूप में पूजा जाता है।', pauseAfter: 0.8 },
  { id: '2', sourceText: 'It also falls within Margazhi,', text: 'ये भी तमिल महीने मार्गज़ि', pauseAfter: 0.4 },
  { id: '3', sourceText: 'the sacred month.', text: 'में ही पड़ता है।', pauseAfter: 1 },
  { id: '4', sourceText: 'We rest.', text: 'हम आराम करते हैं।', pauseAfter: 0 },
];
/** A text model that gives these answers in turn, and keeps what it was asked. */
const model = (...answers) => {
  const prompts = [];
  const generate = async ({ contents }) => {
    prompts.push(contents.parts[0].text);
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return { response: { text: typeof answer === 'string' ? answer : JSON.stringify(answer) } };
  };
  return { generate, prompts };
};
const FIRST = {
  sentences: [
    { ids: ['1'], says: 'Kalabhairava is worshipped as the master of time.', problems: [{ kind: 'meaning', what: '"revered" is said as "worshipped"' }], lines: [{ id: '1', text: 'कालभैरव को समय का स्वामी माना जाता है।' }] },
    { ids: ['2', '3'], says: 'This too falls in the Tamil month Margazhi.', problems: [{ kind: 'pause', what: 'the stop is before "में"' }], lines: [{ id: '2', text: 'ये भी तमिल महीने मार्गज़ि में ही' }, { id: '3', text: 'पड़ता है।' }] },
    { ids: ['4'], says: 'We rest.', problems: [], lines: [] },
  ],
};

test('a fix is offered only when the second read finds it exact and natural', async () => {
  const { generate, prompts } = model(FIRST, { items: [{ id: '1', says: 'x', exact: false, natural: true }, { id: '2', says: 'x', exact: true, natural: true }] });
  const result = await checkScript({ lines: LINES, language: 'Hindi', sourceLanguage: 'English' }, { generate });
  assert.deepEqual(result.checked, ['1', '2', '3', '4']);
  assert.equal(result.unread, 0);
  assert.equal(result.findings.length, 2);
  assert.equal(result.findings[0].lines, null);
  assert.deepEqual(result.findings[1].lines, [{ id: '2', text: 'ये भी तमिल महीने मार्गज़ि में ही' }, { id: '3', text: 'पड़ता है।' }]);
  // The second read sees where the voice stops, and not that the line is a fix.
  assert.ok(prompts[1].includes('मार्गज़ि में ही / पड़ता है।'));
  assert.ok(!/fix|reviewer/i.test(prompts[1]));
});

test('a sentence the model passed over is not read, and an unreadable answer reads nothing', async () => {
  const part = await checkScript({ lines: LINES, language: 'Hindi' }, model({ sentences: [FIRST.sentences[2]] }));
  assert.deepEqual(part.checked, ['4']);
  assert.equal(part.unread, 3);
  const none = await checkScript({ lines: LINES, language: 'Hindi' }, model('sorry'));
  assert.deepEqual([none.checked, none.unread], [[], 4]);
});

test('rows given for context are never reported or counted', async () => {
  const lines = [{ ...LINES[0], context: true }, ...LINES.slice(1)];
  const result = await checkScript({ lines, language: 'Hindi' }, model(FIRST, { items: [] }));
  assert.deepEqual(result.checked, ['2', '3', '4']);
  assert.deepEqual(result.findings.map((f) => f.ids), [['2', '3']]);
});

test('when the second read fails, the problems stay and no fix is offered', async () => {
  const result = await checkScript({ lines: LINES, language: 'Hindi' }, model(FIRST, new Error('down')));
  assert.deepEqual(result.findings.map((f) => f.lines), [null, null]);
});

test('a "not" the dub does not show is pointed out to the model, which decides', async () => {
  const lines = [{ id: '1', sourceText: 'You are not the body.', text: 'आप शरीर हैं।' }, { id: '2', sourceText: 'You are not the mind.', text: 'आप मन नहीं हैं।' }];
  const { generate, prompts } = model({ sentences: [{ ids: ['1', '2'], says: 'fine', problems: [] }] });
  const result = await checkScript({ lines, language: 'Hindi', sourceLanguage: 'English' }, { generate });
  assert.equal(prompts[0].match(/"look":"not"/g).length, 1);
  assert.deepEqual(result.findings, []);
});

test('code turns away a fix that changes words for a pause, drops a tag or a chosen word, or runs long', () => {
  const rows = [{ id: '2', text: 'महीने मार्गज़ि', sourceText: '', pauseAfter: 0.5 }, { id: '3', text: 'में पड़ता है। [laughs]', sourceText: '', pauseAfter: 0 }];
  const why = (next, kinds, keep) => fixProblem({ rows, next: new Map(Object.entries(next)), kinds, language: 'Hindi', keep });
  assert.equal(why({ 2: 'महीने मार्गज़ि में', 3: 'पड़ता है। [laughs]' }, ['pause']), null);
  assert.equal(why({ 2: 'महीने मार्गज़ि में', 3: 'आता है। [laughs]' }, ['pause']), 'words changed');
  assert.equal(why({ 3: 'में आता है।' }, ['flow']), 'tags');
  assert.equal(why({ 2: 'महीने पौष' }, ['meaning'], ['मार्गज़ि']), 'a chosen word');
  assert.equal(why({ 2: 'महीने मार्गज़ि जो कि बहुत ही पवित्र और बड़ा माना जाने वाला महीना है और' }, ['meaning']), 'too long');
  assert.equal(why({ 3: '…' }, ['meaning']), 'empty line');
  assert.equal(why({}, ['flow']), 'unchanged');
});

test('the prompt names the dub language and where the speaker stops, for any language', () => {
  const prompt = buildScriptCheckPrompt({ lines: [{ id: '1', text: 'ക', sourceText: 'a', pauseAfter: 0.62 }, { id: '2', text: 'ഖ', sourceText: 'b', pauseAfter: 0.1 }], language: 'Malayalam', sourceLanguage: 'Tamil', keep: ['ഇഷ'] });
  assert.ok(prompt.includes('Malayalam dubbing editor') && prompt.includes('Tamil') && prompt.includes('"ഇഷ"'));
  assert.equal(prompt.match(/"pauseAfter":0\.6/g).length, 1);
});
