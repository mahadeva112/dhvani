import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cuesForExport, editedSrt, editedVtt, fingerprint, parseStampInput, stamp, subtitlesAsScript } from './subtitleEdits.ts';

test('reads hand-typed times', () => {
  assert.equal(parseStampInput('00:01:02,500'), 62.5);
  assert.equal(parseStampInput('1:02.5'), 62.5);
  assert.equal(parseStampInput('62.5'), 62.5);
  assert.equal(parseStampInput('62'), 62);
  assert.equal(parseStampInput(''), null);
  assert.equal(parseStampInput('1.5:02'), null);
  assert.equal(parseStampInput('abc'), null);
});

test('stamps round to the millisecond', () => {
  assert.equal(stamp(62.5), '00:01:02,500');
  assert.equal(stamp(3725.0004, '.'), '01:02:05.000');
});

test('edited subtitles export in time order, emptied ones left out', () => {
  const cues = [
    { start: 4, end: 6, text: 'second\n line two ' },
    { start: 1, end: 3, text: 'first' },
    { start: 7, end: 8, text: '   ' },
    { start: 9, end: 9, text: 'no length' },
  ];
  assert.equal(editedSrt(cues), '1\n00:00:01,000 --> 00:00:03,000\nfirst\n\n2\n00:00:04,000 --> 00:00:06,000\nsecond\nline two');
  assert.ok(editedVtt(cues).startsWith('WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\nfirst'));
  const script = subtitlesAsScript(cues);
  assert.deepEqual(script.map((s) => s.textTarget), ['first', 'second line two']);
  assert.equal(script[1].startTime, 4);
});

test('fingerprint tells texts apart', () => {
  assert.equal(fingerprint('abc'), fingerprint('abc'));
  assert.notEqual(fingerprint('abc'), fingerprint('abd'));
});

import {
  isEditedSubtitle,
  measuredWordsFor,
  mergeSubtitles,
  splitSubtitle, splitSubtitleAt,
  subtitleStats,
  wordsBeforeCaret,
  wrapSubtitle,
} from './subtitleEdits.ts';
import { wrapBalanced } from './subtitleCues.ts';

const limits = { maxChars: 42, maxLines: 2, maxCps: 20 };

test('wraps the way Srutilekha does', () => {
  // Expected lines from Srutilekha's transcribe.wrap on the same text.
  assert.equal(wrapBalanced('आज हम ध्यान के बारे में बात करेंगे,', 42, 2), 'आज हम\nध्यान के बारे में बात करेंगे,');
  assert.equal(
    wrapBalanced('जो हर इंसान के जीवन का एक बहुत ज़रूरी हिस्सा है और जिसे हम अक्सर भूल जाते हैं।', 42, 2),
    'जो हर इंसान के जीवन का एक बहुत\nज़रूरी हिस्सा है और जिसे हम अक्सर भूल जाते हैं।'
  );
  assert.equal(wrapBalanced('देखिए,', 42, 2), 'देखिए,');
  assert.equal(wrapBalanced('तो शायद पाँच दिन टिकेंगे।', 32, 1), 'तो शायद पाँच दिन टिकेंगे।');
});

test('counts the words before the caret', () => {
  assert.equal(wordsBeforeCaret('one two three', 0), 0);
  assert.equal(wordsBeforeCaret('one two three', 4), 1);
  assert.equal(wordsBeforeCaret('one two\nthree', 8), 2);
  assert.equal(wordsBeforeCaret('one two three', 5), 2); // inside "two": it stays on the left
});

const cue = { start: 10, end: 13, text: 'one two\nthree four', auto: 'one two\nthree four' };
const words = [
  { start: 10, end: 10.5 },
  { start: 10.6, end: 11 },
  { start: 11.6, end: 12.2 },
  { start: 12.3, end: 12.9 },
];

test('a split lands where the next word is said', () => {
  const r = splitSubtitle(cue, 2, limits, words)!;
  assert.equal(r.estimated, false);
  assert.equal(r.second.start, 11.6);
  assert.equal(r.second.end, 13);
  // A short silence is bridged so the captions don't flicker.
  assert.ok(Math.abs(r.first.end - 11.599) < 1e-9);
  assert.equal(r.first.text, 'one two');
  assert.equal(r.second.text, 'three four');
  assert.ok(Math.abs(r.pause - 0.6) < 1e-9);
  assert.equal(r.lastWord, 'two');
  assert.equal(isEditedSubtitle(r.first), true);
});

test('a cut at a time splits at the nearest gap between words', () => {
  assert.equal(splitSubtitleAt(cue, 11.4, limits, words)!.second.start, 11.6, 'nearer the third word than the second');
  assert.equal(splitSubtitleAt(cue, 10.5, limits, words)!.second.start, 10.6);
  assert.equal(splitSubtitleAt({ ...cue, text: 'one' }, 11, limits, words), null, 'one word has nowhere to cut');
});

test('a split with no measured words is estimated and says so', () => {
  const r = splitSubtitle(cue, 1, limits, [])!;
  assert.equal(r.estimated, true);
  assert.equal(r.first.estimated, true);
  assert.ok(r.first.end < r.second.start && r.second.start > 10 && r.second.start < 13);
  assert.equal(splitSubtitle(cue, 0, limits, words), null);
  assert.equal(splitSubtitle(cue, 4, limits, words), null);
});

test('measured words count only when there is one per word', () => {
  assert.equal(measuredWordsFor(cue, words.slice(0, 3)), null);
  assert.equal(measuredWordsFor(cue, words)?.length, 4);
});

test('merge takes in the next subtitle and wraps again', () => {
  const m = mergeSubtitles({ start: 1, end: 2, text: 'देखिए,' }, { start: 2.1, end: 4, text: 'जब आप शांत बैठते हैं,\nमन अपने आप' }, limits);
  assert.equal(m.start, 1);
  assert.equal(m.end, 4);
  assert.equal(m.text, wrapBalanced('देखिए, जब आप शांत बैठते हैं, मन अपने आप', 42, 2));
  assert.equal(wrapSubtitle({ start: 0, end: 1, text: 'a\nb\nc' }, { ...limits, maxLines: 1 }).text, 'a b c');
});

test('stats flag fast, tall and wide subtitles', () => {
  const s = subtitleStats({ start: 0, end: 1, text: 'one two\nthree\nfour' }, limits);
  assert.deepEqual(s.lineChars, [7, 5, 4]);
  assert.equal(s.overLines, true);
  assert.equal(s.overCps, false);
  assert.equal(subtitleStats({ start: 0, end: 0.5, text: 'a fairly long line of words' }, limits).overCps, true);
  assert.equal(subtitleStats({ start: 0, end: 9, text: 'x'.repeat(43) }, limits).longLine, true);
  assert.equal(isEditedSubtitle({ start: 0, end: 1, text: 'a', auto: 'a' }), false);
});

test('with Keep punctuation off, the automatic marks go and the ones typed by hand stay', () => {
  const auto = 'पहली पंक्ति,\nदूसरी पंक्ति।';
  const cues = [{ start: 0, end: 1, text: auto, auto }];
  assert.deepEqual(cuesForExport(cues, true), cues);
  assert.equal(cuesForExport(cues, false)[0].text, 'पहली पंक्ति\nदूसरी पंक्ति');
  assert.equal(editedSrt(cuesForExport([{ start: 0, end: 1, text: '।', auto: '।' }], false)), '');
  // Edited with Keep punctuation already off: the automatic text had no marks, so every typed one stays.
  const typed = [{ start: 0, end: 1, text: 'हाँ, ठीक है।\nचलो!', auto: 'हाँ ठीक है\nचलो' }];
  assert.equal(cuesForExport(typed, false)[0].text, 'हाँ, ठीक है।\nचलो!');
  // A mark added to an automatic word is typed; the automatic one beside it goes; a split half keeps the rule.
  const mixed = [
    { start: 0, end: 1, text: 'one, two? three', auto: 'one, two three' },
    { start: 1, end: 2, text: 'one, four!' },
  ];
  assert.deepEqual(cuesForExport(mixed, false).map((c) => c.text), ['one two? three', 'one four!']);
});

test('with Keep punctuation on, a Malayalam lone-dot subtitle is left out and pause dots go', () => {
  const cues = [
    { start: 0, end: 1, text: '..അങ്ങനെ നമ്മുടെ..' },
    { start: 1, end: 1.5, text: '.' },
    { start: 1.5, end: 3, text: 'അതായത്, ശരി?' },
  ];
  assert.equal(
    editedSrt(cuesForExport(cues, true)),
    '1\n00:00:00,000 --> 00:00:01,000\nഅങ്ങനെ നമ്മുടെ\n\n2\n00:00:01,500 --> 00:00:03,000\nഅതായത്, ശരി?'
  );
});

test('with Keep punctuation on, edited exports still remove pause ellipses', () => {
  const cues = [
    { start: 0, end: 1, text: 'Wait...listen!\n…\n2.5 seconds, okay?' },
    { start: 2, end: 3, text: '...' },
  ];
  const text = 'Wait listen!\n2.5 seconds, okay?';
  assert.equal(cuesForExport(cues, true)[0].text, text);
  assert.equal(cuesForExport(cues, true, {}, { maxChars: 32, maxLines: 1 })[0].text, text.replace('\n', ' '));
  assert.equal(editedSrt(cues), `1\n00:00:00,000 --> 00:00:01,000\n${text}`);
  assert.equal(editedVtt(cues), `WEBVTT\n\n1\n00:00:00.000 --> 00:00:01.000\n${text}`);
});

test('export reflows edited cues to the selected line limit and keeps breaks that fit', () => {
  const text = 'alpha beta,\r\ngamma delta\r\nepsilon zeta\r\neta theta';
  const cues = [{ start: 0, end: 1, text, auto: text }, { start: 2, end: 3, text: 'first\n\nsecond' }];
  const expected = [
    'alpha beta gamma delta epsilon zeta eta theta',
    'alpha beta gamma delta\nepsilon zeta eta theta',
    'alpha beta gamma\ndelta epsilon\nzeta eta theta',
  ];

  expected.forEach((body, i) => {
    const laidOut = cuesForExport(cues, false, {}, { maxChars: 18, maxLines: i + 1 });
    assert.equal(laidOut[0].text, body);
    assert.equal(laidOut[1].text, i === 0 ? 'first second' : 'first\nsecond');
    assert.ok(editedSrt(laidOut).includes(`\n${body}\n\n`));
  });
  assert.equal(cues[0].text, text);
});

test('wrap again without filling takes the fewest lines that fit', async () => {
  const { wrapBalanced } = await import('./subtitleCues.ts');
  assert.equal(wrapBalanced('हम घर गए', 32, 3, { fill: false }), 'हम घर गए');
  assert.equal(wrapBalanced('जब हम बिस्तर पर छह या सात घंटे सोते हैं', 32, 3, { fill: true }).split('\n').length, 3);
  assert.equal(wrapBalanced('जब हम बिस्तर पर छह या सात घंटे सोते हैं', 20, 3, { fill: false }).split('\n').length, 2);
});
