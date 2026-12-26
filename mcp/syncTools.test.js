import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { z } from 'zod';
import { registerSyncTools } from './syncTools.js';

const tools = new Map();
const calls = [];
registerSyncTools(
  { registerTool: (name, spec, run) => tools.set(name, { ...spec, run }) },
  { tool: (run) => run, text: (v) => v, inApp: async (c, a) => (calls.push([c, a]), {}), CHANGE: {}, PAID: {} }
);
const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');

test('each tool calls its command in the window, and the window knows it', async () => {
  for (const { run } of tools.values()) await run({});
  assert.deepEqual(calls.map(([c]) => c), ['sync_settings', 'tune_sync', 'balance_lines']);
  const app = read('../App.tsx');
  for (const [c] of calls) assert.ok(app.includes(`case '${c}'`), c);
});

test('the shapes are checked', () => {
  const settings = z.object(tools.get('dhvani_app_sync_settings').inputSchema);
  assert.equal(settings.safeParse({ set: { preset: 'short', join: { preserveLongPauses: true, protectedPause: 0.6 } } }).success, true);
  assert.equal(settings.safeParse({ set: { preset: 'tight' } }).success, false);
  assert.equal(z.object(tools.get('dhvani_app_balance_lines').inputSchema).safeParse({ keep: [0] }).success, false);
});

test('the server registers them, the packaged app has the file, and the sync agent may use them', () => {
  assert.match(read('./server.js'), /registerSyncTools\(server/);
  assert.match(read('../electron-builder.yml'), /mcp\/syncTools\.js/);
  const agent = read('../.claude/agents/sync-expert.md');
  for (const name of tools.keys()) assert.ok(agent.includes(`mcp__dhvani__${name}`), name);
});
