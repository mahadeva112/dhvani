import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { stylesRouter } from './styles.js';
import { learnedRouter } from './learned.js';
import { samplesRouter } from './samples.js';
import { openOwnStyles } from '../lib/ownStyles.js';
import { openLearnedLines } from '../lib/learnedLines.js';
import { openSampleScripts } from '../lib/sampleScripts.js';
import { listenLocal } from '../../scripts/testPort.mjs';

/** The style, learned and sample routes on a port of their own, over empty files. */
const serve = async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'styles-route-'));
  openOwnStyles(path.join(dir, 'own-styles.json'));
  openLearnedLines(path.join(dir, 'learned-lines.json'));
  openSampleScripts(path.join(dir, 'sample-scripts.json'));
  const app = express();
  app.use(express.json());
  for (const router of [learnedRouter, samplesRouter, stylesRouter]) app.use('/api', router);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: { code: err.code, message: err.message } }));
  const server = await listenLocal(app);
  const at = `http://127.0.0.1:${server.address().port}/api/translation`;
  const answer = async (reply) => ({ status: reply.status, body: await reply.json() });
  return {
    get: async (where) => answer(await fetch(`${at}/${where}`)),
    post: async (where, body) => answer(await fetch(`${at}/${where}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })),
    close: () => {
      server.close();
      openOwnStyles(null);
      openLearnedLines(null);
      openSampleScripts(null);
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
};

const cue = (i, text, line) => ({ id: `c${i}`, text, line, startTime: i * 4, endTime: i * 4 + 3, speaker: 'S' });
const SCRIPT = {
  project: 'A talk',
  cues: [cue(0, 'The garden looks after itself.', 'बगीचा अपने आप हरा रहता है।'), cue(1, 'Look at the sky.', 'जरा आसमान देखिए।')],
  written: [cue(0, 'The garden looks after itself.', 'बगीचा अपना ध्यान खुद रखता है।'), cue(1, 'Look at the sky.', 'जरा आसमान देखिए।')],
  all: true,
};

test('a style is made from scripts, fills, is shared whole and put back', async () => {
  const { get, post, close } = await serve();
  try {
    await post('learned', { language: 'Hindi', cues: [cue(0, 'Boats wait by the river.', 'नावें नदी के पास हैं।')], all: true, project: 'A film' });
    const made = await post('styles/make', { language: 'Hindi', name: 'Sadhguru talks', scripts: [SCRIPT], sample: { name: 'A talk', text: 'बगीचा अपने आप हरा रहता है।\nजरा आसमान देखिए।' } });
    assert.equal(made.status, 200);
    const talks = made.body.styles[0];
    assert.deepEqual([talks.id, talks.name, talks.from, talks.sentences, talks.corrected, talks.sample], [made.body.made, 'Sadhguru talks', 'A talk', 2, 1, 'A talk']);
    // The language's own sentences are as they were, and can be copied into a style.
    assert.deepEqual(made.body.common, { on: true, sentences: 1, words: 0, sample: null, waiting: 0, projects: [{ project: 'A film', sentences: 1 }] });
    const film = await post('styles/make', { language: 'Hindi', name: 'Narration', learned: ['A film'] });
    assert.deepEqual([film.body.styles[0].sentences, film.body.styles[0].sample, film.body.common.sentences], [1, 'A film', 1]);
    assert.equal((await post('styles/make', { language: 'Hindi', name: 'Empty' })).body.error.code, 'nothing_to_learn');

    // The sentences window on the style.
    const lines = await get(`learned?language=Hindi&book=${talks.id}`);
    assert.deepEqual([lines.body.language, lines.body.book, lines.body.pairs.length], ['Hindi', talks.id, 2]);
    assert.equal((await get('learned?language=Hindi&book=own_gone1')).body.error.code, 'style_gone');
    assert.equal((await get(`learned?language=Bengali&book=${talks.id}`)).status, 404);

    const shared = (await get(`styles/whole?language=Hindi&id=${talks.id}`)).body;
    assert.equal('id' in shared, false);
    assert.deepEqual([shared.name, shared.sentences.length, shared.sample.name], ['Sadhguru talks', 2, 'A talk']);
    const copy = await post('styles/add', { style: shared });
    assert.deepEqual([copy.body.styles[0].name, copy.body.styles[0].sentences, copy.body.styles[0].sample], ['Sadhguru talks 2', 2, 'A talk']);

    // With its rules it says nothing is left to read; without them there is.
    assert.equal(copy.body.styles[0].read, 0);
    const ruled = await post('styles/add', { style: { ...shared, rules: [{ title: 'Calm ends' }] } });
    assert.deepEqual([ruled.body.styles[0].read, ruled.body.styles[0].corrected], [1, 1]);
    await post('styles/remove', { language: 'Hindi', id: ruled.body.made });

    await post('styles/use', { language: 'Hindi', id: talks.id });
    const out = await post('styles/remove', { language: 'Hindi', id: talks.id });
    assert.equal(out.body.styles.length, 2);
    assert.equal(out.body.chosen, null);
    const back = await post('styles/add', { style: out.body.removed });
    assert.deepEqual([back.body.made, back.body.chosen, back.body.styles.find((s) => s.id === talks.id).sentences], [talks.id, talks.id, 2]);
  } finally {
    close();
  }
});

test('a script added to a style can be taken back, until something else changed it', async () => {
  const { get, post, close } = await serve();
  try {
    const { made } = (await post('styles/make', { language: 'Hindi', name: 'Talks', sample: { name: 'S', text: 'बस इतनी सी बात है।' } })).body;
    const check = await post('learned', { language: 'Hindi', book: made, ...SCRIPT, check: true });
    assert.deepEqual(check.body, { ready: 2, fresh: 2, corrected: 1 });
    const learned = await post('learned', { language: 'Hindi', book: made, ...SCRIPT });
    assert.equal(learned.body.added, 2);
    assert.equal((await post('learned/undo', { language: 'Hindi', token: learned.body.undo })).body.pairs.length, 0);
    assert.equal((await post('learned/undo', { language: 'Hindi', token: learned.body.undo })).status, 409);
    const again = await post('learned', { language: 'Hindi', book: made, ...SCRIPT });
    await post('learned/forget', { language: 'Hindi', book: made, id: again.body.pairs[0].id });
    assert.equal((await post('learned/undo', { language: 'Hindi', token: again.body.undo })).body.error.code, 'learned_changed');
    assert.equal((await get('learned?language=Hindi')).body.pairs.length, 0);
  } finally {
    close();
  }
});

test('rules the user wrote stay, and a style with nothing in it has none to read', async () => {
  const { post, close } = await serve();
  try {
    const { made } = (await post('styles/make', { language: 'Hindi', name: 'Talks', sample: { name: 'S', text: 'बस इतनी सी बात है।' } })).body;
    const changed = await post('styles/change', { language: 'Hindi', id: made, rules: [{ title: 'Calm ends', say: 'End with a full stop.', mine: true }] });
    assert.deepEqual(changed.body.styles[0].rules.map((r) => [r.title, r.mine, r.on]), [['Calm ends', true, true]]);
    assert.match(changed.body.styles[0].composed, /1\. Calm ends: End with a full stop\./);
    assert.equal((await post('styles/rules', { language: 'Hindi', id: made })).body.error.code, 'nothing_to_read');
    const text = await post('styles/change', { language: 'Hindi', id: made, text: 'By hand.' });
    assert.deepEqual([text.body.styles[0].text, text.body.styles[0].rules.length], ['By hand.', 1]);
    assert.equal((await post('styles/change', { language: 'Hindi', id: made, text: null })).body.styles[0].text, null);
    assert.equal((await post('styles/change', { language: made, id: made, name: 'x' })).status, 400);
  } finally {
    close();
  }
});

test('a style comes back as it was: every sample, the words answered No, and a sentence changed in its punctuation alone', async () => {
  const { get, post, close } = await serve();
  try {
    const promise = { project: 'P', cues: [cue(0, 'It is here.', 'आ गई है।')], written: [cue(0, 'It is here.', 'आ गई है!')], all: true };
    const { made } = (await post('styles/make', { language: 'Hindi', name: 'Talks', scripts: [promise], sample: { name: 'One', text: 'पहला नमूना है।' } })).body;
    await post('samples', { language: 'Hindi', book: made, name: 'Two', text: 'दूसरा नमूना है।' });
    await post('samples/use', { language: 'Hindi', book: made, id: null });
    await post('learned/words', { language: 'Hindi', book: made, word: 'सफर', say: '', accept: false });
    // A sentence taken out and put back.
    const [pair] = (await get(`learned?language=Hindi&book=${made}`)).body.pairs;
    assert.equal(pair.was, 'आ गई है!');
    await post('learned/forget', { language: 'Hindi', book: made, id: pair.id });
    assert.equal((await post('learned/restore', { language: 'Hindi', book: made, pair })).body.pairs[0].was, 'आ गई है!');

    const { removed } = (await post('styles/remove', { language: 'Hindi', id: made })).body;
    assert.deepEqual(removed.refused, ['सफर']);
    await post('styles/add', { style: removed });
    const samples = (await get(`samples?language=Hindi&book=${made}`)).body;
    assert.deepEqual([samples.chosen, samples.samples.map((s) => s.name)], [null, ['Two', 'One']]);
  } finally {
    close();
  }
});

test('a style that cannot be made or kept whole is refused, and leaves nothing behind', async () => {
  const { get, post, close } = await serve();
  try {
    const wrong = await post('styles/make', { language: 'Hindi', name: 'Talks', scripts: [SCRIPT], sample: { name: 'S', text: 'This is English.' } });
    assert.equal(wrong.body.error.code, 'sample_wrong_language');
    assert.equal((await get('styles?language=Hindi')).body.styles.length, 0);
    const { made } = (await post('styles/make', { language: 'Hindi', name: 'Talks', scripts: [SCRIPT] })).body;
    assert.equal((await post('styles/change', { language: 'Hindi', id: made, text: 'x'.repeat(20_001) })).body.error.code, 'style_too_long');
    assert.equal((await get('styles?language=Hindi')).body.styles[0].text, null);
  } finally {
    close();
  }
});
