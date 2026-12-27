import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { z } from 'zod';
import { COMP_PARTS, registerCompTools } from './compTools.js';
import { registerVideoEditTools } from './videoEditTools.js';

const text = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
const setup = (answer) => {
  const tools = new Map();
  const calls = [];
  const kit = {
    tool: (run) => run,
    text,
    inApp: async (command, args) => {
      calls.push([command, args]);
      return answer(command, args);
    },
    api: async () => ({}),
    FREE: { readOnlyHint: true },
    CHANGE: { readOnlyHint: false },
  };
  const server = { registerTool: (name, spec, run) => tools.set(name, { ...spec, run }) };
  registerCompTools(server, kit);
  registerVideoEditTools(server, kit);
  return { calls, ask: async (name, args) => JSON.parse((await tools.get(name).run(args)).content[0].text), tools };
};
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('each part has an example the engine draws whole, and settings it has', async () => {
  const { ask, tools } = setup(() => ({}));
  const { normalizeComp } = await import('../services/comp/model.ts');
  const { unreadIn } = await import('../services/comp/unread.ts');
  const { checkExpression } = await import('../services/comp/expression.ts');
  const model = read('services/comp/model.ts');
  for (const [part, { what, settings, example }] of Object.entries(COMP_PARTS)) {
    assert.deepEqual(unreadIn(example), [], part);
    assert.equal(normalizeComp(example).layers.length, example.layers.length, part);
    if (part !== 'code') for (const name of Object.keys(settings).flatMap((k) => k.split('/'))) assert.match(model, new RegExp(`\\b${name.trim().split('.').at(-1)}\\?:`), `${part}: ${name}`);
    assert.equal((await ask('dhvani_app_comp_presets', { part })).what, what);
    assert.ok(tools.get('dhvani_app_add_comp').description.includes(part), part);
  }
  assert.equal(checkExpression(COMP_PARTS.code.example.layers[0].transform.position.x), null);
  const { presets } = await ask('dhvani_app_comp_presets', { part: 'particles' });
  assert.deepEqual(Object.keys(presets), ['confetti', 'circle', 'fire', 'smoke', 'water', 'sparks']);
  assert.ok(presets.fire.rate > 0);
});

test('what the engine does not know is named, in a whole comp and in a step', async () => {
  const comp = { w: 100, h: 100, duration: 1, layers: [
    { id: 'a', type: 'solid', solid: { color: '#ffffff', w: 9, h: 9 }, effects: [{ type: 'lensFlare' }, { type: 'glow', p: { strength: 3, radius: 5 } }], surface: 'velvet' },
    { id: 'b', type: 'video' },
    { id: 'c', type: 'shape', particles: { shape: 'rain' }, blend: 'burn' },
  ] };
  let kept = null;
  const { ask } = setup((command, args) => {
    if (command === 'add_text') kept = args.look.comp;
    if (command === 'edit_text' && args.change.comp) kept = args.change.comp;
    return command === 'add_text' ? { id: 't' } : { text: { id: 't', comp: kept } };
  });
  const made = await ask('dhvani_app_add_comp', { start: 0, comp });
  for (const word of ['lensFlare', 'strength', 'velvet', 'video', 'rain', 'burn']) assert.ok(made.ignored.some((s) => s.includes(`"${word}"`)), word);
  assert.equal(made.ignored.length, 6);
  const step = await ask('dhvani_app_edit_comp', { textId: 't', ops: [{ op: 'set', layer: 'a', path: 'effects', value: [{ type: 'lightRays' }] }] });
  assert.ok(step.ignored.some((s) => s.includes('"lightRays"')));
  const fine = await ask('dhvani_app_edit_comp', { textId: 't', ops: [{ op: 'set', layer: 'a', path: 'effects', value: [{ type: 'glow', p: { radius: 9 } }] }, { op: 'set', layer: 'a', path: 'surface', value: 'glass' }] });
  assert.ok(!fine.ignored?.some((s) => /glow|glass/.test(s)));
});

test('every preset is known to the engine in full', async () => {
  const { COMP_PRESETS, buildPreset } = await import('../services/comp/presets.ts');
  const { unreadIn } = await import('../services/comp/unread.ts');
  for (const { id } of COMP_PRESETS) assert.deepEqual(unreadIn(buildPreset(id, { text: 'শান্তি' })), [], id);
});

test('frames come back as pictures, each with what is on screen, and the window knows the command', async () => {
  const { tools, calls } = setup(() => ({ projectId: 'p', width: 1024, height: 576, leadIn: 2, frames: [{ at: 1, jpeg: 'AAAA', caption: 'হ্যাঁ' }, { at: 2, jpeg: 'BBBB' }] }));
  const { run, inputSchema, annotations } = tools.get('dhvani_app_frames');
  const { content } = await run({ times: [1, 2] });
  assert.deepEqual(content.map((c) => c.type), ['text', 'text', 'image', 'text', 'image']);
  assert.deepEqual(content[2], { type: 'image', mimeType: 'image/jpeg', data: 'AAAA' });
  assert.match(content[0].text, /2 s of black/);
  assert.ok(!content[0].text.includes('AAAA') && content[1].text.includes('হ্যাঁ'));
  assert.deepEqual(calls, [['frames', { times: [1, 2] }]]);
  assert.equal(annotations.readOnlyHint, true);
  assert.equal(z.object(inputSchema).safeParse({ times: [1, 2, 3, 4, 5, 6, 7, 8, 9] }).success, false);
  assert.match(read('App.tsx'), /case 'frames'/);
  assert.match(read('mcp/server.js'), /dhvani_app_frames/);
  for (const agent of ['caption-designer', 'motion-copy']) assert.match(read(`.claude/agents/${agent}.md`), /mcp__dhvani__dhvani_app_frames/);
});
