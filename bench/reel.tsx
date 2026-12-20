// Reel bench: a real Hindi reel (tmp/reel/reel.mp4) with kinetic text made from its own Hindi captions (tmp/reel/hi.srt),
// drawn over it frame by frame by the app's own drawTextItem, as Video edit's preview and the MP4 draw it.
import { KINETIC_STYLES, kineticTexts, type KineticLine } from '../services/kineticText';
import { drawTextItem, textMotion, type TextItem } from '../services/textOverlay';

const root = document.getElementById('root')!;
root.innerHTML = `<div style="display:flex;gap:12px;padding:8px;align-items:flex-start">
  <div style="position:relative;width:360px;height:640px;background:#000">
    <video id="v" src="/tmp/reel/reel.mp4" muted playsinline style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain"></video>
    <canvas id="c" width="1080" height="1920" style="position:absolute;inset:0;width:100%;height:100%"></canvas>
  </div>
  <div style="display:flex;flex-direction:column;gap:6px"><select id="s"></select><label><input id="b" type="checkbox"> behind person (bench: drawn in front)</label>
  <button id="p">Play / pause</button><span id="t"></span><pre id="info" style="max-width:420px;white-space:pre-wrap"></pre></div></div>`;
const v = document.getElementById('v') as HTMLVideoElement;
const c = document.getElementById('c') as HTMLCanvasElement;
const sel = document.getElementById('s') as HTMLSelectElement;
for (const s of KINETIC_STYLES) sel.append(new Option(s.label, s.id));
const ctx = c.getContext('2d')!;
const time = (s: string) => {
  const m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(s)!;
  return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
};
let texts: TextItem[] = [];
const make = (lines: KineticLine[]) => {
  const y = Number(new URLSearchParams(location.search).get('y')) || undefined;
  texts = kineticTexts(lines, { style: sel.value, ...(y ? { y } : {}) });
  (document.getElementById('info') as HTMLElement).textContent = `${lines.length} captions → ${texts.length} blocks\n` + texts.slice(0, 6).map((t) => `${t.start.toFixed(2)}–${t.end.toFixed(2)} K${(t.kinetic?.row ?? 0) + 1}: ${t.text.replace(/\n/g, ' / ')}`).join('\n');
};
let lines: KineticLine[] = [];
fetch('/tmp/reel/hi.srt')
  .then((r) => r.text())
  .then((srt) => {
    lines = srt
      .replace(/^\uFEFF/, '')
      .split(/\r?\n\r?\n/)
      .map((b) => b.split(/\r?\n/))
      .filter((b) => b.length >= 3 && b[1].includes('-->'))
      .map((b) => {
        const [a, z] = b[1].split('-->');
        return { text: b.slice(2).join(' ').trim(), start: time(a), end: time(z) };
      });
    make(lines);
  });
sel.onchange = () => make(lines);
const draw = () => {
  const t = v.currentTime;
  ctx.clearRect(0, 0, c.width, c.height);
  for (const item of texts) if (item.start <= t && t < item.end) drawTextItem(ctx, item, c.width, c.height, textMotion(item, t));
  (document.getElementById('t') as HTMLElement).textContent = `${t.toFixed(2)} s`;
  requestAnimationFrame(draw);
};
requestAnimationFrame(draw);
(document.getElementById('p') as HTMLButtonElement).onclick = () => (v.paused ? v.play() : v.pause());
(window as unknown as { seek: (t: number) => void }).seek = (t: number) => {
  v.pause();
  v.currentTime = t;
};
