const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ai = require('./aiApps.cjs');

const tmpHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-aiapps-'));
const ctxFor = (home) => ({ home, env: { APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local') }, platform: 'win32' });
const paths = { execPath: 'C:\\Apps\\DHVANI\\DHVANI.exe', serverPath: 'C:\\Apps\\DHVANI\\resources\\app\\mcp\\server.js' };
const moved = { execPath: 'C:\\Apps\\DHVANI-2\\DHVANI.exe', serverPath: 'C:\\Apps\\DHVANI-2\\resources\\app\\mcp\\server.js' };
const byId = (list, id) => list.find((a) => a.id === id);

test('connect keeps the rest of a JSON config and writes a backup once', () => {
  const home = tmpHome();
  const ctx = ctxFor(home);
  const file = path.join(home, 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ preferences: { x: 1 }, mcpServers: { other: { command: 'a' } } }));

  assert.equal(byId(ai.listConnections(paths, ctx), 'claude').installed, true);
  ai.connect('claude', paths, ctx);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(data.preferences, { x: 1 });
  assert.deepEqual(data.mcpServers.other, { command: 'a' });
  assert.deepEqual(data.mcpServers.dhvani, ai.entryFor(paths));
  assert.ok(fs.existsSync(file + ai.BACKUP_SUFFIX));
  const claude = byId(ai.listConnections(paths, ctx), 'claude');
  assert.equal(claude.connected, true);
  assert.equal(claude.current, true);

  ai.disconnect('claude', ctx);
  const after = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(after.mcpServers.dhvani, undefined);
  assert.deepEqual(after.mcpServers.other, { command: 'a' });
});

test('a broken JSON file is never overwritten', () => {
  const home = tmpHome();
  const ctx = ctxFor(home);
  const file = path.join(home, '.cursor', 'mcp.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{ "mcpServers": ');
  assert.throws(() => ai.connect('cursor', paths, ctx), /could not be read/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ "mcpServers": ');
  assert.ok(byId(ai.listConnections(paths, ctx), 'cursor').error);
});

test('Codex TOML: other tables stay, the dhvani tables are replaced and removed', () => {
  const home = tmpHome();
  const ctx = ctxFor(home);
  const file = path.join(home, '.codex', 'config.toml');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const before = [
    'model = "gpt"',
    '',
    '[mcp_servers.node_repl]',
    "command = 'x.exe'",
    '',
    '[mcp_servers.dhvani]',
    "command = 'old.exe'",
    "args = ['D:\\old\\server.js']",
    '',
    '[projects.\'d:\\x\']',
    'trust_level = "trusted"',
  ].join('\n');
  fs.writeFileSync(file, before);

  ai.connect('codex', paths, ctx);
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /\[mcp_servers\.node_repl\]\ncommand = 'x\.exe'/);
  assert.match(text, /\[projects\.'d:\\x'\]\ntrust_level = "trusted"/);
  assert.doesNotMatch(text, /old\.exe/);
  assert.equal(text.match(/\[mcp_servers\.dhvani\]/g).length, 1);
  const entry = ai.splitToml(text).entry;
  assert.equal(entry.command, paths.execPath);
  assert.deepEqual(entry.args, [paths.serverPath]);
  assert.equal(entry.env.ELECTRON_RUN_AS_NODE, '1');
  assert.equal(byId(ai.listConnections(paths, ctx), 'codex').current, true);

  ai.disconnect('codex', ctx);
  const gone = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(gone, /dhvani/);
  assert.match(gone, /node_repl/);
  assert.match(gone, /trust_level/);
});

test('TOML paths with an apostrophe use an escaped basic string', () => {
  const odd = { execPath: "C:\\Users\\O'Neil\\DHVANI.exe", serverPath: "C:\\Users\\O'Neil\\app\\mcp\\server.js" };
  const entry = ai.splitToml(ai.tomlBlock(ai.entryFor(odd))).entry;
  assert.equal(entry.command, odd.execPath);
  assert.deepEqual(entry.args, [odd.serverPath]);
});

test('refresh moves only the entries this app wrote', () => {
  const home = tmpHome();
  const ctx = ctxFor(home);
  ai.connect('antigravity', paths, ctx);
  const cursor = path.join(home, '.cursor', 'mcp.json');
  fs.mkdirSync(path.dirname(cursor), { recursive: true });
  const byHand = { mcpServers: { dhvani: { command: 'node', args: ['D:\\src\\mcp\\server.js'] } } };
  fs.writeFileSync(cursor, JSON.stringify(byHand));

  assert.deepEqual(ai.refreshConnections(moved, ctx), ['antigravity']);
  const list = ai.listConnections(moved, ctx);
  assert.equal(byId(list, 'antigravity').current, true);
  assert.equal(byId(list, 'cursor').ownedByHand, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(cursor, 'utf8')), byHand);
  assert.deepEqual(ai.refreshConnections(moved, ctx), []);
});

test('an app whose folder is missing shows as not installed and connect creates its file', () => {
  const home = tmpHome();
  const ctx = ctxFor(home);
  assert.equal(byId(ai.listConnections(paths, ctx), 'antigravity').installed, false);
  ai.connect('antigravity', paths, ctx);
  assert.equal(byId(ai.listConnections(paths, ctx), 'antigravity').current, true);
});
