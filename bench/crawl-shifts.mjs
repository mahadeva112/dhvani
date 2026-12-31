// Opens a page, presses its buttons one by one, and tells what moved by itself:
// Chrome's own layout-shift entries, leaving out the half second after a press
// (that is the press's own doing). The page's calls never leave it: each gets a
// made-up answer after a while, good or bad, so what loads, fails and comes
// late is seen too. Needs the bench server, as bench/no-shift.mjs does.
// The run-first may set window.__scope, a selector: only what is in there is pressed (windows it opens too).
//   node bench/crawl-shifts.mjs <base> <seconds a page> "<name>|<path>|<js run first>" …
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [base, seconds, ...jobs] = process.argv.slice(2);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const browser = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p));

/** Put in before the page's own code: made-up answers, no dialogs, and the shifts as they come. */
const BEFORE = `(() => {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const away = /^https?:\\/\\/(?!127|localhost)/.test(url);
    if (!away && !/\\/api\\//.test(url)) return real(input, init);
    // Lists that need an account: made-up ones, as they would come.
    const made = window.__made(url, init?.method ?? 'GET');
    if (made) return new Promise((r) => setTimeout(() => r(new Response(JSON.stringify(made), { headers: { 'content-type': 'application/json' } })), 900));
    // Reads, and what is only worked out, come from the test backend, late; what writes, sends or costs never leaves the page.
    const reads = !away && ((init?.method ?? 'GET') === 'GET' || /\\/sync\\/(preview|place|words)/.test(url));
    const [answer] = await Promise.all([reads ? real(input, init).catch(() => null) : null, new Promise((r) => setTimeout(r, /\\/(health|settings)$/.test(url) && !window.__crawl ? 0 : 900))]);
    return answer ?? new Response(JSON.stringify({ error: 'The service did not answer. Try again in a moment.' }), { status: 502, headers: { 'content-type': 'application/json' } });
  };
  const task = (i) => ({ id: 't' + i, name: 'A talk to dub, number ' + i, url: 'https://app.clickup.com/t/t' + i, status: i % 3 ? 'to do' : 'in progress', statusColor: '#7b68ee', due: '2027-01-1' + (i % 9), listId: 'l' + (i % 2), kind: i % 2 ? 'Video' : 'Reel', link: '', video: { id: '', platform: '', channel: '' }, scriptLink: '', language: i % 2 ? 'Hindi' : 'Bengali', englishTitle: 'A talk ' + i, localTitle: '', thumbnailText: '', logsFieldId: 'f1', logs: '', archive: { category: '', fields: {} }, assignees: [{ name: 'Person ' + (i % 3), initials: 'P' + (i % 3), color: '#4c59d0' }], fields: [{ id: 'f1', name: 'Logs (Hindi)', type: 'text', text: 'Dubbed', language: 'Hindi', editable: true }, { id: 'f2', name: 'Editor', type: 'text', text: '', language: '', editable: true }], timeSpent: i * 600000, teamId: 'x', updatedAt: Date.now() });
  const note = { id: 'c1', text: 'Please check the title.', user: 'Person 1', initials: 'P1', color: '#4c59d0', at: Date.now() };
  window.__made = (url, method) => {
    const path = url.replace(/^.*\\/api/, '').replace(/\\?.*$/, '');
    if (path === '/clickup/setup') return { connected: true, viewId: 'v', user: 'Person 1' };
    if (path === '/clickup/tasks') return { tasks: Array.from({ length: 24 }, (_, i) => task(i + 1)), statuses: ['to do', 'in progress', 'done'].map((status) => ({ status, color: '#7b68ee', type: 'custom' })), viewId: 'v' };
    if (/^\\/clickup\\/task\\/[^/]+\\/comments?$/.test(path)) return { comments: [note, { ...note, id: 'c2' }] };
    if (/^\\/clickup\\/task\\/[^/]+\\/time/.test(path)) return { total: 5400000, entries: [{ id: 'e1', start: Date.now() - 9e6, duration: 5400000, running: false, note: '', user: 'Person 1', taskId: 't1' }], running: null };
    if (/^\\/clickup\\/task\\//.test(path)) return { task: task(1), statuses: [{ status: 'to do', color: '#7b68ee', type: 'custom' }] };
    if (path === '/elevenlabs/voices' && method === 'GET') return { voices: Array.from({ length: 40 }, (_, i) => ({ voice_id: 'v' + i, name: ['Asha', 'Ravi', 'Mira', 'Kabir'][i % 4] + ' ' + i, category: i % 2 ? 'professional' : 'cloned', labels: { gender: i % 2 ? 'male' : 'female', age: 'middle_aged', accent: 'indian', language: 'hi' }, preview_url: '' })) };
    return null;
  };
  window.confirm = () => true; window.alert = () => {}; window.prompt = () => null; window.open = () => null;
  window.__shifts = []; window.__press = { at: 0, what: 'opening' };
  const name = (el) => { const e = el?.nodeType === 1 ? el : el?.parentElement; if (!e) return '?'; const t = (e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 46); return e.tagName.toLowerCase() + ' "' + t + '"'; };
  new PerformanceObserver((list) => {
    for (const s of list.getEntries()) {
      if (s.hadRecentInput || s.startTime - window.__press.at < 550) continue;
      // A dot running along a line, a turning ring, a sliding meter: meant to move.
      const moved = s.sources.filter((x) => x.node && !(x.node.nodeType === 1 ? x.node : x.node.parentElement)?.closest('.api-flow-dot, .animate-spin, [data-moves]')).map((x) => ({ what: name(x.node), dx: Math.round(x.currentRect.x - x.previousRect.x), dy: Math.round(x.currentRect.y - x.previousRect.y) })).filter((x) => Math.abs(x.dx) > 1 || Math.abs(x.dy) > 1);
      if (moved.length) window.__shifts.push({ after: window.__press.what, ms: Math.round(s.startTime - window.__press.at), moved });
    }
  }).observe({ type: 'layout-shift', buffered: true });
})()`;
/** What can be pressed now: in the front window alone while one is open; what closes it last. */
const HELP = `(() => {
  const label = (b) => (b.getAttribute('aria-label') || b.title || b.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 60);
  const shown = (b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
  const front = () => { const open = [...document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"]')].filter((d) => shown(d) && d.getAttribute('aria-label') !== 'Video edit'); return open[open.length - 1] ?? (window.__scope && document.querySelector(window.__scope)) ?? document; };
  const all = () => [...front().querySelectorAll('button, [role="tab"], [role="switch"], [role="radio"], [role="menuitem"], [role="option"], summary')].filter((b) => shown(b) && !(window.__scope && b.closest('nav[aria-label="Panels"], #app-header')) && !b.disabled && getComputedStyle(b).visibility !== 'hidden');
  const leaves = /^(close|cancel|done|dismiss|not now|back)\\b/i, never = /^(unpick|inspector full|library full|new\\b|new dub|delete|remove project|minimize|maximize)/i;
  // Of many alike side by side (days, letters, voices, looks) the first two will do.
  const alike = () => { const kin = new Map(); return all().filter((b) => { const box = b.parentElement?.children.length > 4 ? b.parentElement : b.parentElement?.parentElement; const key = box?.children.length > 4 && b.getAttribute('role') !== 'tab' && !b.closest('nav, header, footer, [role="tablist"]') ? box : b; const n = (kin.get(key) ?? 0) + 1; kin.set(key, n); return n <= (b.getAttribute('role') === 'option' ? 2 : 5); }); };
  window.__crawl = {
    list: () => { const l = [...new Set(alike().map(label).filter((t) => t && !never.test(t)))]; return [...l.filter((t) => !leaves.test(t)), ...l.filter((t) => leaves.test(t))]; },
    press: (want) => { const b = all().find((x) => label(x) === want); if (!b) return false; window.__press = { at: performance.now(), what: want }; b.click(); return true; },
    out: () => { const d = front(); if (d === document || (window.__scope && d === document.querySelector(window.__scope))) return false; window.__press = { at: performance.now(), what: 'Esc' }; const b = all().find((x) => leaves.test(label(x))); if (b) b.click(); else (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); return true; },
  };
})()`;

const crawl = async (job) => {
  const [name, url, ...rest] = job.split('|');
  const first = rest.join('|');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-no-shift-'));
  const chrome = spawn(browser, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
  try {
    const file = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 150 && !fs.existsSync(file); i++) await wait(100);
    await wait(200);
    const port = fs.readFileSync(file, 'utf8').split('\n')[0];
    let target = null;
    for (let i = 0; i < 20 && !target; i++) target = (await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => [])).find((t) => t.type === 'page') ?? (await wait(250), null);
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok) => { ws.onopen = ok; });
    let n = 0;
    const waiting = new Map();
    ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) (waiting.get(m.id)?.(m.result), waiting.delete(m.id)); };
    const send = (method, params = {}) => Promise.race([new Promise((ok) => { waiting.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); }), wait(12_000)]);
    const js = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }))?.result?.value;
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 820, deviceScaleFactor: 1, mobile: false });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: BEFORE });
    const open = async () => {
      await send('Page.navigate', { url: base + url });
      await wait(3500);
      await js('document.fonts.ready.then(() => true)');
      await js(HELP);
      if (first) (await js(first), await wait(1500));
      // window.__click = [x, y]: a real press of the mouse there, to pick a clip or a line.
      const at = await js('window.__click ?? null');
      if (at) {
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
        await wait(900);
      }
      // The fonts and the first drawing are the opening's own; measured from here.
      await js(`window.__shifts.length = 0; window.__press = { at: performance.now() - 550, what: 'opening' }; true`);
      await wait(1500);
    };
    await open();
    if (process.env.PICTURES) fs.writeFileSync(path.join(process.env.PICTURES, `crawl-${name.replace(/[^\w]+/g, '-')}.png`), Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
    const seen = new Map();
    const collect = async () => {
      for (const s of (await js('window.__shifts.splice(0)')) ?? []) for (const m of s.moved) {
        const key = `${s.after} → ${m.what}`;
        if (!seen.has(key)) seen.set(key, `after "${s.after}" (+${s.ms} ms): ${m.what} x ${m.dx}, y ${m.dy}`);
      }
    };
    await collect();
    const opening = seen.size;
    // PRESSED=<file>: what was pressed is kept there, and a page crawled again goes on from it.
    const before = process.env.PRESSED && fs.existsSync(process.env.PRESSED) ? fs.readFileSync(process.env.PRESSED, 'utf8').split('\n## ').filter((part) => part.startsWith(`${name}\n`)).flatMap((part) => part.split('\n')[1].split(' | ')) : [];
    const done = new Set(before);
    const until = Date.now() + Number(seconds) * 1000;
    let idle = 0;
    while (Date.now() < until) {
      const next = ((await js('window.__crawl.list()')) ?? []).find((b) => !done.has(b));
      if (next) {
        done.add(next);
        if (await js(`window.__crawl.press(${JSON.stringify(next)})`)) await wait(1500);
      } else if (await js('window.__crawl.out()')) {
        await wait(500);
        if (++idle > 12) break;
      } else {
        // Everything here pressed: once more from the start, for what only shows there.
        if ((idle += 5) > 12) break;
        await open();
      }
      await collect();
    }
    if (process.env.PRESSED) fs.appendFileSync(process.env.PRESSED, `\n## ${name}\n${[...done].slice(before.length).join(' | ')}\n`);
    console.log(`\n## ${name}: ${done.size - before.length} pressed, ${seen.size} moved (${opening} on opening)`);
    const byPress = new Map();
    for (const line of seen.values()) { const k = line.split('): ')[0]; (byPress.get(k) ?? byPress.set(k, []).get(k)).push(line.split('): ')[1]); }
    for (const [k, list] of byPress) console.log(`  ${k}): ${list.slice(0, 3).join(' · ')}${list.length > 3 ? ` · +${list.length - 3}` : ''}`);
  } catch (error) {
    console.log(`\n## ${name}: FAILED ${error.message}`);
  } finally {
    chrome.kill();
    await wait(400);
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { /* the system's temp cleaning takes it */ }
  }
};

await Promise.all(jobs.map(crawl));
