// Does the MP4 show what the viewer showed? Puts one thing of each kind on a
// made-up timeline in the real app, takes the viewer's picture of each, makes
// the MP4 once, and compares the two, frame by frame:
//   npm run build && node bench/same-picture.mjs [--only name,name] [--pictures folder]
//     [--v1 camera|upright|wide]
// With --v1 the video itself is a camera's file the browser cannot show, so the
// viewer plays its light copy: 1080p ProRes, the same filmed upright, or an MXF
// with wide pixels. The MP4 must then be as large as the file and as sharp.
// It starts a backend of its own, with an empty settings folder and no keys,
// and a hidden Chrome or Edge. Ends with 1 when a picture differs by more than
// its scene allows.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : '');
const only = arg('--only').split(',').filter(Boolean);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-same-picture-'));
const camera = arg('--v1');
if (camera && !['camera', 'upright', 'wide'].includes(camera)) throw new Error('--v1 is camera, upright or wide.');
const pictures = arg('--pictures') && path.resolve(arg('--pictures'));
if (pictures) fs.mkdirSync(pictures, { recursive: true });
const ffmpeg = (await import('ffmpeg-static')).default;
const browser = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && fs.existsSync(p));
if (!browser) throw new Error('No Chrome or Edge found: set CHROME_PATH.');

/* ------------------------------------------------------------- the scenes */

const FPS = 25;
/** Each scene has this long of the timeline, and is looked at in its middle. */
const EACH = 1.2;
const LOOK = { contrast: 1.25, saturation: 1.3, temperature: 20, gain: { master: 1.08, color: '#ffe8d0' } };
/** How far the two may be apart, of 255: on average, and for all but the worst 1 % of the picture. What the MP4's own squeezing makes is 1 to 2, and up to 18 on a hard edge. */
const MOST = [2.6, 22];
/** With a camera's file the viewer shows a light copy, which is softer: 720 lines, and squeezed more. */
const FROM_A_COPY = [3.4, 36];
/** name, and what puts it there from `at` to `end`; `a` has the files and calls the app. `most`: where a scene may be further apart, and why. */
const SCENES = [
  { name: 'V1 alone' },
  { name: 'clip, moved and turned', put: async (a) => a.clip({ transform: { zoom: 0.5, x: 0.2, y: -0.15, rotation: 12 } }) },
  { name: 'clip, half see-through', put: async (a) => a.clip({ keys: { opacity: [{ t: 0, v: 0.5 }] } }) },
  { name: 'clip, multiplied', put: async (a) => a.clip({ blend: 'multiply' }) },
  { name: 'clip, cropped', put: async (a) => a.clip({ crop: { left: 0.2, right: 0.1, top: 0.15, bottom: 0.25 } }) },
  { name: 'clip, oval mask', put: async (a) => a.clip({ mask: { shape: 'ellipse', x: 0.5, y: 0.5, w: 0.5, h: 0.6, feather: 0.1 } }) },
  { name: 'clip, crop that moves', put: async (a) => a.clip({ keys: { cropLeft: [{ t: 1, v: 0 }, { t: 2.2, v: 0.4 }], cropBottom: [{ t: 1, v: 0 }, { t: 2.2, v: 0.4 }] } }) },
  { name: 'clip, tilted in depth', put: async (a) => a.clip({ transform: { zoom: 0.7, x: 0, y: 0, rotation: 0, tiltX: 20, tiltY: 30 } }) },
  { name: 'green screen', put: async (a) => a.clip({ chroma: { color: '#00c800', strength: 0.5, spill: 0.5 } }, a.files.green) },
  { name: 'ProRes clip', put: async (a) => a.clip({}, a.files.prores) },
  { name: 'see-through ProRes clip', put: async (a) => a.clip({}, a.files.hole) },
  { name: 'colour wheels', put: async (a) => a.app('looks', { change: { action: 'add', look: 'grade', start: a.at, end: a.end, grade: LOOK } }) },
  { name: 'teal and orange', put: async (a) => a.app('looks', { change: { action: 'add', look: 'tealOrange', start: a.at, end: a.end } }) },
  { name: 'vignette and glow', put: async (a) => a.app('looks', { change: { action: 'add', look: 'warm', start: a.at, end: a.end, fx: { vignette: 0.7, bloom: 0.5 } } }) },
  { name: 'sharper, with a clip', put: async (a) => (await a.app('looks', { change: { action: 'add', look: 'vivid', start: a.at, end: a.end, fx: { sharpen: 0.6 } } }), a.clip({ transform: { zoom: 0.4, x: -0.25, y: 0.2, rotation: 0 } })) },
  { name: 'green screen on V1', put: async (a) => a.app('v1_effects', { start: a.at, end: a.end, set: { chroma: { color: '#00ff00', strength: 0.3, spill: 0 }, bg: { color: '#204080' } } }) },
  { name: 'a title', put: async (a) => a.app('add_text', { start: a.at, end: a.end, text: 'সবার আগে মন', preset: 'bigTitle' }) },
  { name: 'a blur box', put: async (a) => a.app('add_clip', { still: 'blur', start: a.at, seconds: EACH, track: 2 }) },
];

/* ------------------------------------------------------------- the pieces */

const made = (name, ...args) => {
  const file = path.join(work, name);
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args, file]);
  return file;
};
/** Seconds of V1: stripes that move and say their time on the left, soft colours on the right. */
const TAGS = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
const H264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-g', '12', '-pix_fmt', 'yuv420p', ...TAGS];
const TO709 = 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p';
/** What it is shown at, and where its rows of one pixel are: gone in a copy with fewer lines. */
const SHOWN = camera === 'upright' ? [1080, 1920] : [1920, 1080];
const ROWS = { x: SHOWN[0] * 0.7, y: SHOWN[1] * 0.4, size: 160 };
const cameraFile = (seconds) => {
  const [w, h] = SHOWN;
  const picture = ['-f', 'lavfi', '-i', `testsrc2=s=${w / 2}x${h}:r=${FPS}:d=${seconds}`, '-f', 'lavfi', '-i', `gradients=s=${w / 2}x${h}:r=${FPS}:d=${seconds}:c0=0x20140c:c1=0xe8b894:c2=0x3a6ea5:n=3:seed=7:speed=0.01`, '-f', 'lavfi', '-i', `sine=f=300:d=${seconds}:r=48000`];
  const fine = `color=black:s=${ROWS.size}x${ROWS.size}:r=${FPS}:d=1,format=gray,geq=lum='255*mod(Y,2)',loop=-1:size=${FPS},trim=duration=${seconds}[fine];[0][1]hstack[both];[both][fine]overlay=x=${ROWS.x}:y=${ROWS.y}:shortest=1,scale=out_color_matrix=bt709:out_range=tv`;
  const prores = ['-c:v', 'prores_ks', '-profile:v', '3', ...TAGS, '-c:a', 'pcm_s16le'];
  if (camera === 'wide') return made('v1.mxf', ...picture, '-filter_complex', `${fine},scale=1440:1080,setsar=4/3,format=yuv422p`, '-c:v', 'mpeg2video', '-b:v', '50M', '-maxrate', '50M', '-bufsize', '18M', '-g', '12', ...TAGS, '-c:a', 'pcm_s16le', '-shortest');
  if (camera === 'camera') return made('v1.mov', ...picture, '-filter_complex', `${fine},format=yuv422p10le`, ...prores, '-shortest');
  const side = made('side.mov', ...picture, '-filter_complex', `${fine},format=yuv422p10le,transpose=cclock`, ...prores, '-shortest');
  return made('v1.mov', '-display_rotation', '-90', '-i', side, '-c', 'copy');
};
const footage = (seconds) => ({
  v1: camera ? cameraFile(seconds) : made('v1.mp4', '-f', 'lavfi', '-i', `testsrc2=s=640x720:r=${FPS}:d=${seconds}`, '-f', 'lavfi', '-i', `gradients=s=640x720:r=${FPS}:d=${seconds}:c0=0x20140c:c1=0xe8b894:c2=0x3a6ea5:n=3:seed=7:speed=0.01`, '-f', 'lavfi', '-i', `sine=f=300:d=${seconds}`, '-filter_complex', `[0][1]hstack,${TO709}`, ...H264, '-c:a', 'aac', '-shortest'),
  clip: made('clip.mp4', '-f', 'lavfi', '-i', `mandelbrot=s=1280x720:r=${FPS}`, '-t', '4', '-vf', TO709, ...H264),
  green: made('green.mp4', '-f', 'lavfi', '-i', `color=0x00c800:s=1280x720:r=${FPS}:d=4`, '-f', 'lavfi', '-i', `gradients=s=400x400:r=${FPS}:d=4:c0=0xc08060:c1=0xf0e0d0:n=2:seed=3:speed=0.01`, '-filter_complex', `[0][1]overlay=x=440+40*t:y=160,${TO709}`, ...H264),
  prores: made('prores.mov', '-f', 'lavfi', '-i', `smptehdbars=s=1280x720:r=${FPS}:d=4`, '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv422p10le', '-c:v', 'prores_ks', '-profile:v', '3', ...TAGS),
  // A plate with a soft round hole, as a lower third or a frame comes from another editor.
  hole: made('hole.mov', '-f', 'lavfi', '-i', `color=0x2a5fd0:s=1280x720:r=${FPS}:d=4,format=gbrap,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*clip((hypot(X-640,Y-360)-200)/60,0,1)'`, '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuva444p10le', '-c:v', 'prores_ks', '-profile:v', '4', ...TAGS),
});

/** A backend with nothing of the user's: an empty settings folder, no key, its own port. */
const startBackend = async () => {
  const home = path.join(work, 'home');
  fs.mkdirSync(path.join(home, 'config'), { recursive: true });
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/KEY|TOKEN|SECRET|GATEWAY|CREDENTIALS/i.test(k)));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const log = fs.openSync(path.join(work, 'backend.log'), 'w');
  const child = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...env, PORT: String(port), NODE_ENV: 'production', DHVANI_CONFIG_DIR: path.join(home, 'config'), LOCALAPPDATA: home, USERPROFILE: home, HOME: home }, stdio: ['ignore', log, log] });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    const settings = await fetch(`${base}/api/settings`).then((r) => r.json()).catch(() => null);
    if (settings) {
      if (Object.values(settings.keys).some((k) => k !== 'none')) throw new Error('The test backend holds a key: stopped.');
      return { child, base };
    }
    await wait(150);
  }
  throw new Error(`The backend did not start: ${path.join(work, 'backend.log')}`);
};

const openPage = async (url) => {
  const chrome = spawn(browser, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(work, 'chrome')}`, '--window-size=2200,1500', '--no-first-run', '--mute-audio', '--ignore-gpu-blocklist', '--force-color-profile=srgb', 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(work, 'chrome', 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await wait(100);
  await wait(200);
  const port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]);
  const target = (await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json())).find((t) => t.type === 'page');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
  let n = 0;
  const waiting = new Map();
  const send = (method, params = {}) => new Promise((ok, no) => {
    const id = ++n;
    waiting.set(id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) (waiting.get(m.id)?.(m), waiting.delete(m.id));
    else if (m.method === 'Page.javascriptDialogOpening') void send('Page.handleJavaScriptDialog', { accept: true });
  };
  const js = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 2200, height: 1500, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  const key = async (k, vk, text) => {
    await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: k, windowsVirtualKeyCode: vk, text });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, windowsVirtualKeyCode: vk });
  };
  return { chrome, send, js, key };
};

/* ------------------------------------------------------------- comparing */

/** Small enough that a line's own edge, drawn by two scalers, does not count; large enough that a thing out of place does. */
const [W, H] = [480, 270];
const pixels = (args, input, how = '') => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...args, '-vf', `${how}scale=${W}:${H}:flags=area,format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'], { input, maxBuffer: 1 << 26 });
const apart = (a, b) => {
  const off = new Float32Array(W * H);
  let sum = 0;
  for (let i = 0, p = 0; i < off.length; i++, p += 3) sum += off[i] = (Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2])) / 3;
  off.sort();
  return { mean: sum / off.length, worst: off[Math.floor(off.length * 0.99)] };
};
const timecode = (t) => {
  const f = Math.round(t * FPS);
  const two = (v) => String(v).padStart(2, '0');
  return `00:${two(Math.floor(f / FPS / 60))}:${two(Math.floor(f / FPS) % 60)}:${two(f % FPS)}`;
};

/* ------------------------------------------------------------- the run */

const began = Date.now();
const said = (text) => console.log(`${((Date.now() - began) / 1000).toFixed(1).padStart(5)} s  ${text}`);
/** Enough to see V1 by itself, under a clip, drawn on and behind a text. */
const OF_A_CAMERA = ['V1 alone', 'moved and turned', 'oval mask', 'colour wheels', 'green screen on V1', 'a title'];
const wanted = only.length ? only : camera ? OF_A_CAMERA : [];
const scenes = SCENES.filter((s) => !wanted.length || wanted.some((o) => s.name.includes(o))).map((s, n) => ({ ...s, at: Math.round(n * EACH * FPS) / FPS, end: Math.round((n + 1) * EACH * FPS) / FPS }));
let backend;
let page;
let bad = 0;
const end = () => {
  page?.chrome.kill();
  backend?.child.kill();
};
process.on('exit', end);
const late = setTimeout(() => (console.error('Took longer than it may: stopped.'), process.exit(1)), 150_000);
try {
  const files = footage(scenes.length * EACH);
  backend = await startBackend();
  page = await openPage(backend.base);
  const { js } = page;
  const until = async (what, code, ms = 15_000) => {
    for (const stop = Date.now() + ms; Date.now() < stop; await wait(100)) if (await js(`!!(${code})`).catch(() => false)) return;
    throw new Error(`Waited in vain for ${what}.`);
  };
  const app = async (tool, args = {}) => {
    const r = await fetch(`${backend.base}/api/agent/app/call`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool, args, client: 'bench' }) });
    const body = await r.json();
    if (!r.ok) throw new Error(`${tool}: ${body.error?.message ?? r.status}`);
    return body.result;
  };
  for (let i = 0; i < 60 && !(await fetch(`${backend.base}/api/agent/app`).then((r) => r.json())).windowOpen; i++) await wait(150);
  await app('import_media', { filePath: files.v1 });
  for (let i = 0; i < 40; i++) {
    try {
      await app('edit_only');
      break;
    } catch (err) {
      if (i === 39) throw err;
      await wait(300);
    }
  }
  await until('Video edit', `document.querySelector('nav[aria-label="Panels"]')`);
  if (camera) await until('its light copy', `[...document.querySelectorAll('video')].some((v) => v.videoWidth && v.offsetParent)`, 40_000);
  said('Video edit is open');
  for (const s of scenes) {
    const clip = async (set, filePath = files.clip) => {
      await app('add_clip', { filePath, start: s.at, from: 1, length: EACH, track: 2 });
      if (!Object.keys(set).length) return;
      const { clips } = await app('clips');
      const clipId = clips.find((c) => Math.abs(c.start - s.at) < 0.01 && c.track === 2)?.id;
      await app('clips', { change: { op: 'set', clipId, ...set } });
    };
    await s.put?.({ app, files, clip, at: s.at, end: s.end });
  }
  said(`${scenes.length} scenes are on the timeline`);
  // Nothing over the picture: not the word about the missing keys, nothing picked.
  await js(`[...document.querySelectorAll('button')].filter((b) => b.innerText.trim() === 'Dismiss').forEach((b) => b.click())`);
  await page.key('Escape', 27);
  await wait(1500);
  const box = `(() => { const r = document.querySelector('video:not([data-standby]):not(.clip-video)').parentElement.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`;
  for (const s of scenes) {
    s.look = Math.round((s.at + EACH / 2) * FPS) / FPS;
    await js(`[...document.querySelectorAll('[title^="Playhead (hours"]')].at(-1).click()`);
    await until('the timecode field', `document.querySelector('[aria-label="Go to timecode"]')`);
    await js(`document.querySelector('[aria-label="Go to timecode"]').select()`);
    await page.send('Input.insertText', { text: timecode(s.look) });
    await page.key('Enter', 13, '\r');
    // Every video shown has landed, and what is drawn from it is drawn.
    await wait(250);
    await until('the picture to land', `[...document.querySelectorAll('video')].filter((v) => v.offsetParent).every((v) => !v.seeking && v.readyState >= 2)`);
    const [x, y, width, height] = await js(box);
    const shoot = async () => Buffer.from((await page.send('Page.captureScreenshot', { format: 'png', clip: { x, y, width, height, scale: 1 } })).data, 'base64');
    // Standing still: two looks a moment apart are the same. A busy computer draws late.
    s.viewer = await shoot();
    for (let k = 0, same = 0; k < 12 && same < 2; k++) {
      await wait(160);
      const again = await shoot();
      same = again.equals(s.viewer) ? same + 1 : 0;
      s.viewer = again;
    }
  }
  said('the viewer was looked at');
  await app('export_video', { name: 'same-picture', folder: work, quality: 'high' });
  let mp4 = null;
  for (let i = 0; i < 400 && !mp4; i++) {
    const { task } = await app('project_status');
    if (task?.state === 'failed') throw new Error(`The MP4 was not made: ${task.error ?? JSON.stringify(task)}`);
    if (task?.state === 'done') mp4 = task.result.path;
    else await wait(200);
  }
  said('the MP4 is made');
  if (camera) {
    const size = /, (\d+x\d+)/.exec(spawnSync(ffmpeg, ['-hide_banner', '-i', mp4], { encoding: 'utf8' }).stderr.match(/Video:[^\n]*/)?.[0] ?? '')?.[1];
    const rows = execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-ss', String(scenes[0].look), '-i', mp4, '-frames:v', '1', '-vf', `crop=100:100:${ROWS.x + 30}:${ROWS.y + 30},format=gray`, '-f', 'rawvideo', 'pipe:1']);
    const mean = rows.reduce((a, b) => a + b, 0) / rows.length;
    const contrast = Math.sqrt(rows.reduce((a, b) => a + (b - mean) ** 2, 0) / rows.length);
    const ok = size === SHOWN.join('x') && contrast > 60;
    if (!ok) bad += 1;
    console.log(`${ok ? '  same  ' : '  APART '} its own size and sharpness       ${size}, rows of a pixel apart by ${contrast.toFixed(0)} (from the file itself: over 60)`);
  }
  // The very frames: counted, as a seek may land a frame off. Their colours worked out exactly: ffmpeg's quick way is 2 to 3 too dark.
  const numbers = scenes.map((s) => Math.round(s.look * FPS));
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', mp4, '-vf', `select='${numbers.map((n) => `eq(n,${n})`).join('+')}',scale=flags=accurate_rnd+full_chroma_int,format=rgb24`, '-fps_mode', 'passthrough', path.join(work, 'mp4-%02d.png')]);
  // Is the check awake? A picture a little brighter, and one a little aside, must count as apart.
  const first = scenes[0];
  const moved = (how) => apart(pixels(['-i', 'pipe:0'], first.viewer), pixels(['-i', 'pipe:0'], first.viewer, how));
  const [bright, aside] = [moved('lutrgb=r=val+5:g=val+5:b=val+5,'), moved('crop=iw*0.99:ih:0:0,')];
  if (bright.mean <= MOST[0] || aside.worst <= MOST[1]) throw new Error(`The check is asleep: ${JSON.stringify({ bright, aside })}`);
  for (const [n, s] of scenes.entries()) {
    const frame = fs.readFileSync(path.join(work, `mp4-${String(n + 1).padStart(2, '0')}.png`));
    const { mean, worst } = apart(pixels(['-i', 'pipe:0'], s.viewer), pixels(['-i', 'pipe:0'], frame));
    const most = s.most ?? (camera ? FROM_A_COPY : MOST);
    const ok = mean <= most[0] && worst <= most[1];
    if (!ok) bad += 1;
    console.log(`${ok ? '  same  ' : '  APART '} ${s.name.padEnd(28)} ${mean.toFixed(2).padStart(6)} on average, ${worst.toFixed(0).padStart(4)} at worst  (at most ${most.join(', ')})`);
    if (pictures) {
      const name = path.join(pictures, s.name.replace(/[^\w]+/g, '-'));
      fs.writeFileSync(`${name}-viewer.png`, s.viewer);
      fs.writeFileSync(`${name}-mp4.png`, frame);
    }
  }
  said(bad ? `${bad} of ${scenes.length} differ` : 'the viewer and the MP4 are the same');
} finally {
  clearTimeout(late);
  end();
  await wait(500);
  try {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 });
  } catch (err) {
    console.warn(`${work} is still in use and stays: ${err.code}`);
  }
}
process.exitCode = bad ? 1 : 0;
