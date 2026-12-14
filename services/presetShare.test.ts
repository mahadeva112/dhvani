import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPresetFile, mergePresets, parsePresetFile, presetFileName } from './presetShare.ts';

const look = (id: string, label: string, color = '#fff') => ({ id, label, style: { color } });

test('a preset file holds only the kinds with presets, and reads back the same', () => {
  const file = buildPresetFile({ captionLooks: [look('a', 'Gold')], textLooks: [] }, new Date('2026-12-14T00:00:00Z'));
  assert.deepEqual(Object.keys(file.presets), ['captionLooks']);
  assert.deepEqual(parsePresetFile(JSON.stringify(file)), { captionLooks: [look('a', 'Gold')] });
  assert.equal(presetFileName(file.presets, new Date('2026-12-14T00:00:00Z')), 'dhvani-caption-looks-2026-12-14.dhvanipreset');
});

test('broken entries are dropped; a file with none, or not ours, is refused', () => {
  const text = JSON.stringify({ format: 'dhvani-presets', version: 1, presets: { captionLooks: [look('a', 'Gold'), { id: 'b' }] } });
  assert.equal(parsePresetFile(text).captionLooks?.length, 1);
  assert.throws(() => parsePresetFile('{"format":"dhvani-presets","version":1,"presets":{}}'), /no presets/);
  assert.throws(() => parsePresetFile('hello'), /not a DHVANI preset/);
  assert.throws(() => parsePresetFile('{"format":"dhvani-presets","version":2,"presets":{}}'), /newer DHVANI/);
});

test('the old Sync settings export still imports', () => {
  const old = JSON.stringify({ format: 'dhvani-sync-presets', version: 1, presets: [{ name: 'Bengali narration', options: { a: 1 } }] });
  assert.deepEqual(parsePresetFile(old), { syncPresets: [{ name: 'Bengali narration', options: { a: 1 } }] });
});

test('import only adds: the same preset is skipped, a different one of a taken name comes in as Name (2)', () => {
  const here = [look('a', 'Gold'), look('b', 'Red', '#f00')];
  const out = mergePresets('captionLooks', here, [look('x', 'gold'), look('y', 'Red', '#0f0'), look('z', 'Blue', '#00f')]);
  assert.equal(out.skipped, 1);
  assert.equal(out.renamed, 1);
  assert.equal(out.added, 2);
  assert.deepEqual(out.list.slice(0, 2), here);
  assert.deepEqual(out.list.map((p) => p.label), ['Gold', 'Red', 'Red (2)', 'Blue']);
  assert.ok(out.list.slice(2).every((p) => p.id !== 'y' && p.id !== 'z'));
});

test('sync presets stop at 30; glossary terms match by term and language', () => {
  const full = Array.from({ length: 30 }, (_, i) => ({ name: `P${i}`, options: {} }));
  assert.equal(mergePresets('syncPresets', full, [{ name: 'New', options: {} }]).full, 1);
  const term = (id: string, source: string, language?: string) => ({ id, source, policy: 'keep', ...(language ? { language } : {}) });
  const out = mergePresets('glossary', [term('1', 'Isha', 'hi')], [term('2', 'Isha', 'hi'), term('3', 'Isha', 'bn')]);
  assert.equal(out.skipped, 1);
  assert.equal(out.added, 1);
});

test('imported translation prompts keep a my_ id', () => {
  const out = mergePresets('translationPrompts', [], [{ id: 'my_a', name: 'Warm', prompt: 'x', savedAt: 1 }], 99);
  assert.match(String(out.list[0].id), /^my_/);
  assert.equal(out.list[0].savedAt, 99);
});
