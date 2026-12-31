// Makes what comes and goes by itself in the app come and go, and tells what
// that moved (user rule, 2026-12-31: nothing may). Needs the bench pages, and
// Chrome or Edge, which it opens hidden with an empty profile of its own:
//   npx vite --port 5188            (BACKEND_PORT and DHVANI_CONFIG_DIR of a test backend)
//   node bench/no-shift.mjs [http://127.0.0.1:5188] [folder for pictures]
// Ends with 1 when anything moved.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [base = 'http://127.0.0.1:5188', shots = '', only = ''] = process.argv.slice(2);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const browser = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && fs.existsSync(p));
if (!browser) throw new Error('No Chrome or Edge found: set CHROME_PATH.');

const chip = (id, at, end) => `{ id: '${id}', kind: 'line', title: 'Line ${id}', what: 'Moved 0.9 s earlier', at: ${at}, end: ${end}, was: null, picture: true, parts: [], time: Date.now() }`;
/** [what happens, what makes it happen, how long to wait]; `b` is the page's window.benchShift. */
const VIDEO_EDIT = [
  ['nothing', '', 400],
  ['a long save', `b.save('saving')`, 1300],
  ['a save that failed', `b.save('error')`],
  ['saved', `b.save('saved')`],
  ['the history at 1000 steps', `b.steps(1000)`],
  ['a long message', `b.notice('One line was voiced again, so its hand edits were dropped. '.repeat(5))`],
  ['the message gone', `b.notice('')`],
  ['an AI app begins', `b.ai.begin('bench', 'Bench', 'Claude', 'Placing the lines')`],
  // While Follow is on the timeline goes where it works, as asked; what the rest does is measured without.
  ['Follow let go', `b.ai.follow(false)`],
  ['its first changes', `b.ai.changed('bench', 'Bench', 'Claude', [${chip('a', 2, 5)}, ${chip('b', 20, 23)}])`],
  ['more rows of them', `b.ai.changed('bench', 'Bench', 'Claude', [${chip('c', 3, 7)}, ${chip('d', 4, 8)}])`],
  ['a message while it works', `b.notice('V1 cut at 00:01:28:24.')`],
  ['a failed save while it works', `b.save('error')`],
  ['it is paused', `(b.save('saved'), b.notice(''), b.ai.pause(true))`],
  ['it goes on', `b.ai.pause(false)`],
  ['its work is kept', `b.ai.keep('bench')`],
];
const RAIL = (name) => [`the ${name} page opened`, `[...document.querySelectorAll('nav[aria-label="Panels"] button')].find((x) => (x.getAttribute('aria-label') || x.title).startsWith('${name}')).click()`, 900];
const AUDIO_EDIT = [
  ['nothing', '', 400],
  ['a long save', `b.save('saving')`, 1300],
  ['a save that failed', `b.save('error')`],
  ['saved', `b.save('saved')`],
  ['a long message', `b.notice('One line was voiced again, so its hand edits were dropped. '.repeat(5))`],
  ['the message gone', `b.notice('')`],
];
const prep = (more) => `b.set({ tags: { state: 'listening', heard: 1, total: 6, toHear: 5, someHeard: true, lines: 60, linesLeft: 50, startedAt: Date.now(), justDone: false, onDoneSeen: () => b.set({ tags: null }), onCancel: () => {}, onStart: () => {}, ...${more} } })`;
const REVIEW = [
  ['nothing', '', 400],
  ['three lines changed', `b.set({ changed: 3 })`],
  ['120 lines changed', `b.set({ changed: 120 })`],
  ['none changed', `b.set({ changed: 0 })`],
  ['the balance arrives', `b.set({ quota: { used: 400000, limit: 6300000 } })`],
  ['less is left', `b.set({ quota: { used: 6299100, limit: 6300000 } })`],
  ['another job starts', `b.set({ chip: true })`],
  ['a save that failed', `b.set({ note: true })`],
  ['it saves again', `b.set({ note: false, chip: false })`],
  ['tags are being heard', prep('{}')],
  ['more of them heard', prep('{ heard: 5, linesLeft: 2 }')],
  ['the tags are ready', prep("{ state: 'ready', justDone: true }")],
  ['nothing left to say of them', `b.set({ tags: null })`],
  ['a translation runs', `b.set({ translating: { done: 1, total: 6, preview: 'तो यह सब कैसे शुरू हुआ?' } })`],
  ['its next batch', `b.set({ translating: { done: 4, total: 6, preview: 'तो यह सब कैसे शुरू हुआ? '.repeat(30) } })`],
  ['it is done', `b.set({ translating: null })`],
  ['a word of the original picked', `document.querySelector('[id^="cue-card-"] [data-word], [id^="cue-card-"] [role="button"]')?.click()`],
];
const PAGES = [
  { name: 'Video edit', at: '/bench/video-edit.html?real', steps: VIDEO_EDIT, sizes: [[1920, 1040], [1366, 768], [1024, 700]] },
  { name: 'Video edit, Audio page', at: '/bench/video-edit.html?real', before: [RAIL('Audio')], steps: VIDEO_EDIT, sizes: [[1280, 800], [1024, 700]] },
  { name: 'Audio edit', at: '/bench/audio-edit.html?bar', steps: AUDIO_EDIT, sizes: [[1920, 1040], [1024, 700]] },
  { name: 'Review', at: '/bench/review-page.html', steps: REVIEW, sizes: [[1920, 1040], [1366, 768], [1024, 700]] },
];

/** A hidden browser of its own for each page: only a browser's front page is drawn, and only what is drawn can be measured. */
const openPage = async (url, width, height) => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-no-shift-'));
  const chrome = spawn(browser, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${width},${height}`, '--no-first-run', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
  const close = async () => {
    chrome.kill();
    await wait(400);
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // The system's own temp cleaning takes it.
    }
  };
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await wait(100);
    await wait(200);
    const port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]);
    let target = null;
    for (let i = 0; i < 20 && !target; i++) {
      const open = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => []);
      target = open.find((t) => t.type === 'page') ?? (await wait(250), null);
    }
    if (!target) throw new Error('the browser did not open');
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
    let n = 0;
    const waiting = new Map();
    socket.onmessage = ({ data }) => {
      const answer = JSON.parse(data);
      if (answer.id) (waiting.get(answer.id)?.(answer), waiting.delete(answer.id));
    };
    const send = (method, params = {}) => new Promise((ok, no) => {
      const id = ++n;
      const late = setTimeout(() => no(new Error(`${method} did not answer in 15 s`)), 15_000);
      waiting.set(id, (answer) => (clearTimeout(late), answer.error ? no(new Error(answer.error.message)) : ok(answer.result)));
      socket.send(JSON.stringify({ id, method, params }));
    });
    const js = async (expression) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    };
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url });
    return { js, close, picture: async () => Buffer.from((await send('Page.captureScreenshot')).data, 'base64') };
  } catch (error) {
    await close();
    throw error;
  }
};

const run = async ({ name, at, before = [], steps }, [width, height]) => {
  const lines = [];
  let bad = 0;
  let page = null;
  try {
    page = await openPage(base + at, width, height);
    for (let i = 0; i < 100 && !(await page.js('Boolean(window.benchShift)').catch(() => false)); i++) await wait(250);
    if (!(await page.js('Boolean(window.benchShift)'))) throw new Error('the page did not open');
    for (const [, code, ms] of before) await page.js(`window.benchShift.moved(() => { ${code} }, ${ms})`);
    // Measured once the page has come to rest: the video's shape and the fonts come a moment after it.
    for (let i = 0, still = 0; i < 25 && still < 3; i++) still = (await page.js('window.benchShift.moved(() => {}, 400)')).length ? 0 : still + 1;
    for (const [what, code, ms = 300] of steps ?? (await page.js('window.benchShift.list'))) {
      const out = await page.js(`(() => { const b = window.benchShift; return b.moved(() => { ${code || ''} }, ${ms}); })()`);
      bad += out.length;
      lines.push(`  ${out.length ? 'MOVED' : 'ok   '} ${what}${out.slice(0, 6).map((m) => `\n          ${m.what}: ${m.by}`).join('')}${out.length > 6 ? `\n          and ${out.length - 6} more` : ''}`);
      if (shots) fs.writeFileSync(path.join(shots, `${name}-${width}-${what}.png`.replace(/[^\w.-]+/g, '-')), await page.picture());
    }
  } catch (error) {
    bad += 1;
    lines.push(`  FAILED ${error.message}`);
  }
  await page?.close();
  console.log(`${name} ${width}×${height}\n${lines.join('\n')}\n`);
  return bad;
};

if (shots) fs.mkdirSync(shots, { recursive: true });
const all = await Promise.all(PAGES.filter((page) => page.name.startsWith(only)).flatMap((page) => page.sizes.map((size) => run(page, size))));
const bad = all.reduce((sum, n) => sum + n, 0);
console.log(bad ? `${bad} moved.` : 'Nothing moved.');
process.exit(bad ? 1 : 0);
