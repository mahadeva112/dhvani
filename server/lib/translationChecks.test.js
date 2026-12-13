import test from 'node:test';
import assert from 'node:assert/strict';
import { sentenceEnding, cueIssues, issueScore, readFix, readMeaningIssues } from './translationChecks.js';
import { refineBatch } from '../providers/gemini/translation.js';
import { lineSyllables } from './syllables.js';

test('sentence ends are read in English and Indian scripts, and trailing off counts either way', () => {
  assert.equal(sentenceEnding('People think you need an investigation.'), 'end');
  assert.equal(sentenceEnding('Is that so?"'), 'end');
  assert.equal(sentenceEnding('তদন্ত চালানো দরকার!'), 'end');
  assert.equal(sentenceEnding('शासन में रही है।'), 'end');
  assert.equal(sentenceEnding('Human civilizations have been controlled'), 'open');
  assert.equal(sentenceEnding('and so...'), null);
  assert.equal(sentenceEnding('और फिर…'), null);
});

const cues = [
  { id: '1', text: 'Human civilizations have been controlled', syllables: 16 },
  { id: '2', text: 'and ruled by powerful men.', syllables: 10 },
];

test('a cue past its budget, a cue its words left, a sentence ended early and a run-on are each found', () => {
  const long = 'মানবসভ্যতা দীর্ঘদিন ধরে ক্ষমতাধর পুরুষদের শাসন ও নিয়ন্ত্রণে চলে এসেছে।';
  const issues = cueIssues(cues, new Map([['1', long], ['2', 'আর তাই চলেছে']]));
  assert.deepEqual(issues.map((i) => [i.id, i.kind]), [['1', 'long'], ['1', 'open'], ['2', 'short'], ['2', 'end']]);
  assert.equal(issues[0].syllables, lineSyllables(long));
  assert.equal(issues[0].target, 16);
});

test('a cue far under its budget is short only when it says less than its English', () => {
  const sized = [
    { id: '1', text: 'everything that previous generations only dreamt of,', syllables: 18 },
    { id: '2', text: 'Nowhere.', syllables: 8 },
  ];
  const issues = cueIssues(sized, new Map([['1', 'আজকের দিনেও'], ['2', 'কোথাও না।']]));
  assert.deepEqual(issues.map((i) => [i.id, i.kind]), [['1', 'short']], 'a short English line said slowly is not short');
  assert.equal(issues[0].target, 18);
  const whole = new Map([['1', 'আগের প্রজন্ম যা শুধু স্বপ্নে দেখেছিল, সেই সব'], ['2', 'কোথাও না।']]);
  assert.deepEqual(cueIssues(sized, whole), []);
  assert.ok(issueScore(sized, whole) < issueScore(sized, new Map([['1', 'আজকের দিনেও'], ['2', 'কোথাও না।']])));
});

test('a cue a syllable or two over is not sent back', () => {
  const issues = cueIssues([{ id: '1', text: 'Time is life.', syllables: 5 }], new Map([['1', 'সময়ই জীবন।']]));
  assert.deepEqual(issues, []);
});

test('a one-word cue is not judged for length, and sound notes are not counted', () => {
  const tiny = cueIssues([{ id: '4', text: 'situation.', syllables: 2 }], new Map([['4', 'পরিস্থিতিতে।']]));
  assert.deepEqual(tiny, []);
  const tagged = cueIssues([{ id: '1', text: '[laughs] or divorce.', syllables: 6 }], new Map([['1', '[laughs] কিংবা ডিভোর্সে।']]));
  assert.deepEqual(tagged, []);
});

test('the score falls when a fix brings cues closer to right', () => {
  const before = new Map([['1', 'মানবসভ্যতা দীর্ঘদিন ধরে ক্ষমতাধর পুরুষদের শাসন ও নিয়ন্ত্রণে চলে এসেছে।'], ['2', '']]);
  const after = new Map([['1', 'মানবসভ্যতা দীর্ঘদিন ক্ষমতাধর পুরুষদের'], ['2', 'শাসনে চলে এসেছে।']]);
  assert.ok(issueScore(cues, after) < issueScore(cues, before));
  assert.equal(issueScore(cues, after), 0);
});

test('fix and review answers keep only cues of the batch', () => {
  const fix = readFix({ translations: [{ id: '1', translatedText: ' a ' }, { id: '9', translatedText: 'b' }, { id: '2', translatedText: '' }] }, ['1', '2']);
  assert.deepEqual([...fix], [['1', 'a']]);
  const problems = readMeaningIssues({ issues: [{ ids: ['2', '7'], problem: 'negation lost' }, { ids: ['7'], problem: 'x' }, { ids: ['1'], problem: '' }] }, ['1', '2']);
  assert.deepEqual(problems, [{ ids: ['2'], problem: 'negation lost' }]);
  const sentences = readMeaningIssues({ sentences: [{ ids: ['1'], backTranslation: 'x', problem: '' }, { ids: ['2'], problem: 'None.' }, { ids: ['1', '2'], problem: '"controlled" is missing' }] }, ['1', '2']);
  assert.deepEqual(sentences, [{ ids: ['1', '2'], problem: '"controlled" is missing' }]);
  const words = readMeaningIssues(
    {
      sentences: [
        { ids: ['1'], problem: '', words: [{ english: 'beings', translatedAs: 'creatures', same: false }, { english: 'powerful', translatedAs: 'powerful', same: true }, { english: 'controlled', translatedAs: '', same: false }] },
        { ids: ['2'], problem: 'None', words: [{ english: 'men', translatedAs: 'men', same: true }] },
      ],
    },
    ['1', '2']
  );
  assert.deepEqual(words, [{ ids: ['1'], problem: '"beings" is said as "creatures"; "controlled" is missing' }]);
  const shaped = readMeaningIssues(
    {
      sentences: [
        { ids: ['1'], problem: '', englishShaped: '"which" part trails after the noun' },
        { ids: ['2'], problem: 'tense changed', englishShaped: 'None.' },
      ],
    },
    ['1', '2']
  );
  assert.deepEqual(shaped, [
    { ids: ['1'], problem: 'reads like English: "which" part trails after the noun' },
    { ids: ['2'], problem: 'tense changed' },
  ]);
});

test('refineBatch restores meaning first, then fits the length', async () => {
  const start = new Map([['1', 'মানবসভ্যতা দীর্ঘদিন ধরে ক্ষমতাধর পুরুষদের শাসন ও নিয়ন্ত্রণে চলে এসেছে।'], ['2', 'আর তাই।']]);
  const prompts = [];
  const answers = [
    { sentences: [{ ids: ['1', '2'], problem: '', words: [{ english: 'ruled', translatedAs: '', same: false }] }] },
    { translations: [{ id: '2', translatedText: 'শাসনে চলে এসেছে।' }] },
    { translations: [{ id: '1', translatedText: 'মানবসভ্যতা দীর্ঘদিন ক্ষমতাধর পুরুষদের' }] },
  ];
  const ask = async (prompt) => {
    prompts.push(prompt);
    return answers.shift();
  };
  const out = await refineBatch(cues, start, { targetLanguage: 'Bengali', ask });
  assert.equal(prompts.length, 4);
  assert.match(prompts[0], /strict reviewer/);
  assert.match(prompts[1], /"ruled" is missing/);
  assert.match(prompts[2], /id 1: \d+ syllables, the voice has time for about 16/);
  // The length fix changed a line, so the meaning is checked once more.
  assert.match(prompts[3], /strict reviewer/);
  assert.match(prompts[3], /মানবসভ্যতা দীর্ঘদিন ক্ষমতাধর পুরুষদের"/);
  assert.equal(out.meaningFixed, 1);
  assert.equal(out.lengthFixed, 1);
  assert.equal(out.lengthUndone, 0);
  assert.equal(out.translations.get('1'), 'মানবসভ্যতা দীর্ঘদিন ক্ষমতাধর পুরুষদের');
  assert.equal(out.translations.get('2'), 'শাসনে চলে এসেছে।');
});

test('a length fix that loses meaning is undone for its sentence, and only for the cues it changed', async () => {
  const twoSentences = [...cues, { id: '3', text: 'That is the story.', syllables: 6 }];
  const first = 'মানবসভ্যতা দীর্ঘদিন ধরে ক্ষমতাধর পুরুষদের নিয়ন্ত্রণ';
  const start = new Map([['1', first], ['2', 'আর শাসনে চলে এসেছে।'], ['3', 'এটাই গল্পটা, এটাই আসল গল্প।']]);
  const prompts = [];
  const answers = [
    { sentences: [] },
    // Fits the time by dropping "controlled" from the first sentence, and shortens the second.
    {
      translations: [
        { id: '1', translatedText: 'মানবসভ্যতা দীর্ঘদিন' },
        { id: '2', translatedText: 'পুরুষদের শাসনে।' },
        { id: '3', translatedText: 'এটাই গল্প।' },
      ],
    },
    {
      sentences: [
        { ids: ['1', '2'], problem: '', words: [{ english: 'controlled', translatedAs: '', same: false }] },
        { ids: ['3'], problem: '', englishShaped: 'word order follows English' },
      ],
    },
  ];
  const ask = async (prompt) => {
    prompts.push(prompt);
    return answers.shift();
  };
  const out = await refineBatch(twoSentences, start, { targetLanguage: 'Bengali', ask });
  // Meaning, one length pass (nothing is long after it), then meaning again.
  assert.equal(prompts.length, 3);
  assert.match(prompts[2], /strict reviewer/);
  assert.equal(out.lengthUndone, 2);
  // Both changed cues of the sentence that lost "controlled" are back as before the length fix.
  assert.equal(out.translations.get('1'), first);
  assert.equal(out.translations.get('2'), 'আর শাসনে চলে এসেছে।');
  // Reading like English is not lost meaning: that shortening stays.
  assert.equal(out.translations.get('3'), 'এটাই গল্প।');
});

test('a meaning recheck that fails keeps the length fix', async () => {
  const start = new Map([['1', 'মানবসভ্যতা দীর্ঘদিন ধরে ক্ষমতাধর পুরুষদের শাসন ও নিয়ন্ত্রণে'], ['2', 'চলে এসেছে।']]);
  const answers = [{ sentences: [] }, { translations: [{ id: '1', translatedText: 'মানবসভ্যতা ক্ষমতাধর পুরুষদের শাসনে' }] }];
  let calls = 0;
  const ask = async () => {
    calls += 1;
    if (!answers.length) throw new Error('unreachable');
    return answers.shift();
  };
  const out = await refineBatch(cues, start, { targetLanguage: 'Bengali', ask });
  assert.equal(calls, 3);
  assert.equal(out.lengthUndone, 0);
  assert.equal(out.translations.get('1'), 'মানবসভ্যতা ক্ষমতাধর পুরুষদের শাসনে');
});

test('refineBatch survives a failing meaning check and drops length fixes that make things worse', async () => {
  const start = new Map([['1', 'মানবসভ্যতা দীর্ঘদিন ধরে ক্ষমতাধর পুরুষদের শাসন ও নিয়ন্ত্রণে চলে এসেছে।'], ['2', 'শাসনে।']]);
  let call = 0;
  const ask = async () => {
    call += 1;
    if (call === 1) throw new Error('unreachable');
    return { translations: [{ id: '1', translatedText: 'মানবসভ্যতা দীর্ঘদিন ধরে অনেক অনেক ক্ষমতাধর পুরুষদের শাসন ও নিয়ন্ত্রণে চলে এসেছে।' }] };
  };
  const out = await refineBatch(cues, start, { targetLanguage: 'Bengali', ask });
  // The meaning check, then two length passes: the cue is still long after the first.
  assert.equal(call, 3);
  assert.equal(out.lengthFixed, 0);
  assert.equal(out.meaningFixed, 0);
  assert.deepEqual([...out.translations], [...start]);
});

test('the bookish words a review hears are kept only when the line has them and nothing else reports them', async () => {
  const { readRegisterIssues } = await import('./translationChecks.js');
  const cues = [{ id: 'a', text: 'You need a mantra.' }, { id: 'b', text: 'That is all.' }];
  const lines = new Map([['a', 'আপনার একটা মন্ত্র আবশ্যক।'], ['b', 'এইটুকুই, তাহার বেশি না।']]);
  const parsed = {
    sentences: [
      { ids: ['a'], bookish: [{ word: 'আবশ্যক', say: 'লাগে' }, { word: 'উপলব্ধি', say: 'বোঝা' }, { word: 'মন্ত্র', say: 'মন্ত্র' }] },
      { ids: ['b'], bookish: [{ word: 'তাহার', say: 'তার' }] },
    ],
  };
  const found = readRegisterIssues(parsed, cues, lines, 'Bengali', { skip: new Set(['b|তাহার']) });
  assert.deepEqual(found.map((i) => [i.id, i.said, i.say, i.kind]), [['a', 'আবশ্যক', 'লাগে', 'bookish']]);
  // A key term the talk chose is left alone.
  assert.equal(readRegisterIssues(parsed, cues, lines, 'Bengali', { terms: [{ english: 'need', translated: 'আবশ্যক' }], skip: new Set(['b|তাহার']) }).length, 0);
});

test('a "not" the line lost is found in code, and only in languages the check knows', async () => {
  const { lostNegation, lineNegates, meaningLosses, losesMeaning, readFixOptions } = await import('./translationChecks.js');
  assert.equal(lostNegation('I do not know this.', 'मुझे यह पता है।', 'Hindi'), true);
  assert.equal(lostNegation('I do not know this.', 'मुझे यह नहीं पता।', 'Hindi'), false);
  assert.equal(lostNegation('He never came back.', 'সে আর ফিরে আসেনি।', 'Bengali'), false, 'Bengali -নি on the verb counts');
  assert.equal(lostNegation('It does not move.', 'അത് അനങ്ങുന്നില്ല.', 'Malayalam'), false, 'Malayalam -ില്ല counts');
  assert.equal(lostNegation('No matter what, go on.', 'যা-ই হোক, এগিয়ে যাও।', 'Bengali'), false, '"no matter" is no negation');
  assert.equal(lostNegation('It is nothing but fear.', 'यह बस डर है।', 'Hindi'), false, '"nothing but" means "only"');
  assert.equal(lineNegates('అది కదలదు.', 'Telugu'), null, 'a language the check does not know is never flagged');
  assert.equal(lostNegation('It does not move.', 'అది కదులుతుంది.', 'Telugu'), false);

  const first = { sentences: [{ ids: ['n-1'], words: [{ english: 'have', translatedAs: 'feel', same: false }] }] };
  const second = { sentences: [{ ids: ['n-1'], words: [{ english: 'fear', translatedAs: '', same: false }] }] };
  assert.equal(losesMeaning(meaningLosses(first, ['n-1']), meaningLosses(second, ['n-1']), 'n-1'), true, 'losing "fear" while "have" came back still counts');
  assert.equal(losesMeaning(meaningLosses(second, ['n-1']), meaningLosses({ sentences: [] }, ['n-1']), 'n-1'), false);
  assert.deepEqual(readFixOptions({ translations: [{ id: 'n-1', options: ['a', ' ', 'b'] }, { id: 'x', options: ['c'] }] }, ['n-1']).get('n-1'), ['a', 'b']);
});
