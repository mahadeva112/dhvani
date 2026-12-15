import test from 'node:test';
import assert from 'node:assert/strict';
import { scriptPart, withScriptPart, stepText, partRange, noteCount, EMPTY_NOTES } from './threeStep.ts';

const step1 = "English text\n[header]\n[2.40s] I'm reconsidering...\n\nHindi Script for Tuning\nSadhguru: मैं हर वक्त...\n\nक्यों नहीं?";
const step2 = "=== English transcript ===\nI'm reconsidering...\n\n=== Hindi dubbing script ===\nमैं हर वक्त... सोचता हूँ\n\nक्यों नहीं?";

test('the window shows only the script part of Step 1 and Step 2', () => {
  assert.equal(scriptPart(step1, 1), 'Sadhguru: मैं हर वक्त...\n\nक्यों नहीं?');
  assert.equal(scriptPart(step2, 2), 'मैं हर वक्त... सोचता हूँ\n\nक्यों नहीं?');
  assert.equal(scriptPart('just a script', 2), 'just a script');
});

test('an edited script goes back in place, the English and heading kept', () => {
  const edited = withScriptPart(step2, 2, 'नया पाठ');
  assert.equal(edited, "=== English transcript ===\nI'm reconsidering...\n\n=== Hindi dubbing script ===\nनया पाठ");
  assert.equal(scriptPart(withScriptPart(step1, 1, 'नया'), 1), 'नया');
});

test('step texts, line range and note count', () => {
  const part = { cueIds: ['b', 'c'], step1, step2, step3: 'तीसरा' };
  assert.equal(stepText(part, 3), 'तीसरा');
  assert.equal(stepText(part, 2), 'मैं हर वक्त... सोचता हूँ\n\nक्यों नहीं?');
  const segments = [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as any;
  assert.deepEqual(partRange(part, segments), { first: 2, last: 3 });
  assert.equal(noteCount({ ...EMPTY_NOTES, terms: 'a\n\nb', heavy: ' c ' }), 3);
});

test('short model names drop the provider', async () => {
  const { shortModel } = await import('./threeStep.ts');
  assert.equal(shortModel('vertex_ai/gemini-2.5-pro'), 'gemini-2.5-pro');
  assert.equal(shortModel('gemini-3.1-pro-preview'), 'gemini-3.1-pro-preview');
  assert.equal(shortModel(null), '');
});

test('own prompts: warnings for lines the app needs, nothing for an empty step', async () => {
  const { promptWarnings } = await import('./threeStep.ts');
  const team = {
    step1: 'TARGET LANGUAGE: Hindi\nTerms:\n-\n-\nHindi Script for Tuning',
    step2: 'TARGET LANGUAGE: Hindi\n=== Hindi dubbing script ===',
    step3: 'TARGET LANGUAGE: Hindi',
    noteHeadings: { terms: ['Terms:'], spoken: [], heavy: [], wrongSense: [] },
  };
  assert.deepEqual(promptWarnings('', 'step1', team), []);
  assert.deepEqual(promptWarnings(team.step1, 'step1', team), []);
  const lost = promptWarnings('Translate this.', 'step1', team);
  assert.equal(lost.length, 3);
  assert.match(lost[0], /TARGET LANGUAGE/);
  assert.match(lost[1], /"Terms:" is gone/);
  assert.match(lost[2], /Script for Tuning/);
  assert.equal(promptWarnings('TARGET LANGUAGE: x\nno heading', 'step2', team).length, 1);
});

test('own prompt sets go through a preset file and come back under a free name', async () => {
  const { buildPresetFile, parsePresetFile, mergePresets } = await import('./presetShare.ts');
  const set = { id: 'tsp_a', name: 'Sharper review', step1: 'one', step2: 'two', step3: '' };
  const file = parsePresetFile(JSON.stringify(buildPresetFile({ threeStepPrompts: [set] })));
  assert.deepEqual(file.threeStepPrompts, [set]);
  const same = mergePresets('threeStepPrompts', [set], file.threeStepPrompts!);
  assert.equal(same.skipped, 1);
  const other = mergePresets('threeStepPrompts', [{ ...set, step2: 'mine' }], file.threeStepPrompts!);
  assert.equal(other.added, 1);
  assert.equal(other.list[1].name, 'Sharper review (2)');
  assert.notEqual(other.list[1].id, 'tsp_a');
  assert.deepEqual(parsePresetFile(JSON.stringify(buildPresetFile({ threeStepPrompts: [{ id: 'x', name: 'bad' } as any], syncPresets: [{ name: 's', options: {} }] }))).threeStepPrompts, undefined);
});
