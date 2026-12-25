import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { z } from 'zod';
import { registerWorkTools } from './workTools.js';

const setup = (answer) => {
  const tools = new Map();
  const calls = [];
  registerWorkTools(
    { registerTool: (name, spec, run) => tools.set(name, { ...spec, run }) },
    { tool: (run) => run, text: (v) => v, inApp: async (c, a) => (calls.push([c, a]), answer(c, a)), CHANGE: { readOnlyHint: false }, stepMs: 1 }
  );
  return { tools, calls };
};

test('A question is asked once and its answer waited for', async () => {
  let n = 0;
  const { tools, calls } = setup((c) => (c === 'ask' ? { askId: 'q1' } : ++n < 3 ? { state: 'waiting' } : { state: 'answered', answer: 'Read again' }));
  const got = await tools.get('dhvani_app_ask').run({ question: 'Read line 5 again (40 credits)?', choices: ['Read again', 'Leave it'] });
  assert.equal(got.answer, 'Read again');
  assert.deepEqual(calls.map(([c]) => c), ['ask', 'ask_state', 'ask_state', 'ask_state']);
});

test('No answer in time gives the askId back; asking with it asks nothing new', async () => {
  const { tools, calls } = setup((c) => (c === 'ask' ? { askId: 'q1' } : { state: 'waiting' }));
  const ask = tools.get('dhvani_app_ask').run;
  const got = await ask({ question: 'Sure?', choices: ['Yes', 'No'], waitSeconds: 0 });
  assert.deepEqual([got.askId, got.state], ['q1', 'waiting']);
  await ask({ askId: 'q1', waitSeconds: 0 });
  assert.equal(calls.filter(([c]) => c === 'ask').length, 1);
  await assert.rejects(() => ask({ waitSeconds: 0 }), /Give a question/);
});

test('The window knows the commands, and the shapes are checked', () => {
  const { tools } = setup(() => ({}));
  const app = fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  for (const c of ['plan', 'ask', 'ask_state']) assert.ok(app.includes(`tool === '${c}'`), c);
  const plan = z.object(tools.get('dhvani_app_plan').inputSchema);
  assert.equal(plan.safeParse({ steps: [{ what: 'Move line 5', line: 5 }] }).success, true);
  assert.equal(plan.safeParse({ steps: [{ line: 5 }] }).success, false);
  const ask = z.object(tools.get('dhvani_app_ask').inputSchema);
  assert.equal(ask.safeParse({ question: 'x', choices: ['one'] }).success, false);
});

test('The packaged app has the file', () => assert.match(readFileSync(new URL('../electron-builder.yml', import.meta.url), 'utf8'), /mcp\/workTools\.js/));
