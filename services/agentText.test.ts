import test from 'node:test';
import assert from 'node:assert/strict';
import { aspectOfRatio, changeText, newAgentText, textOptions } from './agentText.ts';
import { TEMPLATES } from './motion/templates.ts';
import { PRESETS } from './motion/presets.ts';

test('text options: counts first, then one list, searchable', () => {
  const all = textOptions() as { lists: Record<string, number> };
  assert.equal(all.lists.templates, TEMPLATES.length);
  assert.ok(all.lists.animIn > 10);
  const lower = textOptions('templates', 'lower') as { items: { group: string; name: string }[] };
  assert.ok(lower.items.length > 0);
  assert.throws(() => textOptions('nope'), /No list nope/);
});

test('a template takes the words given and keeps its animation', () => {
  const tpl = TEMPLATES.find((t) => t.group === 'Lower thirds')!;
  const t = newAgentText({ start: 2, template: tpl.id, text: 'সদগুরু', sub: 'যোগী' }, 60, 16 / 9);
  assert.equal(t.text, 'সদগুরু\nযোগী');
  assert.equal(t.start, 2);
  assert.equal(t.preset, tpl.preset);
  assert.throws(() => newAgentText({ start: 0, template: 'nope' }, 60, 1), /No template/);
  assert.throws(() => newAgentText({ start: 0, template: tpl.id, preset: 'bigTitle' }, 60, 1), /one of/);
});

test('a behind preset sits behind the person', () => {
  const t = newAgentText({ start: 1, behindPreset: 'neon', text: 'শান্তি' }, 60, 16 / 9);
  assert.equal(t.behind, true);
  assert.equal(t.text, 'শান্তি');
  assert.equal(t.effect, 'neon');
});

test('a change merges the shade and tune, replaces words, and reports values the app does not take', () => {
  const base = newAgentText({ start: 0, text: 'Hello world' }, 60, 16 / 9);
  const preset = PRESETS[1].id;
  const a = changeText(base, { animIn: 'pop', loop: 'pulse', preset, tune: { speed: 1.5 }, shade: { box: { on: true, color: '#000000', opacity: 0.8, round: 0.2, padX: 0.5, padY: 0.3, cover: 'block', border: 0, borderColor: '#ffffff' } } });
  assert.equal(a.item.animIn, 'pop');
  assert.equal(a.item.preset, preset);
  assert.equal(a.item.tune?.speed, 1.5);
  assert.equal(a.item.shade?.box?.on, true);
  const b = changeText(a.item, { shade: { italic: true }, words: { '1': { color: '#ff0000', scale: 1.4 } }, preset: '' });
  assert.equal(b.item.shade?.box?.on, true, 'the box stays when only italic changes');
  assert.equal(b.item.shade?.italic, true);
  assert.equal(b.item.words?.['1']?.color, '#ff0000');
  assert.equal(b.item.preset, undefined);
  const c = changeText(b.item, { animIn: 'Spin out', effect: 'neon' });
  assert.deepEqual(c.ignored, ['animIn']);
  assert.equal(c.item.effect, 'neon');
  assert.throws(() => changeText(base, { id: 'x' }), /cannot change id/);
});

test('moving only the start keeps the length', () => {
  const base = { ...newAgentText({ start: 1, text: 'x' }, 60, 16 / 9), end: 4 };
  const { item } = changeText(base, { start: 10 });
  assert.equal(item.start, 10);
  assert.equal(item.end, 13);
});

test('frame ratios', () => {
  assert.equal(aspectOfRatio('9:16'), 9 / 16);
  assert.equal(aspectOfRatio('source'), 16 / 9);
  assert.equal(aspectOfRatio(undefined), 16 / 9);
});
