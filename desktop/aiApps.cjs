const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * Use DHVANI from AI apps: writes the `dhvani` MCP server into the config file
 * of Claude Desktop, Antigravity, Codex and Cursor, or takes it out again.
 *
 * The server is mcp/server.js shipped inside the app, started by DHVANI's own
 * executable as plain Node (ELECTRON_RUN_AS_NODE), so nobody needs Node
 * installed. Its tools call the backend of the DHVANI that is open.
 *
 * Only the `dhvani` entry is ever touched; everything else in the file stays as
 * it was. A file that cannot be read is left alone and reported. The first time
 * a file is changed, a copy of it is kept beside it (`.bak-dhvani`).
 *
 * An update (or a move) changes where DHVANI.exe is, so every start rewrites
 * the entries this app wrote (`refreshConnections`), never one written by hand.
 */

const SERVER_NAME = 'dhvani';
const BACKUP_SUFFIX = '.bak-dhvani';

/** Claude Desktop's config files: the usual one, and the Microsoft Store build's. */
const claudeFiles = ({ home, env, platform }) => {
  if (platform === 'darwin') return [path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')];
  if (platform !== 'win32') return [path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Claude', 'claude_desktop_config.json')];
  const files = [];
  if (env.APPDATA) files.push(path.join(env.APPDATA, 'Claude', 'claude_desktop_config.json'));
  const packages = env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Packages');
  try {
    for (const name of fs.readdirSync(packages)) {
      if (/^Claude_/i.test(name)) files.push(path.join(packages, name, 'LocalCache', 'Roaming', 'Claude', 'claude_desktop_config.json'));
    }
  } catch {
    // No Store apps folder.
  }
  return files;
};

/**
 * The apps offered. Each one counts as installed when the folder its config
 * lives in is there; the file itself may not be yet.
 */
const CLIENTS = [
  { id: 'claude', label: 'Claude Desktop', format: 'json', files: claudeFiles },
  {
    id: 'antigravity',
    label: 'Antigravity',
    format: 'json',
    files: ({ home }) => [path.join(home, '.gemini', 'antigravity', 'mcp_config.json')],
  },
  { id: 'codex', label: 'Codex', format: 'toml', files: ({ home, env }) => [path.join(env.CODEX_HOME || path.join(home, '.codex'), 'config.toml')] },
  { id: 'cursor', label: 'Cursor', format: 'json', files: ({ home }) => [path.join(home, '.cursor', 'mcp.json')] },
];

const defaultContext = () => ({ home: os.homedir(), env: process.env, platform: process.platform });

/** What an AI app is told to run. */
const entryFor = ({ execPath, serverPath }) => ({
  command: execPath,
  args: [serverPath],
  env: { ELECTRON_RUN_AS_NODE: '1' },
});

const isServerPath = (value) => typeof value === 'string' && /[\\/]mcp[\\/]server\.js$/i.test(value);

/** Written by this app (the executable run as Node on the shipped server), not by hand. */
const isOurs = (entry) =>
  Boolean(entry) && entry.env?.ELECTRON_RUN_AS_NODE === '1' && Array.isArray(entry.args) && isServerPath(entry.args[0]);

const samePath = (a, b) => typeof a === 'string' && typeof b === 'string' && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

const matches = (entry, wanted) =>
  Boolean(entry) && samePath(entry.command, wanted.command) && Array.isArray(entry.args) && samePath(entry.args[0], wanted.args[0]) && isOurs(entry);

// ---------- TOML (Codex): only the [mcp_servers.dhvani] tables are read or rewritten.

const TOML_HEADER = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/;
const DHVANI_TABLE = /^mcp_servers\.(?:dhvani|"dhvani"|'dhvani')(?:\..+)?$/;

const tomlString = (value) =>
  /['\r\n]/.test(value) ? `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\n/g, '\\n')}"` : `'${value}'`;

const tomlValue = (raw) => {
  const text = raw.trim();
  if (text.startsWith("'")) return text.slice(1, text.indexOf("'", 1));
  if (text.startsWith('"')) {
    const m = text.match(/^"((?:[^"\\]|\\.)*)"/);
    return m ? m[1].replace(/\\(["\\nrt])/g, (_all, c) => ({ n: '\n', r: '\r', t: '\t' })[c] ?? c) : '';
  }
  return text;
};

const tomlArray = (raw) => {
  const out = [];
  const re = /'([^']*)'|"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(raw))) out.push(m[1] !== undefined ? m[1] : tomlValue(`"${m[2]}"`));
  return out;
};

/** The file's lines with every [mcp_servers.dhvani…] table taken out, and that entry as read. */
const splitToml = (text) => {
  const kept = [];
  const entry = { env: {} };
  let found = false;
  let inside = null; // null, 'main' or 'env' (or 'other' for a sub-table we drop)
  for (const line of text.split(/\r?\n/)) {
    const header = line.match(TOML_HEADER);
    if (header) {
      const name = header[1].replace(/\s+/g, '');
      if (DHVANI_TABLE.test(name)) {
        found = true;
        inside = /\.env$/.test(name) ? 'env' : /^mcp_servers\.[^.]+$/.test(name) ? 'main' : 'other';
        continue;
      }
      inside = null;
    }
    if (inside) {
      const kv = line.match(/^\s*([A-Za-z0-9_"'-]+)\s*=\s*(.+)$/);
      if (kv) {
        const key = kv[1].replace(/["']/g, '');
        if (inside === 'main' && key === 'command') entry.command = tomlValue(kv[2]);
        if (inside === 'main' && key === 'args') entry.args = tomlArray(kv[2]);
        if (inside === 'env') entry.env[key] = tomlValue(kv[2]);
      }
      continue;
    }
    kept.push(line);
  }
  while (kept.length && kept[kept.length - 1].trim() === '') kept.pop();
  return { kept, entry: found ? entry : null };
};

const tomlBlock = (entry) =>
  [
    `[mcp_servers.${SERVER_NAME}]`,
    `command = ${tomlString(entry.command)}`,
    `args = [${entry.args.map(tomlString).join(', ')}]`,
    'startup_timeout_sec = 30',
    '',
    `[mcp_servers.${SERVER_NAME}.env]`,
    ...Object.entries(entry.env).map(([k, v]) => `${k} = ${tomlString(v)}`),
  ].join('\n');

// ---------- Reading and writing one file.

/** Reads the file: { exists, entry, data|text } or { error }. */
const readConfig = (file, format) => {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { exists: false, entry: null, data: {}, text: '' };
    return { error: `Could not open ${file}: ${err.message}` };
  }
  if (format === 'toml') return { exists: true, text, entry: splitToml(text).entry };
  if (!text.trim()) return { exists: true, entry: null, data: {} };
  try {
    const data = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not a settings object');
    return { exists: true, data, entry: data.mcpServers?.[SERVER_NAME] ?? null };
  } catch (err) {
    return { error: `${path.basename(file)} could not be read (${err.message}), so it was left as it is.` };
  }
};

const writeAtomic = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
};

const keepBackup = (file) => {
  const backup = file + BACKUP_SUFFIX;
  if (fs.existsSync(file) && !fs.existsSync(backup)) fs.copyFileSync(file, backup);
};

/** Puts `entry` in the file, or takes the dhvani entry out when `entry` is null. */
const writeEntry = (file, format, entry) => {
  const read = readConfig(file, format);
  if (read.error) throw new Error(read.error);
  if (!entry && !read.entry) return;
  keepBackup(file);
  if (format === 'toml') {
    const { kept } = splitToml(read.text);
    const parts = kept.length ? [kept.join('\n')] : [];
    if (entry) parts.push(tomlBlock(entry));
    writeAtomic(file, parts.length ? `${parts.join('\n\n')}\n` : '');
    return;
  }
  const data = read.data;
  const servers = data.mcpServers && typeof data.mcpServers === 'object' ? { ...data.mcpServers } : {};
  if (entry) servers[SERVER_NAME] = entry;
  else delete servers[SERVER_NAME];
  writeAtomic(file, `${JSON.stringify({ ...data, mcpServers: servers }, null, 2)}\n`);
};

// ---------- What the page asks for.

const clientFiles = (client, ctx) => client.files(ctx);

/** Each app: installed, connected, and whether the entry runs this DHVANI. */
const listConnections = (paths, ctx = defaultContext()) => {
  const wanted = entryFor(paths);
  return CLIENTS.map((client) => {
    const files = clientFiles(client, ctx);
    const present = files.filter((file) => fs.existsSync(path.dirname(file)));
    const file = present[0] ?? files[0];
    const read = file ? readConfig(file, client.format) : { entry: null };
    const entry = read.entry;
    return {
      id: client.id,
      label: client.label,
      installed: present.length > 0,
      file,
      connected: Boolean(entry),
      current: matches(entry, wanted),
      ownedByHand: Boolean(entry) && !isOurs(entry),
      error: read.error ?? null,
    };
  });
};

const findClient = (id) => {
  const client = CLIENTS.find((c) => c.id === id);
  if (!client) throw new Error(`Unknown app: ${id}`);
  return client;
};

/** Writes DHVANI into every config file the app has here (or its usual one). */
const connect = (id, paths, ctx = defaultContext()) => {
  const client = findClient(id);
  const files = clientFiles(client, ctx);
  const present = files.filter((file) => fs.existsSync(path.dirname(file)));
  for (const file of present.length ? present : files.slice(0, 1)) writeEntry(file, client.format, entryFor(paths));
};

const disconnect = (id, ctx = defaultContext()) => {
  const client = findClient(id);
  for (const file of clientFiles(client, ctx)) {
    if (fs.existsSync(file)) writeEntry(file, client.format, null);
  }
};

/** At start: points every entry this app wrote at where DHVANI is now. Returns the apps changed. */
const refreshConnections = (paths, ctx = defaultContext()) => {
  const wanted = entryFor(paths);
  const changed = [];
  for (const client of CLIENTS) {
    for (const file of clientFiles(client, ctx)) {
      const read = readConfig(file, client.format);
      if (read.error || !isOurs(read.entry) || matches(read.entry, wanted)) continue;
      try {
        writeEntry(file, client.format, wanted);
        changed.push(client.id);
      } catch {
        // Left as it was; the window shows it as out of date.
      }
    }
  }
  return changed;
};

module.exports = { CLIENTS, entryFor, isOurs, splitToml, tomlBlock, readConfig, listConnections, connect, disconnect, refreshConnections, BACKUP_SUFFIX };
