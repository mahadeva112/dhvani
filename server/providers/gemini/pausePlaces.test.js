import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNaturalUnits } from './naturalTranslation.js';
import { choosePlaces, cutAtPlaces, placePauses, readPlaces, stopsOf } from './pausePlaces.js';

/** Cues from phrases: `[words, startsNewCue]`, 0.3 s a word, `gap` seconds of silence between two. */
const unitOf = (phrases, gap = 0.6) => {
  const cues = [];
  let t = 0;
  for (const [text, newCue = true, pause = gap] of phrases) {
    const words = text.split(' ').map((w) => ({ text: w, start: t, end: (t += 0.3) }));
    if (newCue || !cues.length) cues.push({ id: `c${cues.length + 1}`, text, words, startTime: words[0].start, endTime: t, speaker: 'S' });
    else {
      const cue = cues.at(-1);
      Object.assign(cue, { text: `${cue.text} ${text}`, words: [...cue.words, ...words], endTime: t });
    }
    t += pause;
  }
  const units = buildNaturalUnits(cues);
  assert.equal(units.length, 1);
  return units[0];
};
const chosen = (unit, line, item, options = {}) => choosePlaces(unit, line, item && readPlaces(unit, line, item), { language: 'Hindi', ...options });
const shown = (line, { at }) => line.split(' ').map((w, i) => [w, ...[...at].filter(([, p]) => p === i + 1).map(([n]) => `‖${n}`)].join(' ')).join(' ');

test('the speaker\'s stops: how far through each is, which end a cue, and which are only a search for a word', () => {
  const unit = unitOf([['Look uh'], ['inside', false], ['the', false], ['the self.', true]]);
  const stops = stopsOf(unit);
  assert.deepEqual(stops.map((s) => [s.n, s.hard, s.must, s.searching]), [[1, true, false, true], [2, true, false, false], [3, true, true, true]]);
  assert.deepEqual(stops.map((s) => s.share.toFixed(2)), ['0.33', '0.50', '0.67']);
});

test('one or two words said for weight keep their pause, in a sentence with an order of its own', () => {
  const unit = unitOf([['You'], ['must look', false], ['within yourself.', false]]);
  const line = 'आपको अपने भीतर देखना ही होगा।';
  const got = chosen(unit, line, { marked: 'आपको ‖1 अपने भीतर ‖2 देखना ही होगा।', stress: [1] });
  assert.equal(shown(line, got), 'आपको ‖1 अपने भीतर ‖2 देखना ही होगा।');
  assert.deepEqual(cutAtPlaces(unit, line, got.at), { lines: [line], paused: ['आपको [pause 0.6s] अपने भीतर [pause 0.6s] देखना ही होगा।'] });
});

test('a search for a word gets no silence, and a stop said for weight is never put after another word', () => {
  const unit = unitOf([['Life uh'], ['is just this.', false]]);
  const line = 'जीवन बस यही है।';
  assert.deepEqual(chosen(unit, line, { marked: 'जीवन ‖1 बस यही है।' }).left, [{ n: 1, searching: true }]);
  const heavy = unitOf([['Life'], ['is just this.', false]]);
  assert.deepEqual(chosen(heavy, line, { marked: 'जीवन बस | यही है।', stress: [1] }).left, [{ n: 1, searching: false }]);
  assert.deepEqual([...chosen(heavy, line, { marked: 'जीवन | बस यही है।' }).at], [[1, 1]], 'without weight, a whole thought close in time will do');
});

test('a stop with no whole thought near its moment is left out inside a cue, but a cue\'s end is always placed', () => {
  const words = 'जो भी आप करते हैं वह आपके भीतर की स्थिति से ही तय होता है।';
  const inside = unitOf([['whatever you do is'], ['decided by the way you are within yourself.', false]]);
  // The only whole place is near the end, seconds after the speaker's stop.
  assert.deepEqual(chosen(inside, words, { marked: words.replace('ही तय', 'ही | तय') }).left, [{ n: 1, searching: false }]);
  const ends = unitOf([['whatever you do is'], ['decided by the way you are within yourself.']]);
  const got = chosen(ends, words, { marked: 'जो भी आप करते हैं ‖1 वह आपके भीतर की स्थिति से ही तय होता है।' });
  assert.deepEqual(cutAtPlaces(ends, words, got.at).lines, ['जो भी आप करते हैं', 'वह आपके भीतर की स्थिति से ही तय होता है।']);
  // No answer to go by: still cut, and never between a word and its "की".
  const alone = cutAtPlaces(ends, words, chosen(ends, words, null).at).lines;
  assert.equal(alone.join(' '), words);
  assert.ok(alone.every(Boolean) && !/^(की|से|हैं|ही)( |$)/.test(alone[1]));
});

test('no place is taken inside a phrase, even when the model names one', () => {
  const unit = unitOf([['In the sky'], ['there is a star.', false]]);
  assert.deepEqual(chosen(unit, 'आकाश में एक तारा है।', { marked: 'आकाश ‖1 में एक तारा है।' }).left, [{ n: 1, searching: false }]);
});

test('an answer with other words is not used, and a number starting the next word is not a stop', () => {
  const unit = unitOf([['In 2020'], ['we came.', false]]);
  assert.equal(readPlaces(unit, 'साल 2020 में हम आए', { marked: 'साल 2021 में ‖1 हम आए' }), null);
  assert.equal(readPlaces(unit, 'साल 2020 में हम आए', { marked: 'साल ‖22020 में हम आए' }), null);
  assert.deepEqual([...readPlaces(unit, 'साल 2020 में हम आए', { marked: 'साल 2020 में ‖1 हम आए।' }).same], [[1, 3]]);
  assert.deepEqual([...readPlaces(unit, 'साल — 2020 में', { marked: '| साल | — 2020 में |' }).places], [2], 'a dash stays with the words before it, and the ends are no place');
});

test('more cues than words: nothing is chosen', () => {
  assert.equal(chosen(unitOf([['a'], ['b'], ['c.']]), 'एक दो', null), null);
});

const line = 'अगर आप चाहें तो सब बदल सकता है।';
const model = (torn, prompts = []) => async ({ contents }) => {
  const prompt = contents.parts[0].text;
  prompts.push(prompt);
  if (prompt.includes('Find where in it')) return { response: { text: JSON.stringify({ lines: [{ id: 'n-1', marked: 'अगर आप ‖1 चाहें | तो सब बदल सकता है।' }] }) } };
  return { response: { text: JSON.stringify({ lines: [{ id: 'n-1', torn: torn.shift() ?? [] }] }) } };
};

test('a silence the second read finds in the middle of a thought moves to a whole one, and is read again', async () => {
  const prompts = [];
  const unit = unitOf([['If you want'], ['all can change.', false]]);
  const out = await placePauses([{ unit, line }], { targetLanguage: 'Hindi', generate: model([[1], []], prompts) });
  assert.equal(shown(line, out.get('n-1')), 'अगर आप चाहें ‖1 तो सब बदल सकता है।');
  assert.equal(prompts.length, 3);
  assert.match(prompts[1], /अगर आप ‖1 चाहें तो/);
  assert.match(prompts[2], /अगर आप चाहें ‖1 तो/);
  assert.ok(prompts.every((p) => !/seconds"|startTime|\d\.\d/.test(p)), 'no time reaches the model');
});

test('torn a second time it goes from inside a cue, and is reported where a cue ends', async () => {
  const inside = await placePauses([{ unit: unitOf([['If you want'], ['all can change.', false]]), line }], { targetLanguage: 'Hindi', generate: model([[1], [1]]) });
  assert.deepEqual(inside.get('n-1').left, [{ n: 1, searching: false }]);
  const ends = await placePauses([{ unit: unitOf([['If you want'], ['all can change.']]), line }], { targetLanguage: 'Hindi', generate: model([[1], [1]]) });
  assert.equal(ends.get('n-1').at.size, 1);
  assert.deepEqual(ends.get('n-1').torn, [1]);
  const mended = await placePauses([{ unit: unitOf([['If you want'], ['all can change.']]), line }], { targetLanguage: 'Hindi', generate: model([[1], []]) });
  assert.deepEqual(mended.get('n-1').torn, []);
});

test('a failed read leaves the places as they are; a stopped translation stops here too', async () => {
  const unit = unitOf([['If you want'], ['all can change.']]);
  const busy = async () => { throw new Error('busy'); };
  const out = await placePauses([{ unit, line }], { targetLanguage: 'Hindi', generate: busy });
  assert.equal(out.get('n-1').unread, true);
  assert.equal(out.get('n-1').at.size, 1);
  await assert.rejects(placePauses([{ unit, line }], { generate: busy, fatal: () => true }), /busy/);
});
