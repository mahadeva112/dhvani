// Opens a build of the app in its own Electron, in a throwaway profile, with a
// made-up dub in it, for bench/edit-smooth.mjs to drive and measure:
//   npx vite build --config bench/edit-smooth.vite.mjs --outDir <dir>
//   PORT=8791 DHVANI_CONFIG_DIR=<empty dir> node server/index.js
//   npx electron bench/edit-smooth.cjs <dir> <profile dir> <debug port> [backend port]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');

const [dir, profile, debug, backend = '8791'] = process.argv.slice(2).filter((a) => !a.endsWith('edit-smooth.cjs'));
app.setPath('userData', path.resolve(profile));
app.commandLine.appendSwitch('remote-debugging-port', debug);
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
// Drawn at the screen's full rate, but beyond its edge: a hidden window draws one frame a second.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api')) {
    const up = http.request({ host: '127.0.0.1', port: Number(backend), path: req.url, method: req.method, headers: req.headers }, (r) => (res.writeHead(r.statusCode, r.headers), r.pipe(res)));
    up.on('error', () => res.writeHead(502).end());
    return req.pipe(up);
  }
  const at = decodeURIComponent(req.url.split('?')[0]);
  const file = path.join(path.resolve(dir), at === '/' ? 'index.html' : at);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
app.on('window-all-closed', () => app.quit());
app.whenReady().then(async () => {
  await new Promise((r) => server.listen(Number(debug) + 1000, '127.0.0.1', r));
  const win = new BrowserWindow({ show: false, x: -6000, y: 0, width: 1920, height: 1040, skipTaskbar: true, focusable: false, webPreferences: { backgroundThrottling: false } });
  win.webContents.setAudioMuted(true);
  await win.loadURL(`http://127.0.0.1:${Number(debug) + 1000}/bench/edit-smooth.html`);
  win.showInactive();
  console.log('ready');
});
