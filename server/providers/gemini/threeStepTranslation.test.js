import test from 'node:test';
import assert from 'node:assert/strict';
import { writingRule } from '../../lib/hindiWriting.js';
import {
  segmentTable,
  scriptBatches,
  cleanScript,
  readPieces,
  cutByTime,
  withLanguage,
  promptFor,
  TEAM_PROMPTS,
  translateThreeStep,
  TABLE_HEADER,
} from './threeStepTranslation.js';
import { STEP1_PROMPT, STEP2_PROMPT, STEP3_PROMPT } from './threeStepPrompts.js';
import { STEP_EXAMPLES, STEP_EXAMPLE_LANGUAGES, FIT_SOURCE, TALK_SOURCE, withExamples } from './threeStepExamples.js';
import { bookishWordsIn } from '../../lib/spokenWords.js';
import { lineSyllables } from '../../lib/syllables.js';
import { EXAMPLE_LANGUAGES } from '../../lib/translationExamples.js';

const cue = (id, startTime, endTime, text, speaker = 'Sadhguru') => ({ id, startTime, endTime, text, speaker });

test('the table has the team header and one line a cue, with gap, gap % and time available', () => {
  const table = segmentTable([cue('1', 0, 2.4, "I'm reconsidering my life all the..."), cue('2', 3.33, 12.57, 'time - whether I should continue')]);
  const lines = table.split('\n');
  assert.equal(lines[0], TABLE_HEADER);
  assert.match(lines[1], /^\[2\.40s\]\[0\.93s\]\[39%\]\[3\.33s\] \[\d+\] \[[\d.]+\] \[[\d.]+\] \[6\] I'm reconsidering my life all the\.\.\.$/);
  assert.match(lines[2], /^\[9\.24s\]\[0\.00s\]\[0%\]\[9\.24s\]/);
});

test('a speaker name goes before the text only where the speaker changes', () => {
  const table = segmentTable([cue('1', 0, 1, 'Hello there.', 'Questioner'), cue('2', 1.5, 3, 'Go on.', 'Questioner'), cue('3', 3.5, 5, 'Yes.', 'Sadhguru')]);
  const lines = table.split('\n');
  assert.match(lines[1], / Questioner: Hello there\.$/);
  assert.match(lines[2], /\] Go on\.$/);
  assert.match(lines[3], / Sadhguru: Yes\.$/);
});

test('batches end at a sentence end between the min and max size', () => {
  const cues = Array.from({ length: 100 }, (_, i) => cue(String(i), i * 2, i * 2 + 1.5, i === 29 || i === 61 ? 'end.' : 'and so on'));
  const batches = scriptBatches(cues, { max: 40, min: 25 });
  assert.deepEqual(batches.map((b) => b.length), [30, 32, 38]);
  assert.equal(batches.flat().length, 100);
});

test('the language line is set, the rest of each prompt stays word for word', () => {
  for (const prompt of [STEP1_PROMPT, STEP2_PROMPT, STEP3_PROMPT]) {
    const set = withLanguage(prompt, 'Bengali');
    assert.match(set, /^TARGET LANGUAGE: Bengali$/m);
    assert.equal(set.replace('TARGET LANGUAGE: Bengali', 'TARGET LANGUAGE: Hindi'), prompt);
  }
});

test('the script loses fences, === headings and speaker headings, keeps its paragraphs', () => {
  const reply = '```\n=== Hindi dubbing script ===\nSadhguru: पहला... दूसरा।\n\n\n\nQuestioner:\nतीसरा?\n```';
  assert.equal(cleanScript(reply, ['Sadhguru']), 'पहला... दूसरा।\n\nतीसरा?');
});

test('pieces are used only when they keep every word of the script, one or more a cue', () => {
  const cues = [cue('a', 0, 1, 'x'), cue('b', 1, 2, 'y')];
  const script = 'मैं हर वक्त... सोचता हूँ';
  assert.deepEqual(readPieces({ pieces: [{ id: 'a', text: 'मैं हर वक्त...' }, { id: 'b', text: 'सोचता हूँ' }] }, cues, script), ['मैं हर वक्त...', 'सोचता हूँ']);
  assert.equal(readPieces({ pieces: [{ id: 'a', text: 'मैं हर वक्त...' }, { id: 'b', text: 'सोचता' }] }, cues, script), null);
  assert.equal(readPieces({ pieces: [{ id: 'a', text: 'मैं हर वक्त... सोचता हूँ' }, { id: 'b', text: '' }] }, cues, script), null);
});

test('the time-share cut keeps every word once, gives each cue some and prefers a "..."', () => {
  const cues = [cue('a', 0, 2, 'x'), cue('b', 2.5, 4, 'y'), cue('c', 4.5, 9, 'z')];
  const script = 'मैं हर वक्त अपनी ज़िंदगी पर... दोबारा सोचता रहता हूँ - कि सद्गुरु बना रहूँ, या शेफ बन जाऊँ';
  const pieces = cutByTime(cues, script);
  assert.equal(pieces.length, 3);
  assert.ok(pieces.every(Boolean));
  assert.equal(pieces.join(' '), script);
  assert.ok(pieces[0].endsWith('...'));
});

test('a run sends the three prompts in order, each with the step before, and places the script', async () => {
  const cues = [cue('1', 0, 2.4, "I'm reconsidering my life all the..."), cue('2', 3.33, 5, 'time.'), cue('3', 5.5, 6, 'Why not?')];
  const sent = [];
  const generate = async ({ contents }) => {
    const text = contents.parts[0].text;
    sent.push(text);
    const reply = [
      'English text\n...\n\nHindi Script for Tuning\nपहला',
      '=== English transcript ===\n...\n=== Hindi dubbing script ===\nदूसरा',
      'Sadhguru: मैं हर वक्त अपनी ज़िंदगी पर... दोबारा सोचता हूँ। क्यों नहीं?',
      JSON.stringify({ pieces: [{ id: '1', text: 'मैं हर वक्त अपनी जिंदगी पर...' }, { id: '2', text: 'दोबारा सोचता हूँ।' }, { id: '3', text: 'क्यों नहीं?' }] }),
    ][sent.length - 1];
    return { response: { text: reply }, modelUsed: 'test-model' };
  };
  const out = await translateThreeStep(cues, { targetLanguage: 'Hindi', generate });
  assert.equal(sent.length, 4);
  assert.ok(sent[0].startsWith(`${writingRule('Hindi')}\n\n${promptFor(null, 'step1', 'Hindi')}`) && sent[0].includes(TABLE_HEADER));
  assert.ok(sent[1].startsWith(`${writingRule('Hindi')}\n\n${promptFor(null, 'step2', 'Hindi')}`) && sent[1].endsWith('पहला'));
  assert.ok(sent[2].startsWith(`${writingRule('Hindi')}\n\n${promptFor(null, 'step3', 'Hindi')}`) && sent[2].endsWith('दूसरा'));
  assert.deepEqual([...out.translations.values()], ['मैं हर वक्त अपनी जिंदगी पर...', 'दोबारा सोचता हूँ।', 'क्यों नहीं?']);
  assert.deepEqual(out.missingIds, []);
  assert.equal(out.modelUsed, 'test-model');
  assert.equal(out.steps.length, 1);
});

test('a placing that changes the words falls back to the time-share cut', async () => {
  const cues = [cue('1', 0, 1, 'One.'), cue('2', 1.5, 3, 'Two.')];
  let calls = 0;
  const generate = async () => {
    calls += 1;
    if (calls <= 3) return { response: { text: 'एक बात... दूसरी बात' } };
    return { response: { text: JSON.stringify({ pieces: [{ id: '1', text: 'एक' }, { id: '2', text: 'दूसरी' }] }) } };
  };
  const out = await translateThreeStep(cues, { targetLanguage: 'Hindi', generate });
  assert.equal(calls, 5);
  assert.deepEqual([...out.translations.values()], ['एक बात...', 'दूसरी बात']);
});

test('notes go into each prompt list that takes them, in place of the empty lines', async () => {
  const { withNotes } = await import('./threeStepTranslation.js');
  const notes = { terms: 'awareness - being conscious - जागरूकता\n- involvement - getting involved - शामिल होना', spoken: 'तुमको -> तुम्हें', heavy: 'निष्कर्ष -> नतीजा', wrongSense: 'dumb mind - बेवकूफ़ - जड़' };
  const one = withNotes(STEP1_PROMPT, notes);
  assert.match(one, /TARGET LANGUAGE rendering\):\n- awareness - being conscious - जागरूकता\n- involvement - getting involved - शामिल होना\n\n/);
  assert.match(one, /spoken form for dubbing:\n- तुमको -> तुम्हें\n/);
  assert.ok(!one.includes('निष्कर्ष'), 'Step 1 has no heavy-word list');
  const two = withNotes(STEP2_PROMPT, notes);
  assert.match(two, /lighter everyday word or phrase:\n- निष्कर्ष -> नतीजा\n/);
  const three = withNotes(STEP3_PROMPT, notes);
  assert.match(three, /rendering - never use\):\n- awareness/);
  assert.match(three, /often fix \(English - wrong - right\):\n- dumb mind - बेवकूफ़ - जड़\n/);
  assert.match(three, /\(written -> spoken\):\n- तुमको -> तुम्हें\n/);
  assert.equal(withNotes(STEP1_PROMPT, { terms: '  \n' }), STEP1_PROMPT);
});

test('a run sends the notes, and keeps each part\'s steps with its lines', async () => {
  const cues = [cue('1', 0, 1, 'One.'), cue('2', 1.5, 3, 'Two.')];
  const sent = [];
  const generate = async ({ contents }) => {
    sent.push(contents.parts[0].text);
    if (sent.length < 4) return { response: { text: `step ${sent.length}` } };
    return { response: { text: JSON.stringify({ pieces: [{ id: '1', text: 'step' }, { id: '2', text: '3' }] }) } };
  };
  const out = await translateThreeStep(cues, { targetLanguage: 'Hindi', generate, languageNotes: { terms: 'awareness - x - जागरूकता' } });
  assert.ok(sent[0].includes('- awareness - x - जागरूकता'));
  assert.deepEqual(out.steps, [{ cueIds: ['1', '2'], gapAfter: 0, step1: 'step 1', step2: 'step 2', step3: 'step 3', models: { step1: null, step2: null, step3: null } }]);
  assert.ok(out.talkRate > 0);
});

test('running again from Step 3 sends the edited Step 2 and skips the steps before', async () => {
  const { continueThreeStep } = await import('./threeStepTranslation.js');
  const cues = [cue('1', 0, 1, 'One.'), cue('2', 1.5, 3, 'Two.')];
  const sent = [];
  const generate = async ({ contents }) => {
    sent.push(contents.parts[0].text);
    if (sent.length === 1) return { response: { text: 'एक... दो' } };
    return { response: { text: JSON.stringify({ pieces: [{ id: '1', text: 'एक...' }, { id: '2', text: 'दो' }] }) } };
  };
  const out = await continueThreeStep(cues, { targetLanguage: 'Hindi', from: 3, step1: 'old one', step2: 'my edited step 2', generate });
  assert.equal(sent.length, 2);
  assert.ok(sent[0].startsWith(`${writingRule('Hindi')}\n\n${promptFor(null, 'step3', 'Hindi')}`) && sent[0].endsWith('my edited step 2'));
  assert.deepEqual(out.translations, { 1: 'एक...', 2: 'दो' });
  assert.equal(out.steps.step1, 'old one');
  assert.equal(out.steps.step2, 'my edited step 2');
  assert.equal(out.steps.step3, 'एक... दो');
});

test('placing only (from 4) sends no step prompt, just the placing', async () => {
  const { continueThreeStep } = await import('./threeStepTranslation.js');
  const sent = [];
  const generate = async ({ contents }) => {
    sent.push(contents.parts[0].text);
    return { response: { text: JSON.stringify({ pieces: [{ id: '1', text: 'मेरा' }, { id: '2', text: 'सुधार' }] }) } };
  };
  const out = await continueThreeStep([cue('1', 0, 1, 'One.'), cue('2', 1.5, 3, 'Two.')], { targetLanguage: 'Hindi', from: 4, step3: 'मेरा सुधार', generate });
  assert.equal(sent.length, 1);
  assert.match(sent[0], /You place a finished Hindi dubbing script/);
  assert.deepEqual(out.translations, { 1: 'मेरा', 2: 'सुधार' });
  await assert.rejects(continueThreeStep([cue('1', 0, 1, 'One.')], { targetLanguage: 'Hindi', from: 3, step2: ' ', generate }), /Step 2 is empty/);
});

test('each step uses the model picked for it, else the app default, and says which wrote it', async () => {
  const cues = [cue('1', 0, 1, 'One.'), cue('2', 1.5, 3, 'Two.')];
  const asked = [];
  const generate = async ({ models }) => {
    asked.push(models);
    const model = models?.[0] ?? 'default-flash';
    if (asked.length < 4) return { response: { text: `step ${asked.length}` }, modelUsed: model };
    return { response: { text: JSON.stringify({ pieces: [{ id: '1', text: 'step' }, { id: '2', text: '3' }] }) }, modelUsed: model };
  };
  const out = await translateThreeStep(cues, { targetLanguage: 'Hindi', generate, stepModels: { step1: 'gemini-2.5-pro', step2: '', step3: 'gemini-3.1-pro-preview', place: '' } });
  assert.deepEqual(asked, [['gemini-2.5-pro'], undefined, ['gemini-3.1-pro-preview'], undefined]);
  assert.deepEqual(out.steps[0].models, { step1: 'gemini-2.5-pro', step2: 'default-flash', step3: 'gemini-3.1-pro-preview' });
});

test('running again from Step 3 keeps which model wrote Steps 1 and 2', async () => {
  const { continueThreeStep } = await import('./threeStepTranslation.js');
  const generate = async ({ models }) => ({ response: { text: models ? 'एक दो' : JSON.stringify({ pieces: [{ id: '1', text: 'एक' }, { id: '2', text: 'दो' }] }) }, modelUsed: models?.[0] ?? 'flash' });
  const out = await continueThreeStep([cue('1', 0, 1, 'One.'), cue('2', 1.5, 3, 'Two.')], {
    targetLanguage: 'Hindi', from: 3, step1: 'a', step2: 'b', stepModelsUsed: { step1: 'pro', step2: 'flash' }, stepModels: { step3: 'gemini-2.5-pro' }, generate,
  });
  assert.deepEqual(out.steps.models, { step1: 'pro', step2: 'flash', step3: 'gemini-2.5-pro' });
});

test('own prompts take the place of the team\'s, step by step; an empty one keeps the team\'s', async () => {
  const { continueThreeStep, stepPrompt, TEAM_PROMPTS } = await import('./threeStepTranslation.js');
  assert.equal(stepPrompt(null, 'step2'), TEAM_PROMPTS.step2);
  assert.equal(stepPrompt({ step2: '   ' }, 'step2'), TEAM_PROMPTS.step2);
  assert.equal(stepPrompt({ step2: ' Mine \n' }, 'step2'), 'Mine');
  const sent = [];
  const generate = async ({ contents }) => {
    sent.push(contents.parts[0].text);
    if (sent.length < 3) return { response: { text: 'एक... दो' } };
    return { response: { text: JSON.stringify({ pieces: [{ id: '1', text: 'एक...' }, { id: '2', text: 'दो' }] }) } };
  };
  const prompts = { step2: 'TARGET LANGUAGE: Hindi\nMy own review prompt.', step3: '' };
  await continueThreeStep([cue('1', 0, 1, 'One.'), cue('2', 1.5, 3, 'Two.')], { targetLanguage: 'Tamil', from: 2, step1: 'step one', prompts, generate });
  assert.equal(sent[0], 'TARGET LANGUAGE: Tamil\nMy own review prompt.\nstep one');
  assert.ok(sent[1].startsWith(promptFor(null, 'step3', 'Tamil')));
});

const STEPS = ['step1', 'step2', 'step3'];

test('every dub language gets its own examples, and no Telugu ones', () => {
  assert.deepEqual([...STEP_EXAMPLE_LANGUAGES].sort(), [...EXAMPLE_LANGUAGES].sort());
  for (const language of STEP_EXAMPLE_LANGUAGES.filter((name) => name !== 'Telugu')) {
    for (const step of STEPS) {
      const sent = promptFor(null, step, language);
      assert.ok(!/[\u0C00-\u0C7F]|Telugu example/.test(sent), `${language} ${step} still has Telugu`);
      assert.ok(sent.includes(`${language} example`), `${language} ${step} has no example`);
      assert.ok(!/undefined|\[object/.test(sent));
    }
  }
});

test('Telugu keeps every line the team wrote, and gains the sync fit and meaning examples', () => {
  for (const step of STEPS) {
    const sent = new Set(promptFor(null, step, 'Telugu').split('\n'));
    for (const line of withLanguage(TEAM_PROMPTS[step], 'Telugu').split('\n')) assert.ok(sent.has(line), line);
  }
  assert.ok(promptFor(null, 'step1', 'Telugu').includes('Telugu example of a line that fits'));
  assert.ok(promptFor(null, 'step2', 'Telugu').includes('Telugu example of saying what he means'));
  assert.ok(promptFor(null, 'step3', 'Telugu').includes('Telugu example of a line that fits'));
  assert.ok(promptFor(null, 'step2', 'Telugu').includes('Written Telugu words, and what people say instead'));
});

test('only the examples change: the rules around them are the same in every language', () => {
  const rules = (prompt) => prompt.split('\n').filter((line) => /^(=|-{5}|\d+\. |PART |Case |CASE |- )/.test(line));
  for (const step of STEPS) {
    for (const language of STEP_EXAMPLE_LANGUAGES) assert.deepEqual(rules(promptFor(null, step, language)), rules(TEAM_PROMPTS[step]));
  }
});

test('a language without examples gets the prompt as the team wrote it', () => {
  for (const step of STEPS) assert.equal(promptFor(null, step, 'French'), withLanguage(TEAM_PROMPTS[step], 'French'));
});

test('an own prompt: untouched examples follow the language, an edited one stays, nothing is added', () => {
  const edited = STEP2_PROMPT.replace('Spoken:  అక్కడికి వెళ్ళా.', 'Spoken:  my own words.');
  const sent = promptFor({ step2: edited }, 'step2', 'Tamil');
  assert.ok(sent.includes('Spoken:  my own words.'));
  assert.ok(sent.includes(STEP_EXAMPLES.Tamil.quote[1]));
  assert.ok(!sent.includes('example of saying what he means'));
  // A copy made while dubbing Hindi, used for Tamil.
  const copy = promptFor(null, 'step1', 'Hindi');
  assert.equal(withLanguage(withExamples(copy, 'Tamil'), 'Tamil'), promptFor(null, 'step1', 'Tamil'));
});

test('the examples to follow fit their segments and have no bookish words', () => {
  for (const [language, example] of Object.entries(STEP_EXAMPLES)) {
    for (const [pair, source] of [[example.fit, FIT_SOURCE], [example.talk, TALK_SOURCE]]) {
      assert.equal(pair[0].length, source.length);
      assert.equal(pair[1].length, source.length);
      pair[1].forEach((text, i) => {
        const rate = lineSyllables(text) / source[i].seconds;
        assert.ok(rate >= 3.8 && rate <= 6.3, `${language}: ${rate.toFixed(1)} syllables a second in "${text}"`);
        assert.ok(lineSyllables(pair[0][i]) > lineSyllables(text), `${language}: "${pair[0][i]}" is not the longer one`);
      });
    }
    const said = [...example.fit[1], ...example.talk[1], example.meaning[1], example.pulses[1], example.drop[1], example.quote[1], ...example.because, ...example.spoken.map((pair) => pair[1]), ...example.short.map((pair) => pair[1])];
    for (const text of said) assert.deepEqual(bookishWordsIn(text, language), [], `${language}: ${text}`);
  }
});
