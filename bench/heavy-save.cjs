// Runs bench/heavy-save in the app's own Electron, in a throwaway profile, and
// prints what each edit wrote to disk:
//   npx vite build --config bench/heavy-save.vite.mjs --outDir <dir>
//   npx electron bench/heavy-save.cjs <dir> <profile dir> [video dub bank edits]
// With `reopen` in place of the sizes it opens the project the profile holds
// (made by an older build, too), tries it, and with `kill` ends in the middle
// of a save.
const { app, BrowserWindow } = require('electron');
const { execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');

const args = process.argv.slice(2).filter((a) => !a.endsWith('heavy-save.cjs'));
const [dir, profile, ...sizes] = args;
const [video, dub, bank, edits] = [63, 27, 25, 8].map((d, i) => Number(sizes[i]) || d);
app.setPath('userData', path.resolve(profile));

const written = () => {
  const out = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${process.pid}").WriteTransferCount`]);
  return Number(String(out).trim()) / 1024 / 1024;
};
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const file = path.join(path.resolve(dir), decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

app.whenReady().then(async () => {
  try {
    await new Promise((r) => server.listen(5871, '127.0.0.1', r));
    const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
    await win.loadURL('http://127.0.0.1:5871/bench/heavy-save.html');
    const run = (code) => win.webContents.executeJavaScript(code, true);
    if (sizes[0] === 'reopen') {
      console.log('opened:', JSON.stringify(await run('heavy.open()')), await run('heavy.hashes()'));
      console.log('read back the same:', JSON.stringify(await run('heavy.check()')));
      if (sizes[1] === 'first-kill') {
        // The first save of a project from an older build, cut short.
        run('heavy.edit({ edits: 1, gap: 10, dub: 1, renders: false })').catch(() => {});
        await new Promise((r) => setTimeout(r, 1500 + Number(sizes[2])));
        process.kill(process.pid, 'SIGKILL');
      }
      if (sizes[1] === 'fail') {
        // A save that cannot be written (a clip's file gone from the disk meanwhile): what was there stays.
        const gone = path.join(app.getPath('userData'), 'gone.mp4');
        fs.writeFileSync(gone, Buffer.alloc(3 * 1024 * 1024, 7));
        const cdp = win.webContents.debugger;
        cdp.attach();
        await run("document.body.append(Object.assign(document.createElement('input'), { type: 'file' })), true");
        const { root } = await cdp.sendCommand('DOM.getDocument');
        const { nodeId } = await cdp.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: 'input' });
        await cdp.sendCommand('DOM.setFileInputFiles', { nodeId, files: [gone] });
        await run("window.gone = document.querySelector('input').files[0]; window.gone.size");
        fs.rmSync(gone);
        console.log('file still there:', fs.existsSync(gone));
        console.log('save that cannot be written:', await run('heavy.saveGone()'));
        await win.webContents.reload();
        await new Promise((r) => win.webContents.once('did-finish-load', r));
        console.log('after it:', JSON.stringify(await run('heavy.open()')), await run('heavy.hashes()'));
        console.log('and saves go on:', JSON.stringify(await run('heavy.edit({ edits: 2, gap: 200, dub: 5 })')), JSON.stringify(await run('heavy.check()')));
        return;
      }
      if (sizes[1] === 'kill') {
        run('heavy.saveOn(60)').catch(() => {});
        await new Promise((r) => setTimeout(r, 2500 + Math.random() * 1500));
        process.kill(process.pid, 'SIGKILL');
      }
      const before = written();
      const result = await run('heavy.edit({ edits: 6, gap: 1200, dub: 27, renders: false })');
      console.log('edited:', JSON.stringify({ writtenMB: Math.round(written() - before), ...result }));
      await win.webContents.reload();
      await new Promise((r) => win.webContents.once('did-finish-load', r));
      console.log('after a reload:', JSON.stringify(await run('heavy.open()')), await run('heavy.hashes()'));
      if (sizes[1] === 'all') {
        console.log('undo of a removed clip:', JSON.stringify(await run('heavy.undoClip()')));
        console.log('deleted while saving:', JSON.stringify(await run('heavy.deleteWhileSaving()')));
      }
      return;
    }
    await run(`heavy.make(${JSON.stringify({ video, dub, bank })})`);
    for (const renders of [true, false]) {
      const before = written();
      const result = await run(`heavy.edit(${JSON.stringify({ edits, gap: 1200, dub, renders })})`);
      // The page's own new files pass through this process once too: `dub` each.
      const mb = Math.round(written() - before);
      console.log(JSON.stringify({ projectMB: video + dub + bank, edits, dubEachEdit: renders, writtenMB: mb, perEditMB: Math.round(mb / edits), ...result }));
    }
    console.log('read back the same:', JSON.stringify(await run('heavy.check()')));
  } catch (err) {
    console.error('BENCH FAILED', err);
    process.exitCode = 1;
  } finally {
    app.exit(process.exitCode || 0);
  }
});
