import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { z } from 'zod';
import { qualityOf, registerMoreTools } from './moreTools.js';

const PAID = { readOnlyHint: false };
const setup = ({ answer = () => ({}), api = async () => ({}) } = {}) => {
  const tools = new Map();
  const calls = [];
  const spent = [];
  registerMoreTools(
    { registerTool: (name, spec, run) => tools.set(name, { ...spec, run }) },
    {
      tool: (run) => run,
      text: (value) => value,
      inApp: async (command, args) => {
        calls.push([command, args]);
        return answer(command, args);
      },
      api,
      charged: async (cost, what, work) => {
        spent.push([cost, what]);
        return work(cost);
      },
      budgetState: () => ({ spent: 0 }),
      PAID,
      CHANGE: { readOnlyHint: false },
    }
  );
  return { tools, calls, spent };
};
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('Every tool calls a command the window knows, and every new command has a tool', async () => {
  const { tools, calls } = setup({ answer: () => ({ credits: 0, lines: [] }) });
  const known = [...read('services/agentMore.ts').split('export const AI_MORE')[1].matchAll(/^ {2}(\w+)[:,]/gm)].map((m) => m[1]).filter((n) => n !== 'm');
  assert.ok(known.length >= 21, String(known));
  for (const [name, { run }] of tools) await run(name === 'dhvani_app_import_link' ? { action: 'open', jobId: 'j' } : {});
  assert.deepEqual([...new Set(calls.map(([c]) => c))].sort(), [...known].sort());
});

test('Every tool has a title, a description and arguments that parse', () => {
  const { tools } = setup();
  for (const [name, t] of tools) {
    assert.ok(t.title && t.description.length > 60, name);
    assert.ok(!/undefined|\[object/.test(t.description), name);
    assert.ok(z.object(t.inputSchema), name);
  }
});

test('A format is saved with what it is for, and the tool says how one is picked by it', () => {
  const { tools } = setup();
  const t = tools.get('dhvani_app_formats');
  assert.equal(z.object(t.inputSchema).parse({ action: 'save', name: 'Satsang', uses: 'question and answer reels' }).uses, 'question and answer reels');
  assert.match(t.description, /go by uses[\s\S]*exactly one fits[\s\S]*Never guess/);
});

test('Changing a voice counts its credits first; an effect and reading count none', async () => {
  const { tools, calls, spent } = setup({ answer: (_c, a) => (a.action === 'read' ? { credits: 120, lines: [{}, {}] } : { started: true }) });
  const { run } = tools.get('dhvani_app_voice_changer');
  const done = await run({ action: 'change', lines: [1, 2], voices: { A: 'v' } });
  assert.equal(done.creditsCharged, 120);
  assert.deepEqual(calls.map(([, a]) => a.action), ['read', 'change']);
  await run({ action: 'effect', effect: 'radio' });
  await run({ action: 'read' });
  assert.equal(spent.length, 1);
});

test('A link is looked at, downloaded, opened and tidied away', async () => {
  const asked = [];
  const api = async (at, { method = 'GET', json } = {}) => {
    asked.push([method, at, json]);
    if (at === '/link/info') return { kind: 'youtube', title: 'Talk', seconds: 60, choices: [{ id: '2160', label: '4K', format: 'x', bytes: 9, ext: 'mp4' }, { id: '720', label: '720p', format: 'y', bytes: 3, ext: 'mp4' }] };
    if (at === '/link/jobs') return { id: 'j1' };
    return { state: 'done', got: 3, total: 3 };
  };
  const { tools, calls } = setup({ api, answer: () => ({ projectId: 'p' }) });
  const { run } = tools.get('dhvani_app_import_link');
  assert.equal((await run({ action: 'start', url: 'https://youtu.be/x' })).jobId, 'j1');
  assert.deepEqual(asked[1], ['POST', '/link/jobs', { url: 'https://youtu.be/x', format: 'y', bytes: 3, title: 'Talk', ext: 'mp4' }]);
  assert.equal((await run({ action: 'status', jobId: 'j1' })).state, 'done');
  assert.equal((await run({ action: 'open', jobId: 'j1', dubLanguage: 'Hindi' })).projectId, 'p');
  assert.deepEqual(calls, [['import_link', { jobId: 'j1', dubLanguage: 'Hindi', clickupTaskId: undefined }]]);
  assert.deepEqual(asked.at(-1).slice(0, 2), ['DELETE', '/link/jobs/j1']);
});

test('The quality asked for, else the best up to 1080', () => {
  const choices = [{ id: '1440' }, { id: '1080' }, { id: '720' }, { id: 'audio' }];
  assert.equal(qualityOf(choices).id, '1080');
  assert.equal(qualityOf(choices, '720').id, '720');
  assert.equal(qualityOf([{ id: 'file' }]).id, 'file');
  assert.throws(() => qualityOf(choices, '999'), /1440/);
});

test('The packaged app has the file', () => assert.match(read('electron-builder.yml'), /mcp\/moreTools\.js/));
