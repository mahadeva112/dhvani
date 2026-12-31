import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { z } from 'zod';
import { createBudget } from './budget.js';
import { qualityOf, registerMoreTools } from './moreTools.js';
import { voiceTrouble } from './voiceIds.js';

const PAID = { readOnlyHint: false };
const setup = ({ answer = () => ({}), api = async () => ({}), budget = createBudget() } = {}) => {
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
      ...budget,
      charged: (cost, what, work) => {
        spent.push([cost, what]);
        return budget.charged(cost, what, work);
      },
      PAID,
      CHANGE: { readOnlyHint: false },
    }
  );
  return { tools, calls, spent };
};
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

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

test('What a voice change really spent is counted in place of its estimate, once', async () => {
  const budget = createBudget(200);
  let lastRun;
  const { tools } = setup({ budget, answer: (_c, a) => (a.action === 'read' ? { projectId: 'p', credits: 120, lines: [{}, {}], ...(lastRun && { lastRun }), userChanged: ['Line 2'] } : { projectId: 'p', started: true }) });
  const change = () => tools.get('dhvani_app_voice_changer').run({ action: 'change', lines: [1, 2], voices: { A: 'v' } });
  // What the user did meanwhile came with the read before it, and is passed on.
  assert.deepEqual((await change()).userChanged, ['Line 2']);
  assert.equal(budget.budgetState().spent, 120);
  // Over the limit until it is known that nothing was changed: the next call hears it from the window.
  await assert.rejects(change(), /Over the credit limit/);
  lastRun = { credits: 0, changed: 0, of: 2 };
  assert.equal((await change()).creditLimit.spent, 120);
  budget.settle('p', 150);
  budget.settle('p', 999);
  budget.settle('p', undefined);
  assert.equal(budget.budgetState().spent, 150);
  assert.deepEqual(budget.budgetState().recent.map((e) => e.spent), [0, 150]);
});

test('A call that fails at once gives its credits back, and the limit can be taken away', async () => {
  const budget = createBudget(100);
  await assert.rejects(budget.charged(60, 'x', async () => { throw new Error('no'); }), /no/);
  assert.deepEqual([budget.budgetState().spent, budget.budgetState().remaining], [0, 100]);
  budget.setLimit(0);
  assert.equal(budget.budgetState().limit, null);
  await budget.charged(5000, 'x', async () => null);
  assert.equal(createBudget(NaN).budgetState().limit, null);
});

test('A voice name in place of an id is refused, with the voices it may mean', () => {
  const voices = [{ id: 'idA', name: 'Asha - warm' }, { id: 'idB', name: 'Bharat - deep' }];
  assert.equal(voiceTrouble(['idA', 'idB'], voices), null);
  assert.match(voiceTrouble(['idA', 'Asha'], voices), /no voice with the id "Asha".*Asha - warm = idA/);
  assert.match(voiceTrouble(['zzzzzzzz9'], voices), /no voice with the id "zzzzzzzz9" on this account\. Nothing was changed/);
  for (const name of ['dhvani_app_set_voices', 'dhvani_dub_start']) {
    const from = read('mcp/server.js').split(`'${name}',\n  {`)[1];
    assert.match(from.slice(0, from.indexOf('server.registerTool(')), /await checkVoiceIds\(voices\)/, name);
  }
});

test('The voice changer says its settings, takes a number for the seed, and no value out of range', async () => {
  const { tools } = setup();
  const schema = z.object(tools.get('dhvani_app_voice_changer').inputSchema);
  const ok = (settings) => schema.safeParse({ action: 'change', settings }).success;
  assert.ok(ok({ seed: 7, stability: 0.4, accent: 'indian', melody: 1, boost: false }));
  for (const wrong of [{ stability: 5 }, { stabilty: 0.4 }, { seed: 1.5 }, { accent: 'french' }, { removeNoise: 'yes' }]) assert.ok(!ok(wrong), JSON.stringify(wrong));
  // The same settings and accents as the app has, and as ElevenLabs is asked for.
  const app = read('components/voiceChanger/settings.ts');
  const given = Object.keys(schema.shape.settings.unwrap().shape);
  const names = [.../^export const DEFAULT_SOUND[^{]*\{([\s\S]*?)^\};/m.exec(app)[1].matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]);
  assert.deepEqual([...given, 'effect'].sort(), names.sort());
  const { STS_ACCENTS } = await import('../server/providers/elevenlabs/speech.js');
  const inApp = [.../VOICE_ACCENTS = \[(.*?)\]/.exec(app)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual([...inApp].sort(), [...STS_ACCENTS].sort());
  for (const accent of STS_ACCENTS) assert.ok(ok({ accent }), accent);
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
