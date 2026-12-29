import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCuesFromWords } from './srt.js';

/** Words said one after the other; "|0.8" is a silence of that many seconds, "@B" a new speaker. */
const say = (text, { each = 0.35, gap = 0.05 } = {}) => {
  let at = 0;
  let speaker_id = 'A';
  const out = [];
  for (const token of text.split(/\s+/)) {
    if (token.startsWith('|')) at += Number(token.slice(1));
    else if (token.startsWith('@')) speaker_id = token.slice(1);
    else {
      out.push({ text: token, start: at, end: at + each, type: 'word', speaker_id });
      at += each + gap;
    }
  }
  return out;
};
const lines = (words, options = { language: 'English' }) => buildCuesFromWords(words, options).map((cue) => cue.text);

test('a long sentence is cut where a phrase ends, not where the line is full', () => {
  assert.deepEqual(lines(say("The rotation of the Earth gives us a day, |0.7 the cycles of the moon give us a lunar month, and the Earth's journey around the sun gives us a year.")), [
    'The rotation of the Earth gives us a day,',
    'the cycles of the moon give us a lunar month,',
    "and the Earth's journey around the sun gives us a year.",
  ]);
});

test('a line does not end on a word that waits for the next, nor inside a name', () => {
  const cut = lines(say('Krishna told all of this to Arjuna in the middle of the war as it is written in the Bhagavad Gita that people still read in every home'));
  for (const line of cut.slice(0, -1)) assert.doesNotMatch(line, /\b(the|of|to|in|and|as|is|that|every|Bhagavad)$/i, line);
});

test('one word over the limit stays with its sentence', () => {
  assert.deepEqual(lines(say('In the yogic tradition, time is understood in two dimensions of life: Kala and Mahakala.')), [
    'In the yogic tradition, time is understood in two dimensions of life: Kala and Mahakala.',
  ]);
});

test('a pause, a new speaker and a finished sentence always end the line, wherever they fall', () => {
  assert.deepEqual(lines(say('What is considered a less |0.7 favorable time for all of us')), ['What is considered a less', 'favorable time for all of us']);
  assert.deepEqual(lines(say('Have you seen the @B moon tonight')), ['Have you seen the', 'moon tonight']);
  assert.deepEqual(lines(say('The moon is close to us. The sun is far away.')), ['The moon is close to us.', 'The sun is far away.']);
});

test('a short answer stays with what follows it', () => {
  assert.deepEqual(lines(say('Nothing. So time is always for us.')), ['Nothing. So time is always for us.']);
});

test('Hindi speech is cut after a postposition or before a clause, not inside a phrase', () => {
  const words = say('सूर्य के चारों ओर धरती की यात्रा से हमें एक साल मिलता है और चाँद के चक्रों से हमें एक चंद्र माह मिलता है जो सबसे पुराना है');
  const cut = lines(words, { language: 'Hindi' });
  assert.ok(cut.length > 1);
  for (const [i, line] of cut.entries()) {
    if (i < cut.length - 1) assert.doesNotMatch(line, /(के|की|का|एक|और|सबसे)$/u, line);
    if (i) assert.doesNotMatch(line, /^(है|से|में|को|की|के)(\s|$)/u, line);
  }
});

test('whatever is said comes back word for word, in order, on measured times and within the limits', () => {
  let n = 11;
  const random = () => ((n = (n * 16807) % 2147483647) / 2147483647);
  const pool = ['the', 'of', 'and', 'sun', 'moon,', 'rises.', 'Yes.', 'because', 'temple', 'Isha', 'Yoga', 'में', 'है', 'সূর্য', '...', 'transformation'];
  for (const language of ['English', 'Hindi', 'Bengali', 'Tamil', 'French', '']) {
    for (let round = 0; round < 30; round += 1) {
      let at = 0;
      const words = Array.from({ length: 80 }, () => {
        const start = at + (random() < 0.1 ? 0.8 : 0.04);
        at = start + 0.1 + random() * 0.6;
        return { text: pool[Math.floor(random() * pool.length)], start, end: at, type: 'word' };
      });
      const cues = buildCuesFromWords(words, { language });
      assert.deepEqual(cues.flatMap((cue) => cue.words.map((w) => w.text)), words.map((w) => w.text));
      for (const [i, cue] of cues.entries()) {
        assert.equal(cue.startTime, cue.words[0].start);
        assert.equal(cue.endTime, cue.words.at(-1).end);
        assert.ok(cue.words.length <= 16 && cue.endTime - cue.startTime <= 6.601, JSON.stringify(cue));
        if (i) assert.ok(cue.startTime >= cues[i - 1].endTime);
      }
    }
  }
});
